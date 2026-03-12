# Flux Gateway — Plan

## Overview

The Gateway is the backbone of Flux. It is a Node.js/Express proxy server that sits between the AI agent and the external internet. It intercepts HTTP 402 responses, enforces budget policies, manages the escrow lifecycle, and implements the x402 payment protocol end-to-end.

The agent developer points their agent's HTTP client at the Gateway instead of the open internet. Everything else is automatic.

```
Agent fetch("https://premium-api.com/data")
         ↓
  [FLUX GATEWAY]
  1. Forward request to vendor
  2. Vendor returns 402 + x402 payload
  3. Parse payload, check policy (on-chain)
  4. Lock escrow (on-chain)
  5. Re-request with payment proof
  6. Vendor delivers data
  7. Forward data to agent
  8. Agent confirms or disputes
  9. Settle or refund (on-chain)
```

---

## Responsibilities

| Responsibility | Description |
|:---|:---|
| **x402 Interception** | Detects HTTP 402 responses and parses the structured payment payload |
| **Policy Enforcement** | Reads agent's budget policy from `flux-registry.clar` before approving any payment |
| **Escrow Management** | Calls `flux-escrow.clar` to lock, settle, or dispute transactions |
| **Payment Proof Injection** | Re-submits vendor requests with a valid `Authorization: Flux-Payment` header |
| **Agent Identity** | Each agent request carries a signed `X-Flux-Agent-ID` header; Gateway verifies the signature |
| **Auto-Settlement** | Calls `auto-settle` on the contract after the dispute window expires |
| **WebSocket Feed** | Emits real-time transaction events to the Dashboard |

---

## Tech Stack

| Tool | Version | Purpose |
|:---|:---|:---|
| Node.js | 20 LTS | Runtime |
| Express | 4.x | HTTP server + routing |
| TypeScript | 5.x | Type safety |
| `@stacks/transactions` | latest | Build and broadcast Clarity contract calls |
| `@stacks/network` | latest | Testnet/mainnet config |
| `@stacks/encryption` | latest | Signature verification for agent identity |
| `ws` | 8.x | WebSocket server for Dashboard live feed |
| `zod` | 3.x | Runtime validation of x402 payloads |
| `dotenv` | latest | Environment config |
| `pino` | latest | Structured logging |

---

## Project Structure

```
gateway/
├── src/
│   ├── index.ts               ← Express app entry point
│   ├── config.ts              ← Env vars, network config, contract addresses
│   ├── routes/
│   │   ├── proxy.ts           ← POST /proxy — main agent proxy route
│   │   ├── escrow.ts          ← GET /escrow/:id, POST /settle/:id, POST /dispute/:id
│   │   └── agent.ts           ← GET /agent/:id/balance, GET /agent/:id/history
│   ├── middleware/
│   │   ├── auth.ts            ← Verify X-Flux-Agent-ID signature
│   │   └── rateLimit.ts       ← Basic rate limiting per agent
│   ├── services/
│   │   ├── x402Parser.ts      ← Parse and validate x402 402 response payloads
│   │   ├── policyChecker.ts   ← Read-only call to flux-registry.check-policy
│   │   ├── escrowClient.ts    ← All flux-escrow contract interactions
│   │   ├── vendorClient.ts    ← flux-vendor read-only queries (is-verified)
│   │   └── autoSettler.ts     ← Background job to auto-settle expired escrows
│   ├── websocket/
│   │   └── eventBus.ts        ← WebSocket server, emits events to Dashboard
│   └── types/
│       ├── x402.ts            ← x402 payload type definitions
│       ├── escrow.ts          ← Escrow status types
│       └── agent.ts           ← Agent identity types
├── package.json
├── tsconfig.json
└── .env.example
```

---

## API Endpoints

### `POST /proxy`
The primary route. The agent sends all outbound HTTP requests through this endpoint.

**Request:**
```json
{
  "method": "GET",
  "url": "https://premium-api.com/data/article-123",
  "headers": {
    "X-Flux-Agent-ID": "ResearchBot_001",
    "X-Flux-Signature": "<ed25519 sig of request hash>"
  },
  "body": null
}
```

