# Flux — Hackathon Implementation Plan
## "Stripe for AI Agents" on Stacks (Bitcoin L2)

**Hackathon Target:** Stacks ecosystem bounties
**Date:** March 2026

---

## Verdict: Is This Idea Good?

**Yes — this is an exceptionally strong hackathon project.** Here's why:

✅ **The timing is perfect.** The AI agent economy (Anthropic MCP, OpenAI Assistants, LangChain agents) has exploded, but payment infrastructure for agents doesn't exist yet. You're not building a toy — you're addressing a real, imminent gap.

✅ **The fit with Stacks bounties is near-perfect, not forced.** x402 is literally designed for this exact problem (machine-to-machine HTTP micropayments). Flux IS an x402 implementation. sBTC gives you Bitcoin-native escrow without trusting a centralized custodian. USDCx gives you the stablecoin layer for price-stable microtransactions. All three bounties are organic to the concept.

✅ **Bitcoin alignment is a strong narrative.** Judges love projects that leverage Bitcoin's unique properties (immutability, censorship resistance, trust minimization) rather than just using any generic blockchain. Argue: "Agents should settle on the most trusted ledger in the world."

⚠️ **One risk:** The escrow dispute window (5 min) and Stacks block time (~10 min) can create UX friction. Mitigate this with off-chain state channels and on-chain final settlement (covered in the architecture below).

---

## 1. Technology Stack

| Layer | Technology | Purpose |
|:---|:---|:---|
| **Blockchain** | Stacks (L2 Bitcoin) | Smart contracts, escrow, settlement |
| **Smart Contract Language** | Clarity | Escrow + dispute contracts |
| **Primary Payment Token** | **USDCx** (USDC on Stacks) | Stablecoin for all micropayments |
| **Collateral / Trust Layer** | **sBTC** | Vendor staking + Bitcoin-backed reserves |
| **HTTP Payment Protocol** | **x402** | Standardized paywall negotiation for agents |
| **Backend** | Node.js / Express | Flux Gateway proxy server |
| **Frontend** | Next.js + Tailwind | Developer Dashboard |
| **SDK** | TypeScript | `@flux/sdk` for agent developers |
| **Auth** | Stacks wallet (Leather/Xverse) | Developer login |
| **Wallet Integration** | `@stacks/connect` | Transaction signing |

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    AI Agent (ResearchBot)                     │
│              equipped with @flux/sdk                         │
└───────────────────────┬─────────────────────────────────────┘
                        │ HTTP Request to external API
                        ▼
┌─────────────────────────────────────────────────────────────┐
│               FLUX GATEWAY (x402 Interceptor)                │
│                                                              │
│  1. Forwards request to vendor                               │
│  2. Receives HTTP 402 + x402 payment payload                 │
│  3. Validates against agent's Budget Policy                  │
│  4. Calls Flux Escrow Contract (Stacks)                      │
│  5. Returns payment proof to vendor                          │
│  6. Forwards vendor response to agent                        │
│  7. Agent evaluates → settle or dispute                      │
└──────────────┬───────────────────────────┬──────────────────┘
               │                           │
               ▼                           ▼
