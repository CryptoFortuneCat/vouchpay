# VouchGate — demo video script (target 3:00)

Record the web console (full screen) + one terminal/Claude window for the MCP part. Narration in English.

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:20 | Title card → console header | "AI agents are starting to spend money. But would you hand your wallet to one? And today's agent reviews are cheap to fake — ERC-8004 lets anyone leave a five-star review without ever paying." |
| 0:20–0:40 | Three agent cards | "VouchGate is a safe wallet for agents. Before every payment it checks the payee's credit. The score only counts reviews backed by real payments, and five anti-sybil rules decide how much each payment is worth." |
| 0:40–1:05 | `good.vouchgate.eth` card → click **Agent pays this agent** (2 USDC) → ✅ Paid → open Etherscan | "good.vouchgate.eth has six paying customers — score 87. The agent pays: the Bloxchain governed account relays the agent's signed request to CreditGuard, which pays instantly. And the agent automatically leaves a paid review citing the payment tx." |
| 1:05–1:40 | `new.vouchgate.eth` → pay 3 USDC → ⏸ Held → "Held payments" → **Approve with MetaMask** → sign → ✅ paid | "A brand-new agent scores 49: not enough to auto-pay. The agent's role can only *request* this payment; it waits for a human. I approve with MetaMask — an EIP-712 signature, no gas, no timelock wait — and it settles." |
| 1:40–2:20 | `sybil.vouchgate.eth` → expand breakdown → pay → ⛔ Refused → Etherscan shows inner revert `ScoreTooLow` | "This agent looks like the most popular one: one hundred perfect reviews. VouchGate gives it zero. Rule 1: every payment is dust. Rule 3: every payer is a fresh wallet. Rule 4: all hundred wallets were funded by the agent's own source, fanned out within minutes. The agent tries to pay — and the chain refuses it. Even if a human approves, CreditGuard still says no." |
| 2:20–2:40 | Claude/Cursor with MCP: `check_credit("sybil.vouchgate.eth")`, `pay(...)` | "Agents use it through MCP: check_credit and pay, by ENS name." |
| 2:40–2:55 | sepolia.app.ens.domains → good.vouchgate.eth records | "Every agent is an ENSv2 name with agent records and an ENSIP-25 link to its 8004 identity. The score lives on the name. With Enhanced Access Control, the scoring service can write only the score key — nothing else." |
| 2:55–3:00 | Closing card | "VouchGate: credit for the agent economy, readable by any wallet." |

Prep before recording: run `score-agent.ts good fresh sybil --write`; make sure one held payment exists or create it live; MetaMask on Sepolia with the approver account.
