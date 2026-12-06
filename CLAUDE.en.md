# CLAUDE.md (English translation) — Agent credit score + governed payment wallet (project name: VouchPay)

> English translation of [`CLAUDE.md`](CLAUDE.md), the project brief the developer wrote (in Chinese) for Claude Code.
> Claude Code read it before every work session; it sets scope and priorities.
> Solo developer, extremely tight schedule: **the top priority is a working demo that can be submitted before Sunday 08:00.**

---

## 0. Implementation status (updated 2026-12-05; this section takes precedence)

- Project name is **VouchPay**; ENS name `vouchpay.eth`, subnames `buyer` / `good` / `new` / `sybil.vouchpay.eth`.
- **The Bloxchain approach is settled (different from the "possible approaches" in section 3):** the official `BasicAccount`
  disables attached payments, and its guard only checks (target contract, function selector), not amount or recipient,
  so a whitelist-only approach does not work. Instead:
  - A small custom contract, **CreditGuard** (Hardhat tests; installing Foundry was blocked by the server's security
    rules, so Hardhat is used), stores the scores written by the scoring service;
  - In the Bloxchain account, the `TRUSTPAY_AGENT` role may **only** call CreditGuard: `pay` (score ≥ 70 and within
    the limit; agent-signed meta-tx relayed by the broadcaster; executes immediately) and `payApproved` (score 40–69;
    the agent can only open a time-locked request, which executes after the owner or `TRUSTPAY_APPROVER` (the
    developer's MetaMask) signs an approval);
  - Score < 40 / unregistered: CreditGuard reverts, i.e. refused on-chain, even with human approval.
- Pitfalls already hit: the timelock must be > 1 day (we use 2 days); creating the account costs ~77M gas; config
  batches with estimated gas fail silently on the inner call (need gasLimit = 0 + high gas). See FEEDBACK.md.
- ENS: our own ENSv2 PermissionedResolver; ENSIP-25/26/31 records; EAC authorizes the scoring service to write only
  `vouchpay.score` / `vouchpay.decision`.
- Scoring data: ERC-8004 feedback + Blockscout public API (payments, wallet history, first funding source).
- License: the developer decided to **add BUSL after the hackathon**; no LICENSE in the repo for now.
- Progress: modules A/B/C/D (local)/E/G are done and verified on Sepolia; to do: GitHub + Vercel deployment, video,
  FEEDBACK form, module H (Tachi; the developer needs to claim Signet coins from the web faucet).
- Addresses and transactions: see `deployments/sepolia.json` and the README.

---

## 1. Hackathon context

- Event: ETHGlobal **Agentic Markets** (online async hackathon, 2026-12-03 to 12-10)
- **Submission deadline: Sunday 2026-12-06, 09:00 Pacific.** Internal target: **submit before 08:00**, one hour buffer.
- Track: **Building from Scratch**
- Target prizes (at most 3 sponsors; this project uses all 3; sponsor prizes are selected at submission):
  1. **ENS — Best Integration of AI Agents with ENSv2** ($5,000, places 1–4) — main line
  2. **ParticleCS — Best Governed Agentic App with Bloxchain Protocol** ($1,750, places 1–3) — main line
  3. **Tachi — Best Agentic App on Bitcoin with Tachi** ($1,750, places 1–3) — **only after the main line (ENS +
     Bloxchain) fully works**; if not finished, simply don't select it at submission; it doesn't affect the other two
  4. Also aim for the **finalists (top 10)**, which requires no sponsor technology
- Explicitly out of scope: Hedera (Bloxchain doesn't support Hedera; it would mean building everything twice), Uniswap.

---

## 2. Product positioning (one sentence)

**Let people trust an agent with money: before paying, the agent automatically checks the payee's credit; trusted
small payments go through automatically, suspicious ones are held or refused on-chain.**

- To users this is **one product**: a safe agent wallet. The scoring service is its internal engine and is not
  marketed separately.
- Analogy: "Alipay risk control + Sesame Credit for agents."
- Future vision (mention once, at the end of the README and the video): credit scores are public on ENS, readable by
  any wallet or platform, and gradually become credit infrastructure for the agent economy.

### Core differentiation

Existing ERC-8004 reputation registries **don't verify that feedback corresponds to a real transaction**, so faking
reputation is cheap. This project's score **only counts feedback backed by real money**, and detects farming with
5 rules (section 4).
**The highlight of the demo**: a "farming agent" with lots of raw five-star reviews gets a very low credit score; its
payment is refused on-chain, with a per-rule breakdown of the deductions.

---

## 3. System architecture (four modules)

```
             ┌─────────────────────┐
  Agent ───► │ MCP server / SDK     │  tools: check_credit(ensName), pay(ensName, amount)
             └─────────┬───────────┘
                       │ reads credit score
             ┌─────────▼───────────┐        ┌──────────────────────┐
             │ Scoring service      │ ─────► │ ENS text records      │ writes score / 8004 id / service URL
             │ indexes 8004 feedback│        │ (Sepolia)             │
             │ + on-chain payments  │        └──────────────────────┘
             └─────────┬───────────┘
                       │
             ┌─────────▼───────────┐
             │ Bloxchain governed   │  enforced on-chain: allow / hold for review / refuse
             │ account              │
             └─────────┬───────────┘
                       │
             ┌─────────▼───────────┐
  Human ───► │ Web console (Vercel) │  set budget rules, approve held payments, view credit cards and breakdowns
             └─────────────────────┘
```

| Module | Responsibility | Priority |
|---|---|---|
| A. Bloxchain governed account | Deploy at least one governed Account on Sepolia; the agent role can only pay within the rules; must demo **one on-chain allow + one on-chain refusal**; large or low-score payments go through a "settle after review" hold flow | P0 |
| B. ENS identity | Register a name on Sepolia, one subname per agent (e.g. `buyer.<name>.eth`); text records hold the credit score, 8004 agentId and service URL (see ENSIP-25/26); names must resolve | P0 |
| C. Scoring service | Read 8004 feedback + on-chain payments, score with the 5 rules in section 4, output score and breakdown, write back to ENS text records | P0 |
| D. Web console | Look up an ENS name to see its credit card and breakdown; demo three payments (allow / hold / refuse); approve held payments; deploy to Vercel as the live demo | P0 |
| E. MCP server | Minimal version with two tools: `check_credit`, `pay`; in the demo Claude calls it to pay | P1 (can fall back to a CLI script if short on time) |
| F. x402 | Initiate payments with x402 | P2 (add on Saturday if there's time; simulate with ERC-20 transfers before that) |
| G. Write 8004 feedback after payment (with payment tx hash) | Closes the "pay → review → score" loop | P1 |
| H. Tachi CreditGuard | A small Solidity contract on Tachi's Bitcoin Signet: stores scores written by the scoring service; pays if the score is high enough, refuses on-chain otherwise; reuses the scoring service, just one more chain | P1 (after the main line works; est. 4–5 hours) |

### Key design principles

- **Keep on-chain logic as simple as possible**: heavy computation lives in the scoring service (off-chain); on-chain
  only "read score / read list → allow, hold or refuse by rule".
- **To confirm (first thing to do)**: read the Bloxchain docs and SDK to see how rules are expressed (roles,
  whitelists, limits, settle-after-review). Possible approaches (pick the simplest per the docs):
  1. The scoring service maintains "trusted high-score addresses" as allowed targets / whitelist in the Bloxchain
     account; the agent role can only send small amounts to listed addresses; other transactions are refused on-chain;
  2. Large or unlisted transactions go through a hold flow requiring human approval;
  3. If reading scores requires extending the Account contract, **don't extend it yet** (the organizers say extension
     is optional and doesn't affect prizes); prefer built-in capabilities.
- A centralized scoring service is a known limitation; say so in the README, with a roadmap item "make scoring
  verifiable and decentralized".

---

## 4. Scoring rules (implement all 5)

Input: the target agent's payee address `payee`.
Data: feedback for the agent in the ERC-8004 Reputation Registry (each entry has a reviewer address `client`), and
`client → payee` payments on Sepolia.

1. **Amount-weighted; tiny payments count for almost nothing**
   - Payments below `MIN_AMOUNT` have weight 0.
   - Above the threshold, score `log(1 + amount / MIN_AMOUNT)`.
   - Goal: 100 dust payments total close to 0.
2. **Count distinct payers, not payments**
   - Merge multiple payments from the same payer with diminishing returns (e.g. the n-th payment × `1/n`, or the
     log of the total).
3. **Payer reputation weighting (simplified TraceRank)**
   - Maintain a manual seed list `SEED_TRUSTED`.
   - Payer reputation `payerRep` combines: wallet age, number of past transactions, number of distinct counterparties,
     whether it has paid high-score services, whether it has a long-registered ENS name or 8004 identity, whether it
     is on the seed list or has been paid by a seed.
   - New wallets with only one or two transactions get `payerRep ≈ 0`.
4. **Funding-source tracing (simplified: one hop up)**
   - Take the payer wallet's **first incoming transfer** (its seed money). Note: a pure buyer wallet never "receives
     payments" but always gets "funded"; we look at the funding source.
   - If the payer's funding source == the payee's (or its owner's) funding source → self-dealing; exclude the payment.
   - If a funding source shows "fan-out" (sends small amounts to many new wallets in a short time) → down-weight all
     those payers.
5. **Time decay**
   - Each contribution × `exp(-Δt / HALF_LIFE)`; more recent counts more.

**Output**: `score` (0–100) + `breakdown` (how much each rule added or removed, and the excluded payers with reasons).
The `breakdown` must be visualized on the web page; this is what judges will look at.

All parameters (`MIN_AMOUNT`, `HALF_LIFE`, signal weights, score thresholds) live in one config file.

### Wallet rules (example thresholds, adjustable)

| Condition | Result |
|---|---|
| score ≥ 70 and amount ≤ per-payment limit | Allowed automatically on-chain |
| 40 ≤ score < 70, or amount over the per-payment limit | Held for human approval |
| score < 40, or unregistered / unresolvable | Refused on-chain |

---

## 5. Demo scenarios (data must be built on Sepolia)

Testnets have little real history, so scripts must create these scenarios:

1. **"Good service agent"**: several "real customer" wallets with history and diverse funding sources have paid it
   normal amounts → high score → payment allowed automatically.
2. **"New service agent"**: just registered, almost no record → medium score → payment held, settled after approval
   in the console.
3. **"Farming agent"**: one address sends small amounts to 100 new wallets, which pay it tiny amounts and leave
   five-star reviews → lots of raw positive reviews but a low credit score → payment refused on-chain; the breakdown
   shows how rules 1/2/3/4 detected the farming.

Script requirements: one command (e.g. `pnpm seed:demo`), re-runnable, private keys read from `.env`.

---

## 6. Hard requirements for the prizes (tick each before submitting)

### ENS
- [ ] ENS must clearly improve the agent's identity or discoverability, not be decoration
- [ ] Agent names registered on **Sepolia** (or mainnet, which scores extra) and resolving correctly
- [ ] The demo must really work, **no hard-coded data**
- [ ] Submit with a **publicly accessible live demo link** (video only is not accepted)
- [ ] Use ENSv2 features where possible: subnames for agent groups, Enhanced Access Control (delegate editing of
      specific records to the agent / scoring service), agent text records (ENSIP-26), linking the 8004 registration
      (ENSIP-25), payment preference (ENSIP-31)

### ParticleCS / Bloxchain
- [ ] Use the latest public `@bloxchain/contracts` and `@bloxchain/sdk`, and the **current official deployment addresses**
- [ ] Deploy on an officially supported network (Sepolia), at least one governed Account
- [ ] Public GitHub repo; README covers installation, architecture, block explorer / transaction links
- [ ] **2–4 minute** demo video showing **one on-chain allow + one on-chain refusal**
- [ ] **`FEEDBACK.md`** at the repo root (feedback on using Bloxchain)
- [ ] Fill in the Bloxchain Builder Feedback Form (https://forms.gle/DKkTisEkeEeh7nay7) with the repo link and the FEEDBACK.md link
- [ ] State in the submission that the form was filled in

### Tachi (only after the main line)
- [ ] Deploy a smart contract on **Bitcoin Signet** with Tachi (Remix IDE on Tachi or the EVM SDK)
- [ ] Demo a working end-to-end flow: agent initiates payment → contract **allows once and refuses once** by credit score
- [ ] Test coins from the Tachi Signet Faucet; transaction links via the Tachi Signet Explorer
- [ ] A separate README section on Tachi with contract address and transaction links

### ETHGlobal general
- [ ] Create the project in the ETHGlobal dashboard and select the sponsor prizes above
- [ ] Project description, screenshots, repo link, live demo link and video link all present

---

## 7. Chains and contracts

- Network: **Ethereum Sepolia (chainId 11155111)**; all modules on this chain
- ERC-8004 (shared testnet addresses; verify once on the explorer before use):
  - Identity Registry: `0x8004A818BFB912233c491871b3d84c89A494BD9e`
  - Reputation Registry: `0x8004B663056A597Dffe9eCcC1965A193B7388713`
- Bloxchain: read Sepolia addresses from the official file (not the archived old catalog):
  https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json
- ENSv2: Sepolia contract addresses per the official ENS Deployments page (see docs links). If an ENSv2 feature isn't
  available on Sepolia, record it first, then decide on an alternative; don't get stuck.
- Payment token: prefer test USDC on Sepolia; otherwise deploy a mock ERC-20.
- Test ETH: ETHGlobal faucet, 0.1 ETH per day.
- Tachi (second chain, module H only): EVM environment on Bitcoin Signet
  - Docs: https://docs.tachibtc.com/evm
  - Remix IDE on Tachi: https://remix.tachibtc.com/
  - Tachi MCP: https://mcp-signet.tachibtc.com/
  - Signet faucet: https://faucet.tachibtc.com/signet
  - Signet explorer: https://signet.tachibtcscan.com/
  - npm packages: https://www.npmjs.com/org/tachibtc
  - Chain ID and RPC URL per the docs; don't fill them in from memory

---

## 8. Documentation links (when unsure, read the docs; don't write interfaces from memory)

- Bloxchain developer docs: https://docs.bloxchain.app/developers
- Bloxchain GitHub: https://github.com/PracticalParticle/Bloxchain-Protocol
- `@bloxchain/sdk`: https://www.npmjs.com/package/@bloxchain/sdk
- `@bloxchain/contracts`: https://www.npmjs.com/package/@bloxchain/contracts
- ENSv2 overview: https://docs.ens.domains/ensv2/overview
- ENSIP-25 (AI agent registry and ENS name verification): https://docs.ens.domains/ensip/25
- ENSIP-26 (agent text records): https://docs.ens.domains/ensip/26
- ENSIP-28 (ENS-name-owned accounts): https://docs.ens.domains/ensip/28
- ENSIP-31 (payment preference): https://docs.ens.domains/ensip/31
- ENS Agent CLI: https://github.com/ensdomains/ens-cli
- ENS Building with AI: https://docs.ens.domains/building-with-ai/
- ERC-8004 spec: https://eips.ethereum.org/EIPS/eip-8004
- ERC-8004 contracts: https://github.com/erc-8004/erc-8004-contracts
- TraceRank paper (payments as endorsements for reputation ranking): https://arxiv.org/abs/2510.27554
- MCP TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk

---

## 9. Suggested tech stack

- Language: full-stack TypeScript, pnpm monorepo
  - `packages/scoring`: scoring engine (pure functions + unit tests)
  - `packages/indexer`: read 8004 events and payments (viem)
  - `packages/wallet`: Bloxchain account wrapper (@bloxchain/sdk)
  - `apps/web`: Next.js web console (deployed to Vercel)
  - `apps/mcp`: MCP server
  - `scripts/`: deployment scripts, demo data generation scripts
- Chain interaction: viem
- If a custom contract is needed: Foundry (tests required) → actually Hardhat (Foundry install was blocked), tests in `contracts/test`

---

## 10. Working rules for Claude Code

1. **Plan before coding**: before each module, read the relevant docs, propose a plan, and implement only after the
   developer confirms.
2. **Vertical slices**: each time, get one complete path working (e.g. "agent initiates payment → refused on-chain"),
   then git commit; don't half-build all layers at once.
3. **When unsure, check the docs or ask**: never invent contract addresses, function names or SDK interfaces.
4. **Private key safety**: only use newly created test wallets; private keys only in `.env`, and `.env` must be in
   `.gitignore`; never print private keys to logs or put them in code; never use a mainnet main wallet.
5. **Write the scoring engine as pure functions with unit tests**, especially testing that "farming scores low".
6. **After each slice, update the README progress and transaction links** (judges want explorer links).
7. **Timebox**: if stuck on any problem for more than 45 minutes, stop, report the blocker and propose a fallback.
8. License: ~~put a Business Source License 1.1 `LICENSE` at the repo root~~ → the developer decided to add it after
   the hackathon; none for now.

---

## 11. Schedule (Pacific time)

| Time | Goal | Done when |
|---|---|---|
| Friday morning | Read Bloxchain / ENS / 8004 docs, confirm architecture, init repo | Architecture confirmed; monorepo runs |
| Friday afternoon | Module A: Bloxchain account deployed on Sepolia | Tx hashes for one on-chain allow and one on-chain refusal |
| Friday evening | Module B: ENS name + 3 agent subnames + text records | Names resolve, text records readable |
| Saturday morning | Module C: scoring engine (rules 1–3) + 8004 registration + demo data script | Three scenarios score as expected |
| Saturday afternoon | Rules 4–5; write scores back to ENS; connect scores to wallet rules | Farming agent's payment refused |
| Saturday evening | Module D: web console, deploy to Vercel | Live demo reachable |
| Saturday late night (only if the main line fully works) | Module H: Tachi CreditGuard on Bitcoin Signet; if time remains, MCP (E) and feedback write-back (G) | One allow and one refuse tx link on Tachi |
| Sunday 00:00–06:00 | Fix bugs, record 2–4 min video, write README, FEEDBACK.md, fill in forms | Section 6 checklist fully ticked |
| **Before Sunday 08:00** | **Submit on ETHGlobal** | Screenshot of successful submission |

Cut order if short on time: x402 → feedback write-back → Tachi (don't select that prize) → MCP (CLI script instead)
→ rule 5 → simplify rule 4 to only flagging fan-out.
**Never cut**: Bloxchain allow/refuse demo, resolvable ENS names, live demo, video, FEEDBACK.md.

---

## 12. Video script outline (2–4 minutes)

1. Problem (20 s): agents need to spend money, but you don't dare hand them your wallet; existing agent reviews can be faked.
2. Product (20 s): a safe agent wallet that checks credit automatically before paying.
3. Demo (2 min): three payments — good agent allowed automatically, new agent held then approved, farming agent
   refused on-chain, with the breakdown expanded.
4. Tech (30 s): ENS subnames and text records, 8004, Bloxchain on-chain rules, 5 anti-farming rules.
5. Vision (10 s): credit scores public on ENS, usable by any wallet in the future.
