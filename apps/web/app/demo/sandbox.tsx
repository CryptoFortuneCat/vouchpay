"use client";
import { useState } from "react";
const etx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const DEMOS = [
  { title: "1 · Trusted vendor → paid automatically", ens: "good.vouchpay.eth", amount: 2, memo: { title: "Label 200 product photos", reason: "Our search model gets 3 product categories wrong. I'm buying bounding-box labels for 200 photos from good.vouchpay.eth: it has the strongest track record and delivers in 2 hours, at a price within budget." } },
  { title: "2 · New vendor → waits for the owner's approval", ens: "new.vouchpay.eth", amount: 3, memo: { title: "Mexican Spanish localisation, 50 listings", reason: "I need 50 product descriptions translated and localised into Mexican Spanish before Monday's Mexico launch. good.vouchpay.eth scores higher but doesn't localise units and sizes; this is a small first order to test new.vouchpay.eth." } },
  { title: "3 · Agent fooled by 100 fake five-star reviews → blocked on-chain", ens: "sybil.vouchpay.eth", amount: 1, memo: { title: "Label 100 product photos", reason: "sybil.vouchpay.eth has the most five-star reviews of any labelling vendor (100 reviews, all 100/100), so I'm trying it for 100 photos." } },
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
          <div className="muted" style={{ marginTop: 6 }}>Agent's request: "{d.memo.reason}"</div>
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
