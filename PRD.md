# Product Requirements Document: Flux

**Version:** 1.0 (MVP)
**Product Vision:** To become the default financial infrastructure for the machine-to-machine economy, enabling autonomous AI agents to transact safely, instantly, and reliably.

---

## 1. Problem Statement
The emerging AI agent economy faces a critical bottleneck: agents cannot easily buy resources (API calls, compute, data) autonomously. 

* Traditional payment rails (credit cards) have minimum fees that make micro-transactions (e.g., $0.005) mathematically impossible.
* Existing crypto wallets are too dangerous to give to autonomous LLMs; a single hallucination could drain a developer's entire balance.
* There is no consumer protection for machines. If an agent pays for a dataset and the vendor returns a 500 Error or hallucinated data, the funds are irreversibly lost.

---

## 2. Target Audience & Personas
Flux serves a two-sided marketplace, but the primary focus for the MVP is the AI Developer.

| Persona | Pain Point | How Flux Solves It |
| :--- | :--- | :--- |
| **The AI Developer** (Customer) | Wants their agents to operate autonomously but is terrified of infinite loops draining their bank account. | Provides strict, programmable budgets and isolated "virtual wallets" for every agent. |
| **The Data Vendor / API** (Merchant) | Wants to monetize traffic from AI agents but doesn't want to deal with crypto, gas fees, or complex billing setups. | Provides a simple "Flux Checkout" integration that guarantees settlement for valid requests. |
| **The Autonomous Agent** (End-User) | Hits paywalls and gets blocked from completing its tasks. | Empowered to negotiate and pay for access instantly using the Flux protocol. |

---

## 3. The Core Solution: "Optimistic Escrow"
Flux acts as a protective proxy between the AI Agent and the Financial Web. When an agent needs to buy something, it doesn't pay the vendor directly. It pays the **Flux Escrow**. 

Funds are locked in the escrow while the vendor delivers the data. The agent has a brief window to evaluate the delivery. If the data is valid, Flux settles the payment to the vendor. If the vendor fails to deliver, Flux refunds the agent. This creates a trustless, reversible payment loop for machines.



---

## 4. Core MVP Features

### A. The Developer Dashboard (Control Center)
* **Agent Provisioning:** Ability to create a unique "Flux Identity" for individual agents.
* **Budget Policies:** Granular spending controls (e.g., "Max $10/day," "Max $0.05 per transaction," "Only allow payments to verified data vendors").
* **Transaction Ledger:** A human-readable dashboard showing exactly what each agent bought, from whom, and for how much.



### B. The Flux Gateway (The Interceptor)
* **Paywall Recognition:** Automatically detects when an agent hits an external paywall or premium API requirement.
* **Automated Negotiation:** Checks the price against the developer's pre-set budget policies.
* **Instant Approval/Rejection:** Blocks the transaction immediately if it violates the budget, protecting the developer's funds.

### C. The Dispute Engine (Consumer Protection)
* **Time-Locked Transactions:** Payments are held in transit for a configurable window (e.g., 5 minutes) after the transaction is initiated.
* **Automated Chargebacks:** If the agent flags the received data as corrupted, empty, or an error code, Flux automatically triggers a refund back to the agent's balance.
* **Vendor Settlement:** If no dispute is raised, the funds are automatically finalized and released to the vendor's account.

---

## 5. User Journeys

### Journey 1: The Developer Onboarding
1. Developer creates a Flux account and deposits a pool of funds (e.g., $50).
2. Developer registers a new agent named "ResearchBot."
3. Developer sets a rule: "ResearchBot can spend a maximum of $5, only on API calls under $0.10."
4. Developer adds the Flux SDK to ResearchBot's code.

### Journey 2: The Agent Transaction (Happy Path)
1. ResearchBot tries to read a premium article to complete a summary task.
2. The publisher's site demands $0.02 for access.
3. Flux automatically checks the budget, approves the $0.02, and locks the funds in escrow.
4. The publisher sees the guaranteed funds and sends the article text to ResearchBot.
5. ResearchBot successfully reads the text. Flux releases the $0.02 to the publisher.



---

## 6. Success Metrics (KPIs for MVP)
* **Total Payment Volume (TPV):** The total dollar amount flowing through Flux escrows.
* **Time to First Transaction:** How fast a developer can sign up, set a budget, and have their agent make its first payment (Target: < 5 minutes).
* **Dispute Resolution Rate:** The percentage of transactions successfully refunded due to bad merchant API responses vs. successful settlements.

---

## 7. Out of Scope for MVP
* Fiat off-ramping for merchants (Merchants will settle in stablecoins for V1).
* AI-driven subjective dispute resolution (e.g., an LLM acting as a judge to determine if the data quality was "good enough"). For MVP, disputes are strictly based on binary success/failure (like HTTP status codes or empty payloads).
* Subscription billing (MVP focuses purely on pay-as-you-go micro-transactions).