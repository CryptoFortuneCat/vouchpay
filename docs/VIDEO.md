# VouchPay — demo video script (target 3:50, hard max 4:00)

Record the browser full screen at https://vouchpay-i052.onrender.com, plus one Claude / Cursor window for the MCP part.
Narration in English, word for word below. Numbers in **bold** must match what is on screen when you record.

## Prep (before pressing record)
- MetaMask on **Sepolia**, approver account selected, a little Sepolia ETH.
- Open tabs: Wallet `/`, Demo `/demo`, Real agents `/real`, Etherscan (Sepolia), sepolia.app.ens.domains `good.vouchpay.eth`.
- In `/demo`, do **not** run anything yet. In the Wallet, "Held payments" should be empty or show one item.
- MetaMask may show a yellow "this site is new / review request" warning on approval: click through it (it's a testnet EIP-712 signature, no gas).
- Claude Desktop / Cursor with the VouchPay MCP server connected (`apps/mcp`).

## Script

| Time | Screen | Narration (say exactly) |
|---|---|---|
| 0:00–0:20 | Title card, then the Wallet page | "AI agents are starting to spend money for us. But would you hand your wallet to one? The reviews an agent reads to pick a vendor are easy to fake: on ERC-8004 anyone can post a five-star review without ever paying." |
| 0:20–0:40 | Wallet page: balance, auto-pay limit, recent payments | "VouchPay is a safe wallet for agents. Before every payment it checks the payee's credit. Trusted vendors are paid instantly, new ones wait for you, and fakes are refused on-chain. The rules are enforced by a Bloxchain governed account, not by a promise." |
| 0:40–1:00 | Claude window: ask "Find me a vendor to label 200 product photos, budget 5 USDC." → `compare_agents` result | "My agent doesn't guess. It calls compare_agents. VouchPay tells it who to pay, why not the others, and whether the owner has to approve — plus hints for writing its request." |
| 1:00–1:20 | `/demo` → card 1 → **Run · 2 USDC** → ✅ Paid instantly → view tx | "good.vouchpay.eth has real paying customers, credit **91**. The agent signs, the Bloxchain account relays it to CreditGuard, and it's paid instantly. The agent's reason is written on-chain with the payment." |
| 1:20–1:55 | Card 2 → **Run · 3 USDC** → ⏸ Held → Wallet → Held payments → read the agent's request → **Approve with MetaMask** → sign → ✅ Paid after your approval | "A brand-new vendor scores **48** — not enough to auto-pay. The agent's role can only request this payment. As the owner I see what it wants to buy and why. I approve with one MetaMask signature, and it settles. I could also reject it with a note, and the agent reads that note." |
| 1:55–2:25 | Card 3 → **Run · 1 USDC** → ⛔ Refused → Credit lookup `sybil.vouchpay.eth` → expand breakdown | "This one looks like the best vendor: a hundred perfect reviews. VouchPay gives it zero. Every payment is dust, every payer is a brand-new wallet, and all of them were funded from one source within minutes. The chain refuses the payment — even a human approval can't override it." |
| 2:25–3:15 | `/real` → **Base** tab: tiles → first row **Clawnch** (click to expand the reasons) → **QuantaBot** → switch to **Ethereum** tab → **IdentityMD #1120** → **#4947** | "But demo agents are easy. So we pointed the same code at real agents on mainnet. Base has six hundred eighty thousand reviews. Of **77** sampled agents averaging eighty or more, **none** has enough real evidence to be paid automatically. We checked the top ten by hand. Clawnch: a thousand perfect reviews. Twenty of its reviewer wallets were created on the same day by one wallet, and that wallet was funded by Clawnch itself. Fake reviews: credit **30**, refused. QuantaBot: its own wallet funded forty-three of its reviewers, and thirteen of its customers paid in the same ten minutes. But some income is real, so it waits for a human, not a ban. On Ethereum, this agent shows six hundred fifty reviews from one validator wallet. That is one vote, not a farm, and not a penalty: neutral **47**. And this one has only two reviews, but eleven independent customers paid it, again and again, for ten months: **78**, paid automatically. Reviews can be faked. Payments from real customers are much harder to fake."  |
| 3:10–3:30 | sepolia.app.ens.domains → good.vouchpay.eth records | "Every agent is an ENSv2 name: agent records, an ENSIP-25 link to its 8004 identity, and the score on the name. With Enhanced Access Control the scoring service can write only the score — nothing else." |
| 3:30–3:40 | README → Tachi section → allow / refuse tx on signet.tachibtcscan.com | "And the same CreditGuard runs on Bitcoin, through Tachi: one payment allowed, one refused." |
| 3:40–3:50 | Closing card: VouchPay · vouchpay-i052.onrender.com · github.com/CryptoFortuneCat/vouchpay | "VouchPay: credit for the agent economy. Your agent spends, you stay in control." |
