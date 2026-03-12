;; flux-vendor.clar
;; sBTC-backed vendor registry and accountability engine.
;;
;; Vendors stake sBTC to join the Flux Verified Vendor Registry.
;; Repeated bad deliveries (disputes) trigger on-chain sBTC slashing.
;; This creates trustless, Bitcoin-backed vendor accountability for AI agents.

;; ---- Constants ----

(define-constant contract-owner tx-sender)

;; sBTC staking thresholds (in satoshis, 1 sBTC = 100,000,000 sats)
(define-constant min-stake u100000)        ;; 0.001 sBTC minimum stake
(define-constant unbonding-period u120960) ;; ~7 days at ~5 sec/block (Nakamoto)
(define-constant slash-rate u10)           ;; Slash 10% of stake per threshold hit
(define-constant slash-threshold u5)       ;; Disputes before slash is triggered

;; ---- Error Codes ----

(define-constant err-vendor-not-found      (err u300))
(define-constant err-already-registered   (err u301))
(define-constant err-insufficient-stake   (err u302))
(define-constant err-not-vendor-owner     (err u303))
(define-constant err-already-unbonding    (err u304))
(define-constant err-unbonding-not-done   (err u305))
(define-constant err-not-unbonding        (err u306))
(define-constant err-unauthorized         (err u307))

;; ---- Data Variables ----

;; The escrow contract address -- only it can call increment-dispute
(define-data-var escrow-contract (optional principal) none)

;; Treasury receives slashed sBTC
(define-data-var treasury principal contract-owner)

;; ---- Data Maps ----

(define-map vendors
  { vendor: principal }
  {
    sbtc-staked:    uint,
    dispute-count:  uint,
    registered-at:  uint,
    unbonding-at:   uint,            ;; 0 means not unbonding
    endpoint:       (string-ascii 256),
    name:           (string-ascii 64)
  }
)

;; ---- Authorization ----

(define-public (set-escrow-contract (escrow principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-unauthorized)
    (ok (var-set escrow-contract (some escrow)))
  )
)

(define-public (set-treasury (new-treasury principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-unauthorized)
    (ok (var-set treasury new-treasury))
  )
)

(define-private (is-escrow-caller)
  (match (var-get escrow-contract)
    escrow (is-eq contract-caller escrow)
    false
  )
)

;; ---- Public Functions ----

;; Register as a vendor by staking sBTC.
;; Vendor is added to the Verified Vendor Registry upon success.
(define-public (register-vendor
  (vendor-name (string-ascii 64))
  (endpoint    (string-ascii 256))
  (stake-amount uint))
  (begin
    (asserts! (is-none (map-get? vendors { vendor: tx-sender })) err-already-registered)
    (asserts! (>= stake-amount min-stake) err-insufficient-stake)
    (try! (contract-call? .mock-sbtc transfer stake-amount tx-sender (as-contract tx-sender) none))
    (map-set vendors { vendor: tx-sender }
      {
        sbtc-staked:   stake-amount,
        dispute-count: u0,
        registered-at: stacks-block-height,
        unbonding-at:  u0,
        endpoint:      endpoint,
        name:          vendor-name
      }
    )
    (ok true)
  )
)

;; Top up sBTC stake to restore verified status or increase slashing buffer.
(define-public (add-stake (amount uint))
  (let ((vendor-data (unwrap! (map-get? vendors { vendor: tx-sender }) err-vendor-not-found)))
    (try! (contract-call? .mock-sbtc transfer amount tx-sender (as-contract tx-sender) none))
    (map-set vendors { vendor: tx-sender }
      (merge vendor-data { sbtc-staked: (+ (get sbtc-staked vendor-data) amount) })
    )
    (ok true)
  )
)

;; Begin 7-day unbonding period before stake withdrawal.
;; Vendor remains in registry until stake is withdrawn.
(define-public (begin-unbonding)
  (let ((vendor-data (unwrap! (map-get? vendors { vendor: tx-sender }) err-vendor-not-found)))
    (asserts! (is-eq (get unbonding-at vendor-data) u0) err-already-unbonding)
    (map-set vendors { vendor: tx-sender }
      (merge vendor-data { unbonding-at: (+ stacks-block-height unbonding-period) })
    )
    (ok true)
  )
)

;; Withdraw staked sBTC after unbonding period completes.
;; Vendor is removed from the registry upon withdrawal.
(define-public (withdraw-stake)
  (let
    (
      (vendor-data    (unwrap! (map-get? vendors { vendor: tx-sender }) err-vendor-not-found))
      (unbonding-at   (get unbonding-at vendor-data))
      (stake          (get sbtc-staked vendor-data))
      (vendor-address tx-sender)
    )
    (asserts! (> unbonding-at u0) err-not-unbonding)
    (asserts! (>= stacks-block-height unbonding-at) err-unbonding-not-done)
    (map-delete vendors { vendor: vendor-address })
    (try! (as-contract (contract-call? .mock-sbtc transfer stake tx-sender vendor-address none)))
    (ok stake)
  )
)

;; Called by flux-escrow when an agent disputes a delivery.
;; Increments the dispute counter and slashes sBTC if threshold is reached.
(define-public (increment-dispute (vendor principal))
  (let ((vendor-data (unwrap! (map-get? vendors { vendor: vendor }) err-vendor-not-found)))
    (asserts! (is-escrow-caller) err-unauthorized)
    (let ((new-count (+ (get dispute-count vendor-data) u1)))
      (if (>= new-count slash-threshold)
        ;; --- Slash: reduce sBTC stake by slash-rate%, reset counter ---
        (let
          (
            (slash-amount  (/ (* (get sbtc-staked vendor-data) slash-rate) u100))
            (treasury-addr (var-get treasury))
          )
          (try! (as-contract
            (contract-call? .mock-sbtc transfer slash-amount tx-sender treasury-addr none)
          ))
          (map-set vendors { vendor: vendor }
            (merge vendor-data {
              sbtc-staked:   (- (get sbtc-staked vendor-data) slash-amount),
              dispute-count: u0
            })
          )
          (ok true)
        )
        ;; --- No slash yet: just increment dispute counter ---
        (begin
          (map-set vendors { vendor: vendor }
            (merge vendor-data { dispute-count: new-count })
          )
          (ok true)
        )
      )
    )
  )
)

;; ---- Read-Only Functions ----

;; Returns true if vendor has sufficient sBTC staked and is not unbonding.
;; Used by flux-registry to enforce the only-verified budget policy.
(define-read-only (is-verified (vendor principal))
  (match (map-get? vendors { vendor: vendor })
    vendor-data
    (and
      (>= (get sbtc-staked vendor-data) min-stake)
      (is-eq (get unbonding-at vendor-data) u0)
    )
    false
  )
)

(define-read-only (get-vendor (vendor principal))
  (map-get? vendors { vendor: vendor })
)

(define-read-only (get-min-stake)
  min-stake
)

(define-read-only (get-slash-threshold)
  slash-threshold
)