┌──────────────────────────┐  ┌───────────────────────────────┐
│   STACKS SMART CONTRACTS │  │       FLUX DASHBOARD          │
│                          │  │  (Next.js)                    │
│  flux-registry.clar      │  │                               │
│  ├─ Agent identities     │  │  • Register agents            │
│  └─ Budget policies      │  │  • Set budget policies        │
│                          │  │  • Live transaction ledger    │
│  flux-escrow.clar        │  │  • Dispute overview           │
│  ├─ Lock USDCx           │  │  • sBTC vendor registry       │
│  ├─ Time-locked release  │  └───────────────────────────────┘
│  └─ Chargeback logic     │
│                          │
│  flux-vendor.clar        │
│  └─ sBTC vendor staking  │
└──────────────────────────┘
```

---

## 3. How Each Bounty is Targeted

---

### Bounty 1: Best Use of USDCx

**Role in Flux:** USDCx is the **primary currency for all agent micropayments**.

**Why USDCx and not BTC/sBTC directly?**
Micropayments must be price-stable. If an agent's budget policy says "max $0.05 per transaction," that needs to be a dollar value, not a BTC value that fluctuates. USDCx (USDC on Stacks) solves this.

**Specific USDCx touchpoints:**
- Developers **deposit USDCx** into their agent pool from the Dashboard.
- Every escrow lock/unlock in `flux-escrow.clar` is denominated in **USDCx**.
- Vendor settlement payouts go to vendors in **USDCx**.
- The micro-transaction amounts (e.g., $0.005 per API call) are only viable with a stablecoin — Stacks' low gas fees unlock sub-cent transactions.
- Budget policies are expressed in **USDCx amounts** (e.g., `max-per-tx: u5000` = $0.05 in micro-units).

**Narrative for judges:** "USDCx is the dollar inside the machine economy. Every API byte that every AI agent buys flows through USDCx on Stacks."

---

### Bounty 2: Most Innovative Use of sBTC

**Role in Flux:** sBTC is the **trust and accountability layer for vendors**.

**The sBTC Vendor Staking System:**
Vendors who want to be listed in the Flux "Verified Vendor" registry must stake sBTC as a bond of good behavior.

How it works:
1. A vendor (e.g., a data API) calls `flux-vendor.clar` and stakes a minimum amount of sBTC (e.g., 0.001 sBTC).
2. Their API endpoint is now listed in the Flux Verified Vendor Registry on-chain.
3. AI agents can be configured with a budget policy of `only-verified-vendors: true` — meaning they will only pay vendors with an sBTC stake.
4. If a vendor accumulates more than `N` successful disputes (failed deliveries), a portion of their sBTC stake is slashed and redistributed to the affected agents.
5. Vendors can withdraw their stake only after a 7-day unbonding period (to prevent exit-scam after slashing).

**Why this is innovative:**
- **Bitcoin-backed accountability:** Vendor reputation is backed by actual Bitcoin. Misbehaving vendors lose real BTC value.
- **Trustless vendor discovery:** Instead of a centralized "verified vendor" list managed by Flux Inc., the on-chain sBTC stake IS the verification.
- **No human moderators needed:** The dispute engine and slashing logic in `flux-vendor.clar` runs autonomously — perfectly aligned with the "machine economy" narrative.

**Narrative for judges:** "We used sBTC to create the first Bitcoin-backed vendor accountability system for AI agents. Every vendor in the Flux network has skin in the game, backed by Bitcoin."

---

### Bounty 3: Best x402 Integration

**Role in Flux:** x402 is the **core communication protocol of the Flux Gateway**.

**Background on x402:**
x402 is the revival of the HTTP 402 "Payment Required" status code as a machine-readable standard for micropayments. When a server returns a `402` response, it includes a structured payload describing exactly how to pay. The client pays and re-submits. This is purpose-built for AI agent commerce.

**Flux's x402 Implementation:**

**Step 1 — Vendor side (x402 Server):**
Vendors integrate the `flux-checkout` middleware into their API:
```
HTTP 402 Payment Required
X-Payment-Network: stacks
X-Payment-Token: USDCx
X-Payment-Amount: 500  (microunits = $0.005)
X-Payment-Recipient: SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ
X-Payment-Expiry: 1741900800
X-Payment-Memo: "access:article:abc123"
```

**Step 2 — Gateway intercepts and processes:**
The Flux Gateway intercepts the 402, parses the x402 payload, and:
1. Validates `X-Payment-Amount` ≤ agent's `max-per-tx` budget policy.
2. Validates `X-Payment-Recipient` is in the Verified Vendor Registry (if policy requires).
3. Calls `flux-escrow.clar` to lock the USDCx.
4. Signs a **payment proof** (a Stacks transaction ID + agent signature).

**Step 3 — Re-request with payment proof:**
```
GET /premium-article/abc123
Authorization: Flux-Payment <stacks-tx-id>
X-Flux-Agent-ID: agent_ResearchBot_001
```

**Step 4 — Vendor verifies on-chain and delivers.**

**Step 5 — Resolution:**
- If delivery is valid → agent confirms → `flux-escrow.clar` releases USDCx to vendor.
- If delivery fails (empty/500/garbage) → `flux-escrow.clar` auto-refunds USDCx to agent.

**Narrative for judges:** "Flux is the first full-stack x402 implementation where both the payer (AI agent) and the payment backend (Stacks smart contracts) are fully x402-compliant. We didn't bolt x402 on — we built Flux around it."

---

## 4. Smart Contract Design (Clarity)

### `flux-registry.clar` — Agent Registry & Budget Policies

```clarity
;; Agent identity and budget policy storage
(define-map agents
  { agent-id: (string-ascii 64) }
  {
    owner: principal,
    balance: uint,           ;; USDCx balance (micro-units)
    max-per-tx: uint,        ;; Max USDCx per single transaction
    daily-limit: uint,       ;; Max USDCx per day
    spent-today: uint,       ;; Running daily total
    day-reset-at: uint,      ;; Block height of daily reset
    only-verified: bool      ;; Require sBTC-staked vendors only
  }
)

