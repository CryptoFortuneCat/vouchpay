"use client";
import { useState } from "react";
const etx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const DEMOS = [
  { title: "1 · Trusted vendor → paid automatically", ens: "good.vouchpay.eth", amount: 2, memo: { task: "Train the shop's search model on 3 missing product categories", service: "Label 200 product photos (bounding boxes)", purpose: "Search returns wrong results for those categories today", whyThisOne: "Highest credit, can do the whole job and delivers in 2 h; price within budget", alternatives: [{ ens: "new.vouchpay.eth", credit: 52, canDo: "full", note: "cheaper but almost no track record" }, { ens: "sybil.vouchpay.eth", credit: 0, canDo: "full", note: "excluded: its reviews are fake" }] } },
  { title: "2 · New vendor → waits for the owner's approval", ens: "new.vouchpay.eth", amount: 3, memo: { task: "Launch the shop in Mexico next week", service: "Translate and localise 50 product descriptions into Mexican Spanish", purpose: "Listings must be live before the launch campaign on Monday", whyThisOne: "The only candidate that can do the whole job (translation + localisation); small first order to build trust", alternatives: [{ ens: "good.vouchpay.eth", credit: 88, canDo: "partial", note: "translates text but does no localisation (units, sizes, tone)" }], agentNote: "First order with this vendor" } },
  { title: "3 · Agent fooled by 100 fake five-star reviews → blocked on-chain", ens: "sybil.vouchpay.eth", amount: 1, memo: { task: "Label 100 product photos", service: "Image labelling", purpose: "Testing the most-reviewed vendor", whyThisOne: "Most five-star reviews on ERC-8004", alternatives: [] } },
];
export default function Sandbox() {
  const [out, setOut] = useState<Record<number, any>>({});
  async function run(i: number) {
    const d = DEMOS[i];
    setOut((o) => ({ ...o, [i]: { text: "Your agent is paying… (≈15 s)" } }));
    const r = await fetch("/api/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ens: d.ens, amount: d.amount, memo: d.memo }) }).then((r) => r.json()).catch((e) => ({ error: e.message }));
    setOut((o) => ({ ...o, [i]: r }));
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {DEMOS.map((d, i) => (
        <div key={i} className="card">
          <div className="row between"><b>{d.title}</b><button onClick={() => run(i)}>Run · {d.amount} USDC</button></div>
          <div className="muted" style={{ marginTop: 6 }}>Agent's memo — task: {d.memo.task}; buying: {d.memo.service}; why {d.ens}: {d.memo.whyThisOne}</div>
          {out[i] && (
            <div className="log">
              {out[i].text ?? (out[i].error ? <span style={{ color: "var(--bad)" }}>{out[i].error}</span> : <>
                {out[i].path === "hold" ? <>⏸ Held. <a href="/">Go to your wallet to approve it →</a></> : out[i].status === "COMPLETED" ? "✅ Paid instantly" : "⛔ Refused on-chain by CreditGuard"}
                {" · "}<a href={etx(out[i].hash)} target="_blank">view tx</a>{out[i].memoTx && <> · <a href={etx(out[i].memoTx)} target="_blank">agent's memo on-chain</a></>}
              </>)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
