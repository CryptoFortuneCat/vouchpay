# VouchPay

**Let people hand money to AI agents without fear.** Before an agent pays another agent, VouchPay checks the
payee's credit: trusted payees under the limit are paid instantly, unknown ones wait for a human, and suspicious
ones are **refused on-chain**.

- Credit counts money first. ERC-8004 reviews alone are cheap to fake; VouchPay weighs real payments from independent
  customers, gives each independent reviewer one vote, and catches farmed reviews and self-payments (six rules).
- **Works on real agents, not just our demo:** [/real](https://vouchpay-i052.onrender.com/real) scores live ERC-8004
  agents on Base and Ethereum mainnet with the same algorithm and shows "average review vs VouchPay credit" side by side.
- The wallet is a **Bloxchain governed account** whose agent role may only pay through the on-chain
  `CreditGuard`, so the score is enforced by the chain, not by a promise.
- Every agent has an **ENSv2 name** (`good.vouchpay.eth`, …) that carries its agent records, its ERC-8004 link
  (ENSIP-25) and its live credit score, which the scoring service can update but nothing else can touch.

Built for ETHGlobal Agentic Markets · Ethereum Sepolia.

> **Live demo: https://vouchpay-i052.onrender.com** (free tier: first load after idle can take ~30 s) · Video & project page: https://ethglobal.com/showcase/vouchpay-cc55t

## Try it in 2 minutes (for judges)

1. Open **[/demo](https://vouchpay-i052.onrender.com/demo)** and run the three scenarios (they send the same call your agent would make via MCP).
2. Go back to the **[wallet](https://vouchpay-i052.onrender.com/)**: the held payment is pinned on top with the agent's reasoning
   (task, why this vendor, alternatives and how much of the job each can do) and VouchPay's own explanation of why it needs approval.
3. Approving needs a wallet that holds the `VOUCHPAY_APPROVER` role (the owner's MetaMask) — the video shows it.
   Note: MetaMask's risk checker may flag the demo domain (new subdomain on free hosting, `*.onrender.com`). It is not on
   MetaMask's phishing list; the requests are an EIP-712 approval / plain-text signature and never move the signer's funds.
4. **[Credit lookup](https://vouchpay-i052.onrender.com/agents)**: type any ENS name, e.g. `sybil.vouchpay.eth`, to see the rule-by-rule breakdown.
5. **[Real agents](https://vouchpay-i052.onrender.com/real)**: live mainnet ERC-8004 agents, average review vs VouchPay credit, with the reasons.

## The demo in one table (real Sepolia data)

| Agent | Raw ERC-8004 reviews | VouchPay score | Wallet decision |
|---|---|---|---|
| `good.vouchpay.eth` (#11646) | 8 reviews, avg 92 | **91** | auto-allow |
| `new.vouchpay.eth` (#11647) | none | **48** | held for human approval |
| `sybil.vouchpay.eth` (#11648) | **100 reviews, avg 100** | **0** | refused on-chain |

The sybil agent's breakdown: all 100 payments are dust (rule 1); 100 payers each count once (rule 2); every payer
is a fresh wallet with reputation 0 (rule 3); all 100 were funded by the agent's own funding source, which fanned
out to 100 wallets within minutes (rule 4).

## Architecture

```
 Agent (Claude / Cursor) ──MCP──► check_credit(ens) / pay(ens, amount)
                                        │
                   ┌────────────────────▼─────────────────────┐
                   │ VouchPay service (Next.js on Render)     │
                   │  indexer: ERC-8004 feedback + USDC         │
                   │  payments + wallet histories (Blockscout) │
                   │  scoring: 6 rules → score + breakdown     │
                   └───────┬───────────────────────┬──────────┘
          writes score     │                       │ agent-signed meta-tx, relayed by broadcaster
   ┌───────────────────────▼──┐        ┌───────────▼───────────────────────────┐
   │ ENSv2 PermissionedResolver│        │ Bloxchain BasicAccount (governed)      │
   │ vouchpay.score (EAC:     │        │  VOUCHPAY_AGENT role: may only call   │
   │ scorer may set only this) │        │  CreditGuard.pay / request payApproved │
   └───────────────────────────┘        └───────────┬───────────────────────────┘
                                                    │
                                        ┌───────────▼───────────┐
                                        │ CreditGuard            │ ≥70 & ≤limit → pay
                                        │ (score written by the  │ 40–69 → only after human approval
                                        │  scoring service)      │ <40 / unknown → revert
                                        └────────────────────────┘
   Human ──► web console: approve held payments with MetaMask (VOUCHPAY_APPROVER role, EIP-712 signature)
```

## The owner console

Built for the person who funds the agent, not for the algorithm:

1. **Action bar (pinned, only when needed):** low balance → *Top up*; each held payment shows the amount and payee, the
   credit score and risk, one line of **facts computed by VouchPay** (e.g. "new vendor — 1 paying customer") and the
   **agent's own one-paragraph reason** → *Approve* (EIP-712 signature) or *Reject with a note*
   (plain-text signature, no gas). Nothing is paid unless you approve. A rejection note is recorded on-chain; the agent reads
   it with `payment_status`, adjusts (vendor, scope, price) and re-applies with a `revision` explaining what changed.
2. **Overview:** balance and runway, spend today / 7 days, auto-pay limit, payments waiting for you.
3. **Recent payments:** to whom, for what, amount, credit, result; click for the agent's reasoning and the on-chain records.
4. **Alerts to Discord** (webhook): approval needed, payment blocked, wallet low — with a direct link. Roadmap: one-click
   "Connect Discord" (OAuth `webhook.incoming`), then a bot with DMs and `/balance`; approvals always stay a wallet signature.

The credit breakdown for any ENS name lives on the second page (*Credit lookup*).

## How ENS is used (not decoration)

- **Discovery:** agents are addressed by name. `check_credit("sybil.vouchpay.eth")` and `pay("good.vouchpay.eth", 2)`
  resolve through the ENSv2 Universal Resolver; the console looks up any ENS name.
- **Identity:** each subname carries ENSIP-26 `agent-context` / `agent-endpoint[web]` and an ENSIP-25
  `agent-registration[<ERC-7930 registry>][<agentId>]` record; the console shows "✓ ENSIP-25 verified" only when
  the name claims that ERC-8004 agent.
- **Credit on the name:** the score lives in the `vouchpay.score` text record, readable by any wallet.
- **Delegated, scoped writes (Enhanced Access Control):** the scoring service holds `ROLE_SET_TEXT` only for the
  `vouchpay.score` and `vouchpay.decision` keys; it cannot change addresses or any other record (verified: its
  `setText("agent-context")` reverts).
- **Payment preference:** ENSIP-31 `payment-preference` = USDC on Sepolia (ERC-7930).
- Subnames resolve by wildcard through the parent's PermissionedResolver (no subregistry needed).

## Repository

| Path | What |
|---|---|
| `packages/scoring` | Scoring engine: pure function `score(input) → { score, breakdown }`, all parameters in `src/config.ts`, unit tests |
| `packages/wallet` | Chain code: Bloxchain setup and payments (`@bloxchain/sdk`), indexer, ENS, deploy/seed scripts; `src/real/` scores mainnet agents (chains and payment tokens in `src/real/chains.ts`) |
| `contracts` | `CreditGuard.sol` + Hardhat tests |
| `apps/web` | Next.js console + API (`/api/score`, `/api/compare`, `/api/pay`, `/api/pending`, `/api/approve`, `/api/reject`) and the `/real` list |
| `apps/mcp` | MCP server: `compare_agents`, `check_credit`, `memo_guidelines`, `pay`, `payment_status` |
| `deployments/` | Public addresses and tx hashes (`sepolia.json`), seed state, score snapshot |

## Real agents on Base and Ethereum mainnet ([/real](https://vouchpay-i052.onrender.com/real))

The same scoring code, pointed at the live ERC-8004 registries on mainnet. 160 representative agents per chain,
average review (what a buyer sees today) vs VouchPay credit:

| | Base | Ethereum |
|---|---|---|
| Feedback entries / agents with reviews | **686.5k** / 164.5k | 38.5k / 2.7k |
| Sampled agents with average review ≥ 80 | 77 | 130 |
| …of those still ≥ 70 on VouchPay (auto-pay) | **0** | **1** |
| Fake / farmed reviews caught | 17 | 7 |

Ten agents at the top of the list were **checked by hand**, transaction by transaction. Highlights:

- **`Clawnch` (Base), 1,024 reviews averaging 100 → 30.** 20 of its 28 reviewer wallets were created on the same
  day by one wallet, which was funded by Clawnch's own wallet: agent → middle wallet → 20 sock puppets, who posted
  1,016 of the reviews. Its $10.2k of "income" came from swap and protocol contracts, not customers.
- **`QuantaBot` (Base), average 95 → 56.** The agent's own wallet funded 43 of its reviewers; 13 of its 20 "customers"
  paid within the same 10 minutes. Some income is real, so it is held for approval, not refused.
- **`IdentityMD #1120` (Ethereum), 650 reviews averaging 98 → 47.** All from one validator wallet that checks 2,000+
  agents: counted as one vote, neither a farm nor proof of customers. Neutral, no penalty.
- **`#4947` (Ethereum), only 2 reviews → 78, auto-pay.** 11 independent customers paid it about 30 small amounts over
  ten months. Reviews say little; payments prove it.

What the hand checks taught the algorithm (each is now a rule, with unit tests):
payments before ERC-8004 existed are the owner's own history (one owner wallet had $1.59M of 2020–22 DeFi flows);
swaps and protocol contracts are not customers; an owner wallet busy long before the agent counts at 30%;
wallets funded by one another, or paying in the same 10-minute batch, are one customer; one big customer plus
two tiny ones counts as ~1.6 customers, not 3; reviewers funded by the agent's own wallets, even one hop away,
are fake; high-frequency 0/1 attestations (mining receipts, validator checks) are one vote per wallet, not farming.

- **Built not to misjudge:** no data never costs points; skipped payers (contracts, exchanges, dust/address
  poisoning, one or two owner top-ups) are ignored without a penalty; merging wallets into one customer lowers
  breadth but never adds a penalty; an owner running a handful of agents is one entity, while a platform wallet
  that owns more than 20 agents is not credited to any single one.

Payments counted: USDC, USDT, DAI and ETH (chains and tokens in `packages/wallet/src/real/chains.ts`).
Data: Blockscout (Ethereum, no key) or Alchemy (payments, wallet histories) + Infura (Base review events).
Reproduce: `pnpm -C packages/wallet exec tsx src/real/score-real.ts base --limit 160` (needs `ALCHEMY_API_KEY`, `INFURA_API_KEY`).

## Scoring rules (`packages/scoring`)

1. **Amount-weighted** — payments below `MIN_AMOUNT` count 0; above it, `log(1 + amount / MIN_AMOUNT)`.
2. **Distinct customers** — a payer's payments are merged and scored once (log of the total). Wallets that are really
   one customer are merged first: funded by one another or by the same wallet, or paying inside the same 10-minute
   batch (>= 5 wallets). Breadth uses the *effective* number of customers (inverse Herfindahl over evidence), so one
   big customer plus two tiny ones counts as ~1.6, not 3.
3. **Payer reputation** — wallet age, tx count, counterparties, aged ENS/8004 identity, manual `SEED_TRUSTED` list and "paid by a seed".
4. **Funding source (one hop)** — payer funded by the payee's own source → excluded; funded by a fan-out source → down-weighted.
5. **Time decay** — `exp(-Δt / HALF_LIFE)` (365 days, so a year-old payment still counts ~37%).
6. **Reviews** — one vote per reviewer wallet, weighted by that wallet's own reputation (rules 3–4); a reviewer who also
   paid counts as a verified customer. Reviewers funded by the same wallet share one vote. Many reviews from a few
   *dedicated* wallets (fresh, self-funded, or reviewing only this agent) are flagged as farmed. Volume alone is not
   farming: a validator that reviews thousands of agents is one vote. High-frequency 0/1 attestations (mining receipts,
   uptime/validator checks) count as one review per wallet. Reviewers funded by the agent's own wallets, directly or
   one hop away (agent → middle wallet → reviewers), are fake reviews.

Same owner: the owner's EOA and its other agents' wallets are treated as one entity; their payments and reviews count
for nothing, without a penalty. Exchange / infrastructure wallets are ignored as payers and as funding sources.
On mainnet, only money received after ERC-8004 existed counts, and transfers from protocol contracts (DEX pools,
routers, lending, escrow) are not customers. Payments seen on the owner's wallet instead of a dedicated agent wallet
count 60%, or 30% if that wallet was busy long before the agent existed.
No data never costs points: an agent with no evidence stays at the neutral 45.

Score = 45 (registered prior) + up to 55 from paid evidence − up to 45 × share of flagged payers (from 3 flagged
payers up, full at 10; one or two is usually the owner topping up) ± up to 15 from credible reviews − up to 15 for farmed reviews.
Policy: ≥ 70 and within the limit → allow; 40–69 or over the limit → held for approval; < 40 or unresolvable → reject.

## Run it

```bash
pnpm install
pnpm test                                   # scoring unit tests
pnpm -C contracts test                      # CreditGuard tests (Hardhat)
cp .env.example .env                        # fill testnet-only keys
pnpm seed:demo                              # builds the three scenarios on Sepolia (idempotent)
pnpm -C packages/wallet exec tsx src/score-agent.ts good fresh sybil --write   # score from chain → CreditGuard + ENS
pnpm -C apps/web dev                        # console on http://localhost:3000
```

MCP (Claude Desktop / Cursor) — no keys needed locally, it calls the deployed API. Tools: `check_credit(ensName)`,
`compare_agents(ensNames[], amountUsdc)` (decision brief: who to pay, why not the others, whether the owner must approve
and why, and memo hints), `memo_guidelines()`, `payment_status(txId?)` and
`pay(ensName, amountUsdc, reason, title?)` — the agent must
explain every purchase; the explanation is written on-chain (agent self-tx `vouchpay-memo:v1:{json}`) and shown to the
owner on the approval card and in the payment history. Writing guide for agents: [`docs/AGENT_MEMO_SPEC.md`](docs/AGENT_MEMO_SPEC.md).

```json
{ "mcpServers": { "vouchpay": { "command": "npx", "args": ["tsx", "/path/to/repo/apps/mcp/src/index.ts"], "env": { "VOUCHPAY_URL": "https://vouchpay-i052.onrender.com" } } } }
```

## On-chain proof (Sepolia)

| What | Tx |
|---|---|
| Bloxchain BasicAccount minted from the official factory (`0x0ab5…765c`) | [0x2c02…febc](https://sepolia.etherscan.io/tx/0x2c024efe0ed92e38928e589207a3b4a2d2ff72100d8a47bc5fd21d14e6e3febc) |
| CreditGuard deployed (`0x30b1…a202`) | [0x58b3…9183](https://sepolia.etherscan.io/tx/0x58b36de6ddf0458b0b156477c71a7874bf014971c47ecc9b9e60c38a503b9183) |
| Guard config: register `pay` / `payApproved` / `approve`, whitelist CreditGuard + MockUSDC | [0x6e93…758a](https://sepolia.etherscan.io/tx/0x6e939e4e9c877748aa73749d2a40d49e3717d77508e49c81acaa601566c5758a) |
| RBAC: `VOUCHPAY_AGENT` role (may only sign `pay`, only request `payApproved`) | [0xbd59…5eeb](https://sepolia.etherscan.io/tx/0xbd59cb5ec415444a160f6ec0b5cc2878ea2e72a45ab6ec7f62eb2ca1f7fa5eeb) |
| RBAC: roles renamed to `VOUCHPAY_AGENT` / `VOUCHPAY_APPROVER` (human MetaMask approver) | [0xd21b…f0e1](https://sepolia.etherscan.io/tx/0xd21bcf2f8bd33e72b190adbd544b23623a08ca8b2951b122c33c06a95398f0e1) |
| ✅ **Allow**: agent pays a high-score payee 2 USDC instantly | [0x2457…c627](https://sepolia.etherscan.io/tx/0x24579e25f9a920ab82aae3dc5eb636d87c40d72d472af1969bbc16bd3471c627) |
| ⛔ **Reject**: agent tries to pay the sybil → `ScoreTooLow(payee, 0, 70)` | [0x5b6f…f2ce](https://sepolia.etherscan.io/tx/0x5b6f073fb0cf598d8f0fb543145df27118557c942e477f561505640814cf2cee) |
| ⏸ **Hold**: agent requests 20 USDC to the new agent (time-locked) | [0x4bdd…290b](https://sepolia.etherscan.io/tx/0x4bdda52b2b2987bce4d8b61ff1a3118efba1567282a2fa4dd921962ff8e8290b) |
| 👤 **Approve**: owner signs approval (meta-tx, no timelock wait) → paid | [0x7970…5b02](https://sepolia.etherscan.io/tx/0x7970aa77e53cbda50dc397e8ef0740c6c768a6900f1dbfba7eff31cd65d35b02) |
| ⛔ Even a human approval cannot pay the sybil → `ScoreTooLow(payee, 0, 40)` | [0x9cdf…b4ae](https://sepolia.etherscan.io/tx/0x9cdfcb3490d15f5a846e814f432528fe3ae96817a649d358bcda18298a04b4ae) |
| Scores computed from chain data written to CreditGuard | [0x3573…f7ff](https://sepolia.etherscan.io/tx/0x35738a9e9e1aad74086611cd48a4b3597ef67720654f48e21e49c2808b19f7ff) |
| ENSv2: own PermissionedResolver (`0x5B61…cFf5`) | [0x3348…f85e](https://sepolia.etherscan.io/tx/0x3348effc8cc17482e2e59d1b608c0fd91972d597538cf9f4d694101875ebf85e) |
| ENSv2: `vouchpay.eth` registered (commit-reveal, paid in MockUSDC) | [0x77d3…5383](https://sepolia.etherscan.io/tx/0x77d382e77400549fa4f5f0ceb1711555aec0bc10be8a236e45da5c2368135383) |
| ENS records: 4 agent subnames, addresses, ENSIP-26 `agent-context` / `agent-endpoint[web]`, ENSIP-25 `agent-registration[…][agentId]`, ENSIP-31 `payment-preference` | [0x5af0…cd50](https://sepolia.etherscan.io/tx/0x5af054233c87d705e1b173faba6292862bbef8673e6ef6efc7cfac110442cd50) |
| Enhanced Access Control: scorer may set **only** `vouchpay.score` / `vouchpay.decision` | [0xd79d…bf6d](https://sepolia.etherscan.io/tx/0xd79de13c212c406ecf82516e5bb17e1ea2062744be3b0876fad4c742916cbf6d), [0x3598…d7d9](https://sepolia.etherscan.io/tx/0x3598917eeb0662fb526af8bc986c8e35e6b8aec2072563908207335be8a1d7d9) |
| Scorer writes live scores to ENS (`vouchpay.score`) and CreditGuard | [0x4e2b…a079](https://sepolia.etherscan.io/tx/0x4e2b624028e775c6f6ca43cfcb2106ad8ba4ef3df5c73175c603c4dfe42da079), [0x8226…3e93](https://sepolia.etherscan.io/tx/0x8226c5ba849d8b147205243cec07dddae05da03ac3f8d9cd4ae28ae9a0ad3e93) |

All addresses: [`deployments/sepolia.json`](deployments/sepolia.json).

### How the wallet enforces the score

The Bloxchain guard checks *which contract and function* a role may call, not amounts or recipients, and
`BasicAccount` disables attached payments. So the agent role is only allowed to call `CreditGuard`:

- `pay(payee, amount)` — the agent signs a meta-tx and the broadcaster relays it; CreditGuard pays only if
  score ≥ 70 and amount ≤ the per-payment limit, otherwise it reverts (on-chain reject).
- `payApproved(payee, amount)` — the agent may only *request* it (time-locked); it executes after an approver
  signs (owner or the `VOUCHPAY_APPROVER` MetaMask wallet). CreditGuard still refuses payees below 40.
- The agent has no permission for `transfer` / `approve` on the token, so it cannot pay around the gate.


## Tachi (Bitcoin Signet EVM)

The same `CreditGuard` runs on Tachi, the EVM on Bitcoin Signet, with gas paid in sats. Signet BTC was deposited into
a Taurus vault and onboarded as a VTXO, then (`packages/tachi/src/tachi.ts`):

| Step | Tachi Signet tx |
|---|---|
| Mock USDC deployed (`0xf5ae6abf3c367abd2dd80122948d59be9a863ccf`) | [5b0d0a12…](https://signet.tachibtcscan.com/tx/5b0d0a125c32e36e93275f548cf8a467681b4f18525c03ec9fcfb540f3fdca84) |
| CreditGuard deployed (`0x7d6c4bb1ac3dc9ceb7408607b12c21cae7995066`) | [b5f07d39…](https://signet.tachibtcscan.com/tx/b5f07d3982e5e4c8c87cd5d9fff7d68637e906efe2b7dae167bbbf1d6e60c8ce) |
| Scores written (good 87, sybil 0 — same as Sepolia) | [267832c4…](https://signet.tachibtcscan.com/tx/267832c44db1c1dbca1f0f63da1dd3376b121cc750b468acceb9e0c5cbc4a052) |
| ✅ **Allow**: pay the good agent 2 USDC | [7089bbfc…](https://signet.tachibtcscan.com/tx/7089bbfcd27e0e3695b18a8433c82c4db2baeed6a0301cee29e40f6d07cad42f) |
| ⛔ **Refuse**: pay the sybil agent → reverted on-chain (`status 0`) | [e5dc8355…](https://signet.tachibtcscan.com/tx/e5dc83554c353dde7cfec4b5cc9ece13afea254d0bba4c6267e67814635a95c5) |

L1 deposit into the vault: `2609d9c65436016350c910f37d8583f2f05de46f72ec94ea5e7c442279ac1df4` (signet). On Tachi the payer is the agent's own EVM address
(Bloxchain is not deployed there); the score gate is identical.

## How AI was used

- **Claude Code (Anthropic)** was the main coding assistant. It read the Bloxchain, ENS and ERC-8004 docs and wrote
  most of the code: the scoring engine and its unit tests (`packages/scoring`), the mainnet ERC-8004 data pipeline
  (`packages/wallet/src/real`), the Next.js console (`apps/web`), the MCP server (`apps/mcp`), the `CreditGuard`
  contract and its Hardhat tests (`contracts`), the Tachi scripts (`packages/tachi`), and the deployment and
  demo-seeding scripts (`packages/wallet/src`).
- **The developer** wrote the project brief Claude Code worked from ([`CLAUDE.md`](CLAUDE.md), English translation
  in [`CLAUDE.en.md`](CLAUDE.en.md)), designed the product and the scoring rules, made the architecture decisions,
  and reviewed the results. The ten real mainnet agents on `/real` were checked by hand together, transaction by
  transaction; each finding the developer accepted became a scoring rule with a unit test.
- **Assets:** the logo was made by the developer with Nano Banana (Gemini image model); the cover image
  (`docs/brand/cover.html`) was laid out in HTML by Claude Code; screenshots are of the live site.

## Known limitations and roadmap

- The scoring service is centralized (it holds the scorer key). Next: publish inputs and make scores verifiable
  (e.g. reproducible from public data, attested or proven), then let several scorers compete.
- Testnet wallets have no real history, so the demo uses a manual `SEED_TRUSTED` list (as the spec allows) and
  Blockscout's public API as the indexer.
- Payments use ERC-20 transfers (MockUSDC); x402 is not integrated yet.

**Vision:** credit scores published on ENS that any wallet or marketplace can read, the credit layer for the
agent economy.
