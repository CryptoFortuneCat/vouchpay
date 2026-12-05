# TrustPay

Credit scores for AI agents, enforced by a governed wallet. An agent that wants to pay another agent asks
TrustPay first: the payee's ENS name resolves to its ERC-8004 identity, the scoring service turns *paid*
feedback into a 0–100 score with a per-rule breakdown, and a Bloxchain governed account allows, holds,
or rejects the payment on-chain.

Built for ETHGlobal (Agentic Markets) on Sepolia.

## Progress

| Slice | Status | Proof |
|---|---|---|
| Scoring engine, 5 anti-sybil rules + unit tests | ✅ | `pnpm test` |
| Bloxchain governed account: one on-chain allow + one on-chain reject | ⏳ | |
| ENS names + agent text records + score writeback | ⏳ | |
| ERC-8004 identity + feedback | ⏳ | |
| Demo seed (`pnpm seed:demo`) | ⏳ | |
| Web console (Vercel) | ⏳ | |
| MCP server | ⏳ | |

## Scoring (packages/scoring)

Pure function `score(input) → { score, breakdown }`. All parameters live in `packages/scoring/src/config.ts`.

1. **Amount-weighted** — payments below `MIN_AMOUNT` count 0; above it `log(1 + amount / MIN_AMOUNT)`.
2. **Distinct payers** — a payer's payments are merged and scored once (log of total).
3. **Payer reputation** — wallet age, tx count, counterparties, paid good services, aged ENS/8004 identity, seed list.
4. **Funding source (one hop)** — payer funded by the payee's own source → excluded; funded by a fan-out source → down-weighted.
5. **Time decay** — `exp(-Δt / HALF_LIFE)`.

Score = 45 (registered prior) + up to 55 from evidence − up to 45 × share of flagged payers.
Policy: ≥ 70 and within limit → allow; 40–70 or over limit → pending (human approval); < 40 or unregistered → reject.

```
pnpm install && pnpm test
```
