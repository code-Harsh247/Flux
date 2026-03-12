;; mock-usdcx.clar
;; SIP-010 Fungible Token -- USD Coin on Stacks (testnet mock)
;; Used by flux-registry (agent deposits) and flux-escrow (vendor payouts)

(define-fungible-token usdcx)

(define-constant contract-owner tx-sender)
(define-constant err-not-owner (err u1))
(define-constant err-not-sender (err u2))
(define-constant err-zero-amount (err u3))

;; ---- SIP-010 Interface ----

(define-public (transfer
  (amount uint)
  (sender principal)
  (recipient principal)
  (memo (optional (buff 34))))
  (begin
    (asserts! (> amount u0) err-zero-amount)
    (asserts! (is-eq tx-sender sender) err-not-sender)
    (ft-transfer? usdcx amount sender recipient)
  )
)

(define-read-only (get-name)
  (ok "USD Coin")
)

(define-read-only (get-symbol)
  (ok "USDCx")
)

(define-read-only (get-decimals)
  (ok u6)
)

(define-read-only (get-balance (account principal))
  (ok (ft-get-balance usdcx account))
)

(define-read-only (get-total-supply)
  (ok (ft-get-supply usdcx))
)

(define-read-only (get-token-uri)
  (ok (some u"https://flux.xyz/token/usdcx"))
)

;; ---- Testnet Faucet (deployer only) ----

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-not-owner)
    (ft-mint? usdcx amount recipient)
  )
)
