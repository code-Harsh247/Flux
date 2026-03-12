# Flux Dashboard — Plan

## Overview

The Developer Dashboard is the human control center for Flux. It lets developers register agents, fund them with USDCx, set budget policies, monitor live transactions, and browse the sBTC vendor registry — all from a connected Stacks wallet.

It is a Next.js 14 App Router application. All blockchain reads come from the Stacks API. Writes go through the user's Stacks wallet (Leather/Xverse) via `@stacks/connect`. Real-time updates are pushed via WebSocket from the Gateway.

---

## Tech Stack

| Tool | Version | Purpose |
|:---|:---|:---|
| Next.js | 14 (App Router) | Framework |
| TypeScript | 5.x | Type safety |
| Tailwind CSS | 3.x | Styling |
| shadcn/ui | latest | Component library (built on Radix UI) |
| `@stacks/connect` | latest | Wallet connection + transaction signing |
| `@stacks/network` | latest | Stacks API calls |
| `@stacks/transactions` | latest | Read-only contract calls |
| `ws` / native WebSocket | — | Live Gateway event feed |
| `zustand` | 4.x | Client-side state (wallet, agents) |
| `react-query` (TanStack) | 5.x | Server state, caching, refetching |

---

## Project Structure

```
dashboard/
├── app/
│   ├── layout.tsx                   ← Root layout, wallet provider, nav
│   ├── page.tsx                     ← Landing / onboarding
│   ├── agents/
│   │   ├── page.tsx                 ← Agent list view
│   │   └── [agentId]/
│   │       └── page.tsx             ← Individual agent detail view
│   ├── vendors/
│   │   └── page.tsx                 ← Verified vendor registry
│   └── demo/
│       └── page.tsx                 ← Live interactive demo
├── components/
│   ├── layout/
│   │   ├── Navbar.tsx
│   │   └── Sidebar.tsx
│   ├── wallet/
│   │   └── ConnectWallet.tsx        ← Leather/Xverse connect button
│   ├── agents/
│   │   ├── AgentCard.tsx            ← Summary card for agent list
│   │   ├── AgentPolicyEditor.tsx    ← Sliders/inputs for budget rules
│   │   ├── AgentBalanceBar.tsx      ← Visual balance + daily spend progress
│   │   └── CreateAgentModal.tsx     ← New agent registration form
│   ├── escrow/
│   │   ├── TransactionFeed.tsx      ← Real-time live escrow feed (WebSocket)
│   │   ├── TransactionRow.tsx       ← Single tx row: vendor, amount, status badge
│   │   └── EscrowStatusBadge.tsx    ← LOCKED / SETTLED / REFUNDED / DISPUTED
│   ├── vendors/
│   │   ├── VendorCard.tsx           ← Vendor name, endpoint, sBTC stake, dispute count
│   │   └── RegisterVendorModal.tsx  ← Stake sBTC to join registry
│   └── ui/                          ← shadcn/ui components (Button, Input, etc.)
├── lib/
│   ├── stacks.ts                    ← Stacks network config + read-only call helpers
│   ├── contracts.ts                 ← Typed wrappers for each contract's functions
│   ├── websocket.ts                 ← WebSocket client + event listener setup
│   └── utils.ts                     ← formatUSDCx, formatSBTC, truncatePrincipal
├── hooks/
│   ├── useWallet.ts                 ← Connected wallet state (address, balance)
│   ├── useAgents.ts                 ← Fetches agent list for connected wallet
│   ├── useAgent.ts                  ← Fetches single agent details + policy
│   ├── useEscrowFeed.ts             ← WebSocket subscription for live escrow events
│   └── useVendors.ts                ← Fetches vendor registry from chain
├── store/
│   └── walletStore.ts               ← Zustand store: wallet address, USDCx balance
├── types/
│   ├── agent.ts
│   ├── escrow.ts
│   └── vendor.ts
├── public/
│   └── flux-logo.svg
├── package.json
├── tailwind.config.ts
└── tsconfig.json
```

---

## Pages

---

### `/` — Landing / Onboarding

**Purpose:** First screen for new users. Converts a visitor into someone with a funded agent.

**Content:**
1. Hero: "The Financial OS for AI Agents" + Connect Wallet button
2. Once wallet is connected:
   - Show current USDCx balance of connected wallet
   - "Create your first agent" CTA → opens `CreateAgentModal`
   - "Deposit USDCx into your agent pool" flow
3. If user already has agents → redirect to `/agents`

**Onboarding Steps UI (step indicator):**
```
[1. Connect Wallet] → [2. Deposit USDCx] → [3. Create Agent] → [4. Add SDK to your code]
```

---

### `/agents` — Agent List

