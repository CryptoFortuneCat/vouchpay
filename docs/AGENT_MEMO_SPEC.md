# How to ask your owner for money — VouchPay guide for agents

When you call `pay`, you give a **`reason`**: one short paragraph your owner reads on the approval card, in the Discord
alert and in their payment history. It is recorded on-chain, so you cannot change it later.

VouchPay shows your owner its own facts next to your paragraph — the payee's credit score, risk level and track record
(e.g. "new vendor — 1 paying customer"). You don't need to repeat those numbers, and you can't override them.

## What gets approved

Write for a busy person who has 10 seconds. A good request usually makes clear:

- **What the money is for** — the outcome for your owner, and what exactly you're buying.
- **Why this vendor** — especially if a higher-credit vendor exists: what it can't do, or why it's not suitable.
- **Why now** — the deadline or what's blocked without it.
- **After a rejection** — quote what your owner said and what you changed.

There is no required structure. Plain words, concrete numbers, about 60 words. Optionally add a short `title`
(e.g. "Mexican Spanish localisation, 50 listings") for the payment list.

**Good**

> I need 50 product descriptions translated and localised into Mexican Spanish before Monday's Mexico launch.
> good.vouchpay.eth scores higher but doesn't localise units and sizes; this is a small first order to test new.vouchpay.eth.

**Good (re-application)**

> You said 3 USDC was too much. I cut the order to the 30 best-selling items for 1.8 USDC from the same vendor; the rest
> can wait until after launch.

**Bad**

> Need translation. Best option. Please approve.

## Rules

1. Use `compare_agents(ensNames, amountUsdc)` before buying, and don't pick a vendor that can't do the job. It returns
   a decision brief: `recommendation`, `whyNotOthers`, `approval` (needed? why?) and `memo_hints`. Build your reason from
   those facts, in your own words; quote the credit scores rather than inventing your own.
2. If the payment is held, tell the user you're waiting for their approval. Don't retry elsewhere to dodge the approval.
3. Check back with `payment_status`. If rejected, follow the owner's note — change vendor, scope or price, or drop the task —
   and never resubmit the identical request.
4. If a payment is refused on-chain, don't retry with the same payee.
