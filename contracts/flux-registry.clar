;; flux-registry.clar
;; Agent identity and budget policy registry.
;;
;; Stores every agent's USDCx balance and spending rules.
;; The escrow contract is the only caller allowed to deduct or refund balances,
;; preventing any external party from manipulating agent funds.

;; ---- Constants ----

(define-constant contract-owner tx-sender)

;; Daily spend window: 144 blocks ~ 24 hours at ~10 min/block
(define-constant blocks-per-day u144)

;; ---- Error Codes ----

(define-constant err-agent-not-found      (err u100))
(define-constant err-not-owner            (err u101))
(define-constant err-agent-paused         (err u102))
(define-constant err-insufficient-balance (err u103))
(define-constant err-exceeds-max-per-tx   (err u104))
(define-constant err-exceeds-daily-limit  (err u105))
(define-constant err-vendor-not-verified  (err u106))
(define-constant err-unauthorized         (err u107))
(define-constant err-agent-exists         (err u108))

;; ---- Data Variables ----

;; The deployed flux-escrow contract -- only it may call deduct/refund
(define-data-var escrow-contract (optional principal) none)

;; ---- Data Maps ----

(define-map agents
  { agent-id: (string-ascii 64) }
  {
    owner:           principal,
    balance:         uint,        ;; USDCx in micro-units (6 decimals)
    max-per-tx:      uint,        ;; Max USDCx per single escrow
    daily-limit:     uint,        ;; Max USDCx total across all escrows per day
    spent-today:     uint,        ;; Running daily total (resets every blocks-per-day)
    day-reset-block: uint,        ;; Block height of last daily reset
    only-verified:   bool,        ;; Require sBTC-staked vendor to proceed
    active:          bool,        ;; Owner can pause/resume the agent
    public-key:      (buff 33)    ;; Compressed secp256k1 pubkey for signature verification
  }
)

;; ---- Authorization ----

(define-public (set-escrow-contract (escrow principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-unauthorized)
    (ok (var-set escrow-contract (some escrow)))
  )
)

(define-private (is-escrow-caller)
  (match (var-get escrow-contract)
    escrow (is-eq contract-caller escrow)
    false
  )
)

;; ---- Private Helpers ----

;; Returns agent data with spent-today reset to 0 if a new day has elapsed.
;; Does NOT write to chain -- callers must map-set with the result if they need persistence.
(define-private (maybe-reset-daily
  (agent-data {
    owner: principal, balance: uint, max-per-tx: uint,
    daily-limit: uint, spent-today: uint, day-reset-block: uint,
    only-verified: bool, active: bool, public-key: (buff 33)
  }))
  (if (>= stacks-block-height (+ (get day-reset-block agent-data) blocks-per-day))
    (merge agent-data { spent-today: u0, day-reset-block: stacks-block-height })
    agent-data
  )
)

;; ---- Public Functions ----

;; Register a new agent. Owner sets initial budget policy here.
(define-public (register-agent
  (agent-id      (string-ascii 64))
  (max-per-tx    uint)
  (daily-limit   uint)
  (only-verified bool)
  (public-key    (buff 33)))
  (begin
    (asserts! (is-none (map-get? agents { agent-id: agent-id })) err-agent-exists)
    (map-set agents { agent-id: agent-id }
      {
        owner:           tx-sender,
        balance:         u0,
        max-per-tx:      max-per-tx,
        daily-limit:     daily-limit,
        spent-today:     u0,
        day-reset-block: stacks-block-height,
        only-verified:   only-verified,
        active:          true,
        public-key:      public-key
      }
    )
    (ok true)
  )
)

;; Deposit USDCx from owner's wallet into the agent's balance.
(define-public (deposit-funds (agent-id (string-ascii 64)) (amount uint))
  (let ((agent-data (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found)))
    (asserts! (is-eq tx-sender (get owner agent-data)) err-not-owner)
    (try! (contract-call? .mock-usdcx transfer amount tx-sender (as-contract tx-sender) none))
    (map-set agents { agent-id: agent-id }
      (merge agent-data { balance: (+ (get balance agent-data) amount) })
    )
    (ok true)
  )
)

;; Withdraw unused USDCx back to owner's wallet.
(define-public (withdraw-funds (agent-id (string-ascii 64)) (amount uint))
  (let
    (
      (agent-data    (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found))
      (owner-address tx-sender)
    )
    (asserts! (is-eq tx-sender (get owner agent-data)) err-not-owner)
    (asserts! (>= (get balance agent-data) amount) err-insufficient-balance)
    (map-set agents { agent-id: agent-id }
      (merge agent-data { balance: (- (get balance agent-data) amount) })
    )
    (try! (as-contract (contract-call? .mock-usdcx transfer amount tx-sender owner-address none)))
    (ok true)
  )
)