**Purpose:** Overview of all agents belonging to the connected wallet.

**Layout:** Grid of `AgentCard` components.

**Each `AgentCard` shows:**
- Agent name + ID
- USDCx balance (with color: green if healthy, yellow if low, red if empty)
- Status: ACTIVE / PAUSED badge
- Daily spend progress bar: `spent-today / daily-limit`
- Last transaction timestamp
- Quick actions: "Edit Policy" | "Deposit" | "Pause"

**Page actions:**
- "+ New Agent" button → `CreateAgentModal`
- Filter/sort by: balance, last active, status

---

### `/agents/[agentId]` — Agent Detail View

**Purpose:** Deep dive into a single agent. This is the most important page for the demo.

**Layout:** Two-column

**Left Column — Configuration Panel:**
- Agent ID + owner address
- `AgentBalanceBar` — visual USDCx balance + deposit/withdraw buttons
- `AgentPolicyEditor`:
  - Max per transaction: number input (+ "in USD" helper text)
  - Daily limit: number input
  - Only verified vendors: toggle switch
  - Dispute window (blocks): slider (5–144 blocks)
  - Save Policy → triggers `update-policy` contract call via wallet

**Right Column — Live Transaction Feed:**
- `TransactionFeed` component — real-time WebSocket stream
- Each row (`TransactionRow`):
  - Timestamp
  - Vendor name (resolved from vendor registry) + truncated principal
  - Amount in USDCx (e.g., `$0.0005`)
  - Memo (e.g., `access:article:abc123`)
  - `EscrowStatusBadge`: LOCKED / SETTLED / REFUNDED / DISPUTED
  - Expand row → show escrow ID, block heights, tx hash link to Stacks Explorer

**Status badge colors:**
- LOCKED → yellow (pulsing animation)
- SETTLED → green
- REFUNDED → blue
- DISPUTED → red

---

### `/vendors` — Verified Vendor Registry

**Purpose:** Browse all vendors who have staked sBTC. Agents with `only-verified: true` can only pay these vendors.

**Layout:** Table/grid of `VendorCard`

**Each `VendorCard` shows:**
- Vendor name
- API endpoint (masked: `https://api.acme.com/...`)
- sBTC staked (in satoshis + USD equivalent)
- Dispute count + "Reputation" bar (visual: fewer disputes = greener)
- Registered since (block height → human date)
- Status: ACTIVE / UNBONDING

**Page actions:**
- "Register as a Vendor" button → `RegisterVendorModal`
  - Input: vendor name, API endpoint URL
  - sBTC amount to stake (min 0.001 sBTC enforced)
  - "Stake & Register" → triggers `register-vendor` contract call via wallet

---

### `/demo` — Interactive Live Demo

**Purpose:** Hackathon-specific page. Lets a judge press one button and watch the entire Flux flow animate in real time. No setup needed.

**Layout:** Two-panel

**Left Panel — Demo Control:**
- Pre-populated "ResearchBot" agent (demo wallet)
- "Run Happy Path" button → triggers a real Gateway proxy call to the mock vendor
- "Run Dispute Path" button → triggers a call where mock vendor returns empty payload
- Agent balance display (decrements and refunds in real time)

**Right Panel — Live Flow Visualizer:**
A vertical stepper that lights up each stage as it happens:
```
[ ] 1. Agent requests article
[ ] 2. Vendor returns HTTP 402
[ ] 3. x402 payload parsed
[ ] 4. Policy check passed ✓
[ ] 5. Escrow LOCKED on Stacks
[ ] 6. Re-request with payment proof
[ ] 7. Vendor delivers data
[ ] 8. Agent confirms delivery
[ ] 9. Escrow SETTLED → vendor paid
```
For the dispute path, steps 8–9 become:
```
[ ] 8. Agent detects empty response
[ ] 9. Dispute triggered
[!] 10. Escrow REFUNDED → agent balance restored
[!] 11. Vendor SLASHED → sBTC stake reduced
```

---

## Key Components

### `ConnectWallet.tsx`
Uses `@stacks/connect` `showConnect`. Stores connected wallet address in Zustand. Displays truncated principal + USDCx balance when connected.

### `AgentPolicyEditor.tsx`
Form with controlled inputs. On submit, calls `openContractCall` from `@stacks/connect` targeting `flux-registry.update-policy`. Shows Tx pending → confirmed state.

### `TransactionFeed.tsx`
Connects to Gateway WebSocket (`ws://gateway/ws`) via `useEscrowFeed` hook. Maintains an ordered list of escrow events in local state. New events prepend to the top with a fade-in animation. Filters by `agentId`.

### `EscrowStatusBadge.tsx`
Simple badge component. Accepts `status: "locked" | "settled" | "refunded" | "disputed"` and renders the right color + label.