;; Key functions:
;; - register-agent
;; - deposit-funds (USDCx)
;; - update-policy
;; - check-policy-compliance (called by escrow before locking)
```

### `flux-escrow.clar` — The Heart of Optimistic Escrow

```clarity
;; Pending transactions locked in escrow
(define-map escrows
  { escrow-id: (string-ascii 64) }
  {
    agent-id: (string-ascii 64),
    vendor: principal,
    amount: uint,            ;; USDCx amount
    locked-at: uint,         ;; Block height at lock time
    dispute-window: uint,    ;; Number of blocks (~5 min = ~1 block on Stacks)
    status: (string-ascii 16) ;; "locked" | "settled" | "refunded"
  }
)

;; Key functions:
;; - lock-escrow   → locks USDCx, emits x402 payment proof
;; - settle        → releases USDCx to vendor (called by agent or auto after window)
;; - dispute       → returns USDCx to agent, increments vendor dispute count
;; - auto-settle   → permissionless call after dispute-window expires
```

### `flux-vendor.clar` — sBTC Vendor Staking

```clarity
;; Vendor registry backed by sBTC stake
(define-map vendors
  { vendor: principal }
  {
    sbtc-staked: uint,       ;; sBTC staked (satoshi units)
    dispute-count: uint,
    registered-at: uint,
    unbonding-at: uint       ;; Block height when unstake allowed
  }
)

;; Key functions:
;; - register-vendor  → stake sBTC, enter registry
;; - slash-vendor     → called by dispute engine, reduces stake
;; - deregister       → initiate 7-day unbonding
;; - withdraw-stake   → after unbonding period
```

---

## 5. Implementation Sprints

### Sprint 1 — Core Smart Contracts (Day 1, ~8 hours)

**Priority: Get contracts deployable on Stacks Testnet**

- [ ] Set up Clarinet project (`clarinet new flux-contracts`)
- [ ] Write and test `flux-registry.clar` (agent registration + policy)
- [ ] Write and test `flux-escrow.clar` (lock / settle / dispute)
- [ ] Write and test `flux-vendor.clar` (sBTC staking + slashing)
- [ ] Write Clarinet unit tests for the happy path and dispute path
- [ ] Deploy to Stacks Testnet

**Key test cases:**
```
test: lock escrow with valid USDCx → verify balance reduced
test: settle escrow after window → verify vendor balance increased
test: dispute escrow → verify agent refunded + vendor dispute_count++
test: policy violation (amount > max-per-tx) → verify lock is rejected
test: only-verified policy with non-staked vendor → verify rejection
```

---

### Sprint 2 — The x402 Gateway (Day 1-2, ~6 hours)

**Priority: Working end-to-end HTTP interceptor**

- [ ] Build Express proxy server (`flux-gateway/`)
- [ ] Implement x402 response parser (reads `402` headers/body)
- [ ] Implement policy checker (calls `flux-registry.clar` read-only)
- [ ] Implement escrow caller (signs + broadcasts `lock-escrow` transaction)
- [ ] Implement payment proof injector (adds `Authorization: Flux-Payment` header)
- [ ] Implement settlement callback (called after agent evaluates response)
- [ ] Build mock x402 vendor server for demo purposes

**Gateway API endpoints:**
```
POST /proxy           → main proxy route (agent sends all requests here)
POST /settle/:id      → agent signals successful delivery
POST /dispute/:id     → agent signals failed delivery
GET  /escrow/:id      → check escrow status
GET  /agent/:id/balance → check agent USDCx balance
```

---

### Sprint 3 — TypeScript SDK (Day 2, ~4 hours)

**Priority: Make it dead-simple for agent developers**

```typescript
// @flux/sdk — How a developer wraps their agent

import { FluxClient } from '@flux/sdk';

const flux = new FluxClient({
  agentId: 'ResearchBot_001',
  privateKey: process.env.FLUX_AGENT_KEY,
  gatewayUrl: 'https://gateway.flux.xyz',
});

