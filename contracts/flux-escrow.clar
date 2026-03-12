;; flux-escrow.clar
;; Optimistic escrow engine for AI agent micropayments.
;;
;; Flow:
;;   1. Gateway calls lock-escrow  -> USDCx locked, registry balance deducted
;;   2a. Agent calls settle        -> vendor credited, escrow closed
;;   2b. Agent calls dispute       -> agent refunded, vendor penalized
;;   2c. Dispute window expires    -> anyone calls auto-settle -> vendor credited
;;
;; On settle: escrow calls registry.pay-vendor which transfers USDCx directly to vendor.
;; On dispute: escrow calls registry.refund-balance (tokens never left registry).

;; ---- Constants ----

(define-constant contract-owner tx-sender)

;; ---- Error Codes ----

(define-constant err-escrow-not-found   (err u200))
(define-constant err-wrong-status       (err u201))
(define-constant err-window-not-expired (err u202))
(define-constant err-not-agent-owner    (err u203))
(define-constant err-policy-failed      (err u204))
(define-constant err-zero-amount        (err u205))
(define-constant err-unauthorized       (err u206))
(define-constant err-escrow-exists      (err u207))
(define-constant err-window-still-open  (err u208))

;; ---- Data Maps ----

(define-map escrows
  { escrow-id: (string-ascii 64) }
  {
    agent-id:       (string-ascii 64),
    agent-owner:    principal,
    vendor:         principal,
    amount:         uint,           ;; USDCx micro-units
    locked-at:      uint,           ;; block height at lock time
    dispute-window: uint,           ;; blocks agent has to dispute
    status:         (string-ascii 16), ;; "locked" | "settled" | "refunded"
    memo:           (string-ascii 128) ;; x402 memo field
  }
)

;; ---- Private Helpers ----

;; ---- Public Functions ----

;; Lock an escrow.
;; Called by the Gateway backend after x402 payload validation.
;; Performs all policy checks via flux-registry.deduct-balance.
(define-public (lock-escrow
  (escrow-id      (string-ascii 64))
  (agent-id       (string-ascii 64))
  (vendor         principal)
  (amount         uint)
  (dispute-window uint)
  (memo           (string-ascii 128)))
  (begin
    (asserts! (> amount u0) err-zero-amount)
    (asserts! (is-none (map-get? escrows { escrow-id: escrow-id })) err-escrow-exists)
    ;; Deduct from agent balance -- also enforces all budget policy checks
    (try! (contract-call? .flux-registry deduct-balance agent-id amount vendor))
    ;; Fetch agent owner for downstream settle/dispute authorization
    (let ((agent-data (unwrap!
          (contract-call? .flux-registry get-agent agent-id)
          err-policy-failed)))
      (map-set escrows { escrow-id: escrow-id }
        {
          agent-id:       agent-id,
          agent-owner:    (get owner agent-data),
          vendor:         vendor,
          amount:         amount,
          locked-at:      stacks-block-height,
          dispute-window: dispute-window,
          status:         "locked",
          memo:           memo
        }
      )
      (ok true)
    )
  )
)

;; Settle an escrow -- agent confirms the delivery was valid.
;; Credits vendor balance. Can be called before or after the dispute window.
(define-public (settle (escrow-id (string-ascii 64)))
  (let ((escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-escrow-not-found)))
    (asserts! (is-eq (get status escrow) "locked") err-wrong-status)
    (asserts! (is-eq tx-sender (get agent-owner escrow)) err-not-agent-owner)
    (try! (contract-call? .flux-registry pay-vendor (get amount escrow) (get vendor escrow)))
    (map-set escrows { escrow-id: escrow-id }
      (merge escrow { status: "settled" })
    )
    (ok true)
  )
)

;; Dispute an escrow -- agent flags delivery as failed (empty, error, corrupt).
;; Refunds agent balance and increments vendor dispute count (may trigger sBTC slash).
;; Must be called WITHIN the dispute window.
(define-public (dispute (escrow-id (string-ascii 64)))
  (let ((escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-escrow-not-found)))
    (asserts! (is-eq (get status escrow) "locked") err-wrong-status)
    (asserts! (is-eq tx-sender (get agent-owner escrow)) err-not-agent-owner)
    ;; Must be within dispute window
    (asserts!
      (< stacks-block-height (+ (get locked-at escrow) (get dispute-window escrow)))
      err-window-not-expired
    )
    ;; Refund agent
    (try! (contract-call? .flux-registry refund-balance (get agent-id escrow) (get amount escrow)))
    ;; Penalize vendor (may trigger sBTC slash if dispute threshold reached)
    (try! (contract-call? .flux-vendor increment-dispute (get vendor escrow)))
    (map-set escrows { escrow-id: escrow-id }
      (merge escrow { status: "refunded" })
    )
    (ok true)
  )
)

;; Auto-settle -- permissionless, callable by anyone once dispute window expires.
;; Enables the Gateway (or even vendors themselves) to finalize stale escrows
;; without requiring a cron job or trusted keeper.
(define-public (auto-settle (escrow-id (string-ascii 64)))
  (let ((escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-escrow-not-found)))
    (asserts! (is-eq (get status escrow) "locked") err-wrong-status)
    ;; Dispute window must have passed
    (asserts!
      (>= stacks-block-height (+ (get locked-at escrow) (get dispute-window escrow)))
      err-window-still-open
    )
    (try! (contract-call? .flux-registry pay-vendor (get amount escrow) (get vendor escrow)))
    (map-set escrows { escrow-id: escrow-id }
      (merge escrow { status: "settled" })
    )
    (ok true)
  )
)

;; ---- Read-Only Functions ----

(define-read-only (get-escrow (escrow-id (string-ascii 64)))
  (map-get? escrows { escrow-id: escrow-id })
)

;; Returns true if the dispute window for an escrow has elapsed.
(define-read-only (is-window-expired (escrow-id (string-ascii 64)))
  (match (map-get? escrows { escrow-id: escrow-id })
    escrow (>= stacks-block-height (+ (get locked-at escrow) (get dispute-window escrow)))
    false
  )
)