**Flow:**
1. Verify `X-Flux-Signature` against agent's registered public key.
2. Forward request to `url`.
3. If response is NOT 402 → return response as-is to agent.
4. If response IS 402 → trigger x402 payment flow (see below).

**Response:** The final vendor response (after payment), forwarded to the agent.

---

### `POST /settle/:escrowId`
Called by the agent after it successfully evaluates the received data.

**Request headers:** `X-Flux-Agent-ID`, `X-Flux-Signature`

**Flow:**
1. Verify agent owns the escrow.
2. Call `flux-escrow.settle` on-chain.
3. Emit `escrow:settled` WebSocket event.

---

### `POST /dispute/:escrowId`
Called by the agent when the received data is bad (empty, error, corrupt).

**Request body:**
```json
{
  "reason": "empty_payload" | "http_error" | "schema_mismatch"
}
```

**Flow:**
1. Verify agent owns the escrow.
2. Call `flux-escrow.dispute` on-chain.
3. Emit `escrow:disputed` + `vendor:slashed` WebSocket events.

---

### `GET /escrow/:escrowId`
Returns current on-chain status of an escrow. Used by Dashboard.

**Response:**
```json
{
  "escrowId": "esc_abc123",
  "agentId": "ResearchBot_001",
  "vendor": "SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ",
  "amount": 500,
  "amountUSD": "0.0005",
  "status": "locked",
  "lockedAt": 850000,
  "disputeWindowExpiresAt": 850010,
  "memo": "access:article:abc123"
}
```

---

### `GET /agent/:agentId/balance`
Returns agent's current USDCx balance from `flux-registry`.

---

### `GET /agent/:agentId/history`
Returns paginated list of escrow records for this agent.

---

## x402 Payment Flow (Core Logic)

### Step 1: Receive 402

Vendor responds with:
```
HTTP 402 Payment Required
Content-Type: application/json

{
  "version": "1.0",
  "network": "stacks",
  "token": "USDCx",
  "amount": "500",
  "recipient": "SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ",
  "expiry": 1741900800,
  "memo": "access:article:abc123",
  "paymentEndpoint": "https://premium-api.com/payment-verify"
}
```

### Step 2: Validate x402 Payload (x402Parser.ts)

Checks:
- Schema is valid (all required fields present)
- `network === "stacks"` and `token === "USDCx"`
- `expiry` is in the future
- `recipient` is a valid Stacks principal
- `amount` is a positive integer

Error → immediately return `402` to agent with `reason: "invalid_x402_payload"`.

### Step 3: Policy Check (policyChecker.ts)

Read-only call to `flux-registry.check-policy`:
- `amount` ≤ `max-per-tx` on agent's policy
- `amount` + `spent-today` ≤ `daily-limit`
- If `only-verified`: `flux-vendor.is-verified(recipient)` returns true

Error → return `402` to agent with `reason: "policy_rejected"`.

### Step 4: Lock Escrow (escrowClient.ts)

Broadcast `flux-escrow.lock-escrow` transaction with:
- `escrow-id`: `esc_<uuid>`
- `agent-id`: from request header
- `vendor`: `recipient` from x402 payload
- `amount`: from x402 payload
- `dispute-window`: 10 (blocks) — configurable per agent
- `memo`: from x402 payload

Wait for transaction to be included in the mempool (optimistic) or confirmed (strict mode, configurable).

Emit `escrow:locked` WebSocket event with all details.

### Step 5: Re-request with Payment Proof

Re-submit the original request with:
```
Authorization: Flux-Payment <stacks-tx-id>
X-Flux-Escrow-ID: esc_abc123
X-Flux-Agent-ID: ResearchBot_001
```

### Step 6: Forward Response to Agent

Return the vendor's response to the agent. Include metadata header:
```
X-Flux-Escrow-ID: esc_abc123
X-Flux-Payment-Status: pending
```

The agent can now call `/settle/:id` or `/dispute/:id`.

### Step 7: Auto-settle Background Job

