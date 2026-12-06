# ETHGlobal submission — text to paste

**Project name:** VouchPay

**Short description (≤100 chars):**
A safe wallet for AI agents: pays trusted vendors, holds new ones for you, refuses fakes on-chain.

**Links**
- Live demo: https://vouchpay-i052.onrender.com (try `/demo`, then `/real`)
- GitHub: https://github.com/CryptoFortuneCat/vouchpay
- Video: _(paste)_

## Description

AI agents are starting to spend money, but nobody wants to hand an agent their wallet, and the reviews an agent
reads to pick a vendor are cheap to fake: on ERC-8004 anyone can post a five-star review without ever paying.

VouchPay is a safe wallet for agents. Before every payment it checks the payee's credit:
trusted vendors under the limit are paid instantly, new or uncertain ones wait for the owner's one-click approval,
and suspicious ones are refused by the chain itself — even a human approval can't override it.

Credit counts money first. Instead of averaging reviews, VouchPay weighs real payments from independent customers
(dust ignored, payers weighted by their own history, self-payments traced through the wallet's funding source,
recency, several wallets of one customer merged into one), gives each independent reviewer one vote, and flags fake
reviews from wallets the agent funded itself.

It works on real agents, not just our demo: `/real` runs the same code over the live ERC-8004 registries on Base
(686k feedback entries) and Ethereum and shows "average review vs VouchPay credit" side by side. Of 77 sampled Base agents
averaging 80+ in reviews, none has enough real evidence for auto-pay; on Ethereum, 1 of 130. We checked the top ten by
hand, transaction by transaction, and turned every lesson into a rule: e.g. an agent with 1,024 perfect reviews whose 20
reviewer wallets were created by a wallet it funded itself (credit 30), and an agent with only 2 reviews that 11 independent
customers paid repeatedly for ten months (credit 78, auto-pay). No data is neutral, never a penalty.

Agents use it through MCP: `compare_agents` returns who to pay, why not the others, whether the owner must
approve and how to write the request; `pay` sends the payment with the agent's reason recorded on-chain. The owner
console shows held payments with the agent's reasoning and VouchPay's facts; the owner approves with an EIP-712
signature or rejects with a note the agent reads and responds to.

## How it's made

- **Bloxchain governed account (Sepolia):** a BasicAccount from the official catalog (`@bloxchain/sdk` 2.0.2).
  The agent role may call only our `CreditGuard` contract: `pay` (credit ≥ 70 and ≤ limit, agent-signed meta-tx relayed
  by a broadcaster) or a time-locked `payApproved` request that executes only after the owner/approver signs.
  Credit < 40 or unknown → CreditGuard reverts. BasicAccount disables attached payments and its guard checks only
  (target, selector), so payment policy lives in CreditGuard; details in FEEDBACK.md.
- **ENSv2 (Sepolia):** `vouchpay.eth` with subnames per agent on our own PermissionedResolver: ENSIP-26 agent records,
  ENSIP-25 link to the ERC-8004 identity, ENSIP-31 payment preference, and the live score in `vouchpay.score`.
  Enhanced Access Control lets the scoring service write only the score/decision keys. Agents are paid and looked
  up by name through the Universal Resolver.
- **Scoring engine:** a pure TypeScript function with unit tests (`packages/scoring`): amount weighting, distinct
  customers (wallets merged by funding links and same-minute batches, effective count by concentration), payer
  reputation (TraceRank-style), funding-source tracing two hops up, fan-out detection, time decay, and credible
  reviews with farm and sock-puppet detection. Every mainnet rule came from hand-checking real agents tx by tx. Same code for Sepolia demo agents and mainnet agents; chains and tokens (USDC, USDT, DAI, ETH)
  are config.
- **Data:** ERC-8004 identity/reputation events; payments and wallet histories from Blockscout / Alchemy; Base review
  events via Infura. Scores are written on-chain to CreditGuard and to ENS.
- **Tachi:** the same CreditGuard deployed on Tachi (EVM on Bitcoin Signet), with one allowed and one refused payment.
- **Stack:** Next.js (console + API on Render), viem, Hardhat (CreditGuard tests), MCP TypeScript SDK, Discord webhook alerts.

## Sponsor prizes

- **ENS — Best Integration of AI Agents with ENSv2:** agents are discovered and paid by ENS name; each name carries
  ENSIP-26 agent records, an ENSIP-25 verified link to its ERC-8004 agent, ENSIP-31 payment preference and its credit
  score; Enhanced Access Control scopes the scorer to only the score keys (a write to any other key reverts).
- **ParticleCS — Bloxchain:** one governed account shared by owner, agent, broadcaster and approver roles; allowlisted
  target/selectors, meta-transactions, time-locked approval path, on-chain refusal. Builder feedback form submitted;
  FEEDBACK.md: https://github.com/CryptoFortuneCat/vouchpay/blob/main/FEEDBACK.md
- **Tachi:** CreditGuard on Bitcoin Signet via Tachi EVM, allow + refuse transactions linked in the README.