### `CreateAgentModal.tsx`
Multi-step modal:
1. Enter agent name
2. Set initial policy (max-per-tx, daily-limit)
3. Initial deposit amount
4. Confirm → calls `register-agent` + `deposit-funds` via wallet in sequence (two txs or batch)

---

## Data Flow

### Reading On-Chain Data
All read-only contract queries go through `lib/contracts.ts` which wraps `callReadOnlyFunction` from `@stacks/transactions`.

```
useAgents() hook
  → calls contracts.getAgentsByOwner(principal)
  → calls flux-registry.get-agents-by-owner (read-only)
  → returns agent ID list

useAgent(id) hook  
  → calls contracts.getAgent(id)
  → calls flux-registry.get-agent (read-only)
  → returns agent map
```

React Query handles caching and background refetching every 30 seconds.

### Writing On-Chain Data
All writes go through `@stacks/connect`'s `openContractCall`. This triggers the user's wallet (Leather/Xverse) to pop a confirmation modal. The Dashboard never holds or broadcasts private keys.

### Real-Time
The `useEscrowFeed(agentId)` hook opens a WebSocket to the Gateway and filters events by `agentId`. Events update local React state directly — no polling needed.

---

## Stacks Wallet Integration

**Supported wallets:** Leather, Xverse (both support `@stacks/connect` v7+)

**Auth flow:**
1. User clicks "Connect Wallet"
2. `showConnect` opens wallet chooser
3. On auth, wallet returns `appPrivateKey` + `stxAddress` (testnet/mainnet)
4. Store address in Zustand and localStorage

**Transaction signing:**
All contract writes use `openContractCall`:
```typescript
openContractCall({
  contractAddress: REGISTRY_CONTRACT_ADDRESS,
  contractName: "flux-registry",
  functionName: "update-policy",
  functionArgs: [...],
  network: STACKS_NETWORK,
  onFinish: ({ txId }) => { /* show pending state */ },
  onCancel: () => { /* user rejected */ }
});
```

---

## Environment Variables

```env
NEXT_PUBLIC_STACKS_NETWORK=testnet
NEXT_PUBLIC_STACKS_API_URL=https://api.testnet.hiro.so
NEXT_PUBLIC_GATEWAY_URL=http://localhost:3001
NEXT_PUBLIC_GATEWAY_WS_URL=ws://localhost:3002

# Contract addresses (after deployment)
NEXT_PUBLIC_REGISTRY_CONTRACT=SP.../flux-registry
NEXT_PUBLIC_ESCROW_CONTRACT=SP.../flux-escrow
NEXT_PUBLIC_VENDOR_CONTRACT=SP.../flux-vendor
NEXT_PUBLIC_USDCX_CONTRACT=SP.../mock-usdcx
```

---

## UI/UX Design Principles

- **Dark theme** — crypto-native aesthetic, terminal feel
- **Monospace font for addresses and amounts** — makes principals + USDCx values readable
- **Optimistic UI** — show "pending" state immediately after wallet confirmation, resolve to on-chain state when tx confirms
- **No page reloads** — all contract calls and updates are async with loading spinners; never redirect away
- **Mobile-responsive** — dashboard should work on a tablet for demo portability

---

## Files to Create

```
dashboard/
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── agents/
│   │   ├── page.tsx
│   │   └── [agentId]/
│   │       └── page.tsx
│   ├── vendors/
│   │   └── page.tsx
│   └── demo/
│       └── page.tsx
├── components/
│   ├── layout/Navbar.tsx
│   ├── layout/Sidebar.tsx
│   ├── wallet/ConnectWallet.tsx
│   ├── agents/AgentCard.tsx
│   ├── agents/AgentPolicyEditor.tsx
│   ├── agents/AgentBalanceBar.tsx
│   ├── agents/CreateAgentModal.tsx
│   ├── escrow/TransactionFeed.tsx
│   ├── escrow/TransactionRow.tsx
│   ├── escrow/EscrowStatusBadge.tsx
│   ├── vendors/VendorCard.tsx
│   └── vendors/RegisterVendorModal.tsx
├── lib/
│   ├── stacks.ts
│   ├── contracts.ts
│   ├── websocket.ts
│   └── utils.ts
├── hooks/
│   ├── useWallet.ts
│   ├── useAgents.ts
│   ├── useAgent.ts
│   ├── useEscrowFeed.ts
│   └── useVendors.ts
├── store/
│   └── walletStore.ts
├── types/
│   ├── agent.ts
│   ├── escrow.ts
│   └── vendor.ts
├── package.json
├── tailwind.config.ts
└── tsconfig.json
```
