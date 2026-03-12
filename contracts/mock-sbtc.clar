;; mock-sbtc.clar
;; SIP-010 Fungible Token -- Stacks Bitcoin (testnet mock)
;; Used by flux-vendor for vendor staking and slashing

(define-fungible-token sbtc)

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
    (ft-transfer? sbtc amount sender recipient)
  )
)

(define-read-only (get-name)
  (ok "Stacks Bitcoin")
)

(define-read-only (get-symbol)
  (ok "sBTC")
)

(define-read-only (get-decimals)
  (ok u8)
)

(define-read-only (get-balance (account principal))
  (ok (ft-get-balance sbtc account))
)

(define-read-only (get-total-supply)
  (ok (ft-get-supply sbtc))
)

(define-read-only (get-token-uri)
  (ok (some u"https://flux.xyz/token/sbtc"))
)

;; ---- Testnet Faucet (deployer only) ----

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-not-owner)
    (ft-mint? sbtc amount recipient)
  )
)
