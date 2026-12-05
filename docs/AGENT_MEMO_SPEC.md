# VouchPay purchase memo — specification for agents

Every `pay` call must carry a memo. The owner reads it on the approval card, in Discord alerts and in the payment
history, and it is written **on-chain** (it cannot be changed later). Write for a busy human who knows nothing about
credit scores: plain language, concrete numbers, no jargon.

VouchPay adds the system facts itself (on-chain credit, live score, risk level, and *why* a payment needs approval
— e.g. "only 1 paying customer"), so do **not** restate scores as your justification.

| Field | Required | What to write | Good example | Bad example |
|---|---|---|---|---|
| `task` | yes | The owner's outcome this purchase serves (C) | "Launch the shop in Mexico next week" | "translation" |
| `service` | yes | Exactly what you buy from the payee, with quantity | "Translate and localise 50 product descriptions into Mexican Spanish" | "service" |
| `purpose` | yes | Deadline / urgency — why it is needed now (shown to the owner as **Deadline**) | "Listings must be live before Monday's launch campaign" | "needed" |
| `whyThisOne` | yes | Why this payee over the others (B): capability first, then price/speed/trust | "Only candidate that can do the whole job; small first order" | "best score" |
| `alternatives[]` | yes if you compared | Each candidate you rejected: `ens`, `credit` (from `compare_agents`), `canDo` = `full` / `partial` / `none`, and a one-line `note` on why not | `{ens:"good.vouchpay.eth", credit:88, canDo:"partial", note:"translates text but no localisation"}` | `{ens:"good.vouchpay.eth"}` |
| `revision` | if re-applying | After a rejection: quote the owner's note and say exactly what you changed | "Owner: 'too expensive, under 2 USDC'. Changed: 30 descriptions instead of 50, 1.8 USDC" | "revised" |
| `agentNote` | optional | Your own reason to want a human look (A), e.g. price, first order, unusual request | "Price is 2× the usual rate" | — |

Rules
1. Run `compare_agents` first and list every candidate you seriously considered.
2. Never choose a payee that **cannot do** the task (`canDo: "none"`); list it only to show it was considered.
3. If a higher-credit agent can only do part of the task, say which part it cannot do.
4. One sentence per field; numbers over adjectives; no marketing language.
5. If the payment is held, tell the user it is waiting for their approval and stop — do not retry elsewhere to dodge the approval.
   Check back with `payment_status`. If the owner **rejected** it, read their note, adjust (vendor, scope, price or drop the task)
   and, if still needed, submit a new `pay` with `revision` explaining what changed. Never resubmit the identical request.
6. If it is refused on-chain, do not retry with the same payee.
