# VouchGate

Credit scores for AI agents, enforced by a governed wallet. An agent that wants to pay another agent asks
VouchGate first: the payee's ENS name resolves to its ERC-8004 identity, the scoring service turns *paid*
feedback into a 0–100 score with a per-rule breakdown, and a Bloxchain governed account allows, holds,
or rejects the payment on-chain.

Built for ETHGlobal (Agentic Markets) on Sepolia.

## Progress

| Slice | Status | Proof |
|---|---|---|
| Scoring engine, 5 anti-sybil rules + unit tests | ✅ | `pnpm test` |
| Bloxchain governed account: on-chain allow / hold+approve / reject | ✅ | see below |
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

## On-chain proof (Sepolia)

| What | Tx |
|---|---|
| Bloxchain BasicAccount minted from the official factory (`0x0ab5…765c`) | [0x2c02…febc](https://sepolia.etherscan.io/tx/0x2c024efe0ed92e38928e589207a3b4a2d2ff72100d8a47bc5fd21d14e6e3febc) |
| CreditGuard deployed (`0x30b1…a202`) | [0x58b3…9183](https://sepolia.etherscan.io/tx/0x58b36de6ddf0458b0b156477c71a7874bf014971c47ecc9b9e60c38a503b9183) |
| Guard config: register `pay` / `payApproved` / `approve`, whitelist CreditGuard + MockUSDC | [0x6e93…758a](https://sepolia.etherscan.io/tx/0x6e939e4e9c877748aa73749d2a40d49e3717d77508e49c81acaa601566c5758a) |
| RBAC: `TRUSTPAY_AGENT` role (may only sign `pay`, only request `payApproved`) | [0xbd59…5eeb](https://sepolia.etherscan.io/tx/0xbd59cb5ec415444a160f6ec0b5cc2878ea2e72a45ab6ec7f62eb2ca1f7fa5eeb) |
| ✅ **Allow**: agent pays high-score payee 2 USDC instantly | [0x2457…c627](https://sepolia.etherscan.io/tx/0x24579e25f9a920ab82aae3dc5eb636d87c40d72d472af1969bbc16bd3471c627) |
| ⛔ **Reject**: agent tries to pay the sybil → inner call reverts `ScoreTooLow(payee, 0, 70)` | [0x5b6f…cf2ce](https://sepolia.etherscan.io/tx/0x5b6f073fb0cf598d8f0fb543145df27118557c942e477f561505640814cf2cee) |
| ⏸ **Hold**: agent requests 20 USDC to the new agent (time-locked) | [0x4bdd…290b](https://sepolia.etherscan.io/tx/0x4bdda52b2b2987bce4d8b61ff1a3118efba1567282a2fa4dd921962ff8e8290b) |
| 👤 **Approve**: owner signs approval (meta-tx, no timelock wait) → paid | [0x7970…5b02](https://sepolia.etherscan.io/tx/0x7970aa77e53cbda50dc397e8ef0740c6c768a6900f1dbfba7eff31cd65d35b02) |

All addresses: [`deployments/sepolia.json`](deployments/sepolia.json).

### How the wallet enforces the score

The Bloxchain guard checks *which contract and function* a role may call, not amounts or recipients, and
`BasicAccount` disables attached payments. So the agent role is only allowed to call `CreditGuard`:

- `pay(payee, amount)` — agent signs a meta-tx, the broadcaster relays it; CreditGuard pays only if
  score ≥ 70 and amount ≤ per-payment limit, otherwise reverts (on-chain reject).
- `payApproved(payee, amount)` — the agent may only *request* it (time-locked); it executes after the owner's
  signed approval. CreditGuard still refuses payees below 40 even if a human approves.
- The agent has no permission for `transfer`/`approve` on the token, so it cannot pay around the gate.