`autoSettler.ts` runs on an interval (every 2 minutes). It:
1. Queries all escrows with status `"locked"`.
2. For each, checks if `dispute-window` has expired (`current-block > locked-at + dispute-window`).
3. If expired, broadcasts `auto-settle` transaction on-chain.
4. Emits `escrow:auto-settled` WebSocket event.

---

## WebSocket Events

The Gateway exposes a WebSocket server on `/ws`. The Dashboard connects to receive live updates.

| Event | Payload | Triggered By |
|:---|:---|:---|
| `escrow:locked` | `{ escrowId, agentId, vendor, amount, memo }` | lock-escrow success |
| `escrow:settled` | `{ escrowId, agentId, vendor, amount }` | settle success |
| `escrow:disputed` | `{ escrowId, agentId, reason }` | dispute success |
| `escrow:auto-settled` | `{ escrowId, agentId }` | auto-settler job |
| `vendor:slashed` | `{ vendor, slashAmount, remainingStake }` | dispute triggers slash |
| `policy:rejected` | `{ agentId, reason, amount, vendor }` | policy check failure |

---

## Agent Authentication

Each agent has an **Ed25519 keypair** generated by the `@flux/sdk` at provisioning time:
- **Private key:** stored securely by the agent runtime (never sent to Gateway)
- **Public key:** registered on-chain in `flux-registry` when the agent is created

Every request to the Gateway includes:
```
X-Flux-Agent-ID: ResearchBot_001
X-Flux-Signature: <base64 Ed25519 signature of SHA256(method + url + timestamp)>
X-Flux-Timestamp: 1741900800   ← prevents replay attacks (±30s window)
```

`auth.ts` middleware verifies the signature against the public key fetched from `flux-registry` on-chain.

---

## Environment Variables (`.env.example`)

```env
# Stacks Network
STACKS_NETWORK=testnet              # testnet | mainnet
STACKS_API_URL=https://api.testnet.hiro.so

# Contract Addresses (set after deployment)
REGISTRY_CONTRACT=SP.../flux-registry
ESCROW_CONTRACT=SP.../flux-escrow
VENDOR_CONTRACT=SP.../flux-vendor
USDCX_CONTRACT=SP.../mock-usdcx

# Gateway Signing Key (the Gateway's own Stacks wallet for broadcasting txs)
GATEWAY_PRIVATE_KEY=<stacks private key>
GATEWAY_STACKS_ADDRESS=SP...

# Server
PORT=3001
WS_PORT=3002

# Auto-settler
AUTO_SETTLER_INTERVAL_MS=120000     # 2 minutes
DEFAULT_DISPUTE_WINDOW_BLOCKS=10

# Logging
LOG_LEVEL=info
```

---

## Error Handling Strategy

| Scenario | Gateway Response |
|:---|:---|
| x402 payload malformed | `402` with `{ error: "invalid_x402_payload" }` |
| Policy rejected | `402` with `{ error: "policy_rejected", reason: "..." }` |
| Agent paused | `403` with `{ error: "agent_paused" }` |
| Stacks tx broadcast fails | `503` with `{ error: "blockchain_unavailable" }` — do NOT deduct balance |
| Vendor returns non-200 after payment | Forward response + flag escrow as auto-disputable |
| Invalid agent signature | `401` with `{ error: "invalid_signature" }` |

All errors are logged with `pino` including `escrowId`, `agentId`, `vendor`, and a unique `requestId`.

---

## Files to Create

```
gateway/
├── src/
│   ├── index.ts
│   ├── config.ts
│   ├── routes/
│   │   ├── proxy.ts
│   │   ├── escrow.ts
│   │   └── agent.ts
│   ├── middleware/
│   │   ├── auth.ts
│   │   └── rateLimit.ts
│   ├── services/
│   │   ├── x402Parser.ts
│   │   ├── policyChecker.ts
│   │   ├── escrowClient.ts
│   │   ├── vendorClient.ts
│   │   └── autoSettler.ts
│   ├── websocket/
│   │   └── eventBus.ts
│   └── types/
│       ├── x402.ts
│       ├── escrow.ts
│       └── agent.ts
├── package.json
├── tsconfig.json
└── .env.example
```