;; Update the agent's budget policy. Owner only.
(define-public (update-policy
  (agent-id      (string-ascii 64))
  (max-per-tx    uint)
  (daily-limit   uint)
  (only-verified bool))
  (let ((agent-data (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found)))
    (asserts! (is-eq tx-sender (get owner agent-data)) err-not-owner)
    (map-set agents { agent-id: agent-id }
      (merge agent-data {
        max-per-tx:    max-per-tx,
        daily-limit:   daily-limit,
        only-verified: only-verified
      })
    )
    (ok true)
  )
)

;; Instantly pause an agent -- blocks all new escrow locks.
(define-public (pause-agent (agent-id (string-ascii 64)))
  (let ((agent-data (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found)))
    (asserts! (is-eq tx-sender (get owner agent-data)) err-not-owner)
    (map-set agents { agent-id: agent-id }
      (merge agent-data { active: false })
    )
    (ok true)
  )
)

;; Resume a paused agent.
(define-public (resume-agent (agent-id (string-ascii 64)))
  (let ((agent-data (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found)))
    (asserts! (is-eq tx-sender (get owner agent-data)) err-not-owner)
    (map-set agents { agent-id: agent-id }
      (merge agent-data { active: true })
    )
    (ok true)
  )
)

;; Called ONLY by flux-escrow to deduct agent balance when locking an escrow.
;; Performs all policy checks: active, max-per-tx, daily-limit, balance,
;; and vendor verification (if only-verified is set).
(define-public (deduct-balance
  (agent-id (string-ascii 64))
  (amount   uint)
  (vendor   principal))
  (let
    (
      (raw-data   (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found))
      (agent-data (maybe-reset-daily raw-data))
    )
    (asserts! (is-escrow-caller) err-unauthorized)
    (asserts! (get active agent-data) err-agent-paused)
    (asserts! (<= amount (get max-per-tx agent-data)) err-exceeds-max-per-tx)
    (asserts!
      (<= (+ (get spent-today agent-data) amount) (get daily-limit agent-data))
      err-exceeds-daily-limit
    )
    (asserts! (>= (get balance agent-data) amount) err-insufficient-balance)
    ;; Vendor verification gate (only when policy requires it)
    (and
      (get only-verified agent-data)
      (asserts! (contract-call? .flux-vendor is-verified vendor) err-vendor-not-verified)
    )
    (map-set agents { agent-id: agent-id }
      (merge agent-data {
        balance:     (- (get balance agent-data) amount),
        spent-today: (+ (get spent-today agent-data) amount)
      })
    )
    (ok true)
  )
)

;; Called ONLY by flux-escrow to pay a vendor directly from the registry's token pool.
;; This is how settled escrows release USDCx -- tokens never leave registry until settlement.
(define-public (pay-vendor (amount uint) (vendor principal))
  (begin
    (asserts! (is-escrow-caller) err-unauthorized)
    (try! (as-contract (contract-call? .mock-usdcx transfer amount tx-sender vendor none)))
    (ok true)
  )
)

;; Called ONLY by flux-escrow to credit agent balance on dispute/refund.
(define-public (refund-balance (agent-id (string-ascii 64)) (amount uint))
  (let ((agent-data (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found)))
    (asserts! (is-escrow-caller) err-unauthorized)
    (map-set agents { agent-id: agent-id }
      (merge agent-data {
        balance:     (+ (get balance agent-data) amount),
        ;; Subtract from spent-today (floor at 0 to avoid underflow)
        spent-today: (if (>= (get spent-today agent-data) amount)
          (- (get spent-today agent-data) amount)
          u0
        )
      })
    )
    (ok true)
  )
)

;; ---- Read-Only Functions ----

(define-read-only (get-agent (agent-id (string-ascii 64)))
  (map-get? agents { agent-id: agent-id })
)

;; Pre-flight policy check used by the Gateway before broadcasting a lock-escrow tx.
;; Mirrors the same checks in deduct-balance but does not modify state.
(define-read-only (check-policy
  (agent-id (string-ascii 64))
  (amount   uint)
  (vendor   principal))
  (let
    (
      (raw-data   (unwrap! (map-get? agents { agent-id: agent-id }) err-agent-not-found))
      (agent-data (maybe-reset-daily raw-data))
    )
    (asserts! (get active agent-data) err-agent-paused)
    (asserts! (<= amount (get max-per-tx agent-data)) err-exceeds-max-per-tx)
    (asserts!
      (<= (+ (get spent-today agent-data) amount) (get daily-limit agent-data))
      err-exceeds-daily-limit
    )
    (asserts! (>= (get balance agent-data) amount) err-insufficient-balance)
    (if (get only-verified agent-data)
      (begin
        (asserts! (contract-call? .flux-vendor is-verified vendor) err-vendor-not-verified)
        (ok true)
      )
      (ok true)
    )
  )
)

(define-read-only (get-agent-public-key (agent-id (string-ascii 64)))
  (match (map-get? agents { agent-id: agent-id })
    agent-data (some (get public-key agent-data))
    none
  )
)