// Drop-in replacement for fetch — handles 402s automatically
const response = await flux.fetch('https://premium-api.com/data/abc');
// ^ Flux intercepts any 402, pays via escrow, retries automatically
// ^ Developer never writes payment code
```

**SDK responsibilities:**
- Wraps `fetch` to auto-handle x402 responses
- Manages agent keypair for signing payment proofs
- Exposes `flux.dispute(requestId)` for when agent detects bad data
- Exposes `flux.getBalance()` and `flux.getHistory()`

---

### Sprint 4 — Developer Dashboard (Day 2, ~5 hours)

**Priority: Visually impressive, demo-ready UI**

**Pages:**
1. **`/onboarding`** — Connect Stacks wallet, deposit USDCx, create first agent
2. **`/agents`** — List all registered agents with live balances
3. **`/agents/[id]`** — Individual agent view:
   - Budget policy editor (sliders for max-per-tx, daily-limit)
   - Real-time transaction ledger (WebSocket feed from gateway)
   - Toggle `only-verified-vendors`
4. **`/vendors`** — Browse sBTC-staked vendor registry
5. **`/demo`** — One-click live demo: spawns mock agent, hits mock x402 API, shows full flow in real time

**Visual must-haves for demo:**
- Live escrow status indicator: `LOCKED → DELIVERED → SETTLED`
- Transaction feed with vendor name, amount in USDCx, and escrow status
- Red "DISPUTE TRIGGERED" banner when a vendor sends garbage

---

### Sprint 5 — Integration, Demo Video, Docs (Day 3, ~4 hours)

- [ ] End-to-end integration test: Dashboard → Agent → Gateway → Smart Contract → Settle
- [ ] Record demo video showing the full Journey 2 flow (from PRD)
- [ ] Write README with architecture diagram
- [ ] Deploy dashboard to Vercel
- [ ] Deploy gateway to Railway/Render
- [ ] Submit to all 3 bounty tracks

---

## 6. Demo Script (For Judges)

**Narrative:** "Today's AI agents are financially blind. They hit a paywall and they stop. We built Flux so they never stop."

**Live Demo Flow (3 minutes):**

1. Open the Flux Dashboard. Show a registered agent "ResearchBot" with a $5 budget, max $0.10 per transaction, `only-verified: true`.

2. Show the Verified Vendor Registry — point out that vendors have staked sBTC as proof of good behavior.

3. Run the demo: the agent tries to fetch a premium news article. In the transaction ledger, watch the status change live:
   - `→ 402 RECEIVED` (x402 paywall detected)
   - `→ POLICY CHECK PASSED` ($0.02 < $0.10 max)
   - `→ ESCROW LOCKED` (USDCx locked on Stacks)
   - `→ DATA DELIVERED`
   - `→ ESCROW SETTLED` (vendor paid in USDCx)

4. **Dispute demo:** Trigger the mock vendor to return an empty payload. Watch:
   - `→ DISPUTE TRIGGERED`
   - `→ ESCROW REFUNDED` (USDCx back to agent)
   - `→ VENDOR SLASHED` (sBTC stake reduced for bad delivery)

5. Close: "Every one of these steps is on-chain on Stacks. The escrow is a Clarity contract. The vendor accountability is sBTC-backed. The protocol is x402. This is Stripe — but for machines, on Bitcoin."

---

## 7. Repository Structure

```
flux/
├── contracts/                  # Clarity smart contracts
│   ├── flux-registry.clar
│   ├── flux-escrow.clar
│   ├── flux-vendor.clar
│   └── tests/
├── gateway/                    # Node.js x402 proxy server
│   ├── src/
│   │   ├── proxy.ts
│   │   ├── x402-parser.ts
│   │   ├── escrow-client.ts    # Stacks contract caller
│   │   └── policy-checker.ts
│   └── package.json
├── sdk/                        # @flux/sdk TypeScript package
│   ├── src/
│   │   ├── FluxClient.ts
│   │   └── types.ts
│   └── package.json
├── dashboard/                  # Next.js developer dashboard
│   ├── app/
│   │   ├── page.tsx            # Home / onboarding
│   │   ├── agents/
│   │   └── vendors/
│   └── package.json
├── demo/                       # Mock x402 vendor + demo scripts
│   ├── mock-vendor-server.ts
│   └── run-demo.ts
├── PRD.md
├── HACKATHON_PLAN.md
└── README.md
```

---

## 8. Risks & Mitigations

| Risk | Likelihood | Mitigation |
|:---|:---|:---|
| Stacks block time (~10 min) too slow for real-time feel | High | Gateway operates off-chain; smart contract is only final settlement. Show "optimistic" state immediately, chain confirms in background. |
| USDCx contract address on testnet not easily available | Medium | Use a mock SIP-010 fungible token deployed by the team as stand-in; note in submission that production uses real USDCx. |
| x402 spec is still evolving (Coinbase-led) | Low | Implement the latest published spec; note in docs that Flux will track spec updates. |
| Smart contract bug in demo | Medium | Run Clarinet tests. Keep a "pre-settled" demo state as fallback so the dashboard story still works even if live contract fails. |
| sBTC testnet availability | Low | Stacks testnet has sBTC testnet tokens; use Clarinet simnet as fallback for pure contract demos. |

---

## 9. Unique Differentiators for the Judges

1. **First x402 implementation on Stacks.** Not just a concept — a working gateway.
2. **sBTC as reputation collateral.** Genuinely novel use: Bitcoin as vendor accountability bond.
3. **Three bounties, one coherent product.** You're not hacking in bounty features — USDCx, sBTC, and x402 are each load-bearing parts of the architecture.
4. **The "AI Agent" narrative is zeitgeist.** Every judge understands why this is needed right now.
5. **Clear monetization path.** Flux can charge 0.5% on TPV — just like Stripe. This is a real business, not a hackathon toy.
