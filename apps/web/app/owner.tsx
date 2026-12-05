"use client";
import { Fragment, useEffect, useState } from "react";
import { encodeFunctionData, parseAbi } from "viem";
import { approveWithMetaMask } from "@/lib/approve";

const etx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const eaddr = (a: string) => `https://sepolia.etherscan.io/address/${a}`;
const short = (a: string) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
const ago = (t: number) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const color = (s?: number) => (s == null ? "var(--muted)" : s >= 70 ? "var(--good)" : s >= 40 ? "var(--warn)" : "var(--bad)");
const autoWhy = (r: any) => r.status === "paid" ? (r.path === "instant" ? "Auto-paid: score ≥ 70 and within the limit" : "Paid after your approval") : r.status === "refused" ? `Blocked by CreditGuard: score ${r.score} is below the minimum` : r.status;
const usdcAbi = parseAbi(["function transfer(address,uint256) returns (bool)", "function mint(address,uint256)"]);

const DEMOS = [
  { label: "Buy image labelling from good.vouchpay.eth", ens: "good.vouchpay.eth", amount: 2, memo: { task: "Train the shop's search model on 3 missing product categories", service: "Label 200 product photos (bounding boxes)", purpose: "Search returns wrong results for those categories today", whyThisOne: "Highest credit, can do the whole job and delivers in 2 h; price within budget", alternatives: [{ ens: "new.vouchpay.eth", credit: 50, canDo: "full", note: "cheaper but almost no track record" }, { ens: "sybil.vouchpay.eth", credit: 0, canDo: "full", note: "excluded: its reviews are fake" }] } },
  { label: "Order Spanish translation from new.vouchpay.eth (needs approval)", ens: "new.vouchpay.eth", amount: 3, memo: { task: "Launch the shop in Mexico next week", service: "Translate and localise 50 product descriptions into Mexican Spanish", purpose: "Listings must be live before the launch campaign on Monday", whyThisOne: "The only candidate that can do the whole job (translation + localisation); small first order to build trust", alternatives: [{ ens: "good.vouchpay.eth", credit: 88, canDo: "partial", note: "translates text but does no localisation (units, sizes, tone)" }], agentNote: "First order with this vendor" } },
  { label: "Let the agent fall for sybil.vouchpay.eth (100 five-star reviews)", ens: "sybil.vouchpay.eth", amount: 1, memo: { task: "Label 100 product photos", service: "Image labelling", purpose: "Testing the most-reviewed vendor", whyThisOne: "Most five-star reviews on ERC-8004", alternatives: [] } },
];

const RISK: Record<string, { label: string; color: string }> = { low: { label: "Low", color: "var(--good)" }, medium: { label: "Medium", color: "var(--warn)" }, high: { label: "High", color: "var(--bad)" }, unknown: { label: "Unknown", color: "var(--muted)" } };
const riskOf = (s?: number) => (s == null ? "unknown" : s >= 70 ? "low" : s >= 40 ? "medium" : "high");
const CANDO: Record<string, string> = { full: "can do all of it", partial: "can do only part of it", none: "cannot do it" };

function ScoreLine({ r }: { r: any }) {
  const ex = r.explain;
  const risk = RISK[ex?.risk ?? riskOf(r.score)];
  return (
    <div className="row" style={{ gap: 14, margin: "4px 0 8px" }}>
      <span>On-chain credit <b style={{ color: color(r.score) }}>{r.score}/100</b> <span className="muted">(what payments are checked against)</span></span>
      {ex?.liveScore != null && <span>VouchPay live score <b style={{ color: color(ex.liveScore) }}>{ex.liveScore}</b></span>}
      <span>Risk <b style={{ color: risk.color }}>{risk.label}</b></span>
      <a href={`/agents?agent=${r.payeeEns ?? r.payee}`}>full breakdown</a>
    </div>
  );
}

function Why({ r, held }: { r: any; held?: boolean }) {
  const m = r.memo;
  const ex = r.explain;
  if (!m && !ex) return <span className="muted">{autoWhy(r)}</span>;
  const chosen = (r.payeeEns ?? r.payee)?.toLowerCase();
  const alts = (m?.alternatives ?? (m?.compared ?? []).map((c: any) => ({ ens: c.ens, credit: c.score, note: c.note }))).filter((c: any) => c.ens?.toLowerCase() !== chosen);
  return (
    <div style={{ display: "grid", gap: 8, lineHeight: 1.5 }}>
      {held && (
        <div><b>A · Why this needs your approval</b>
          <ul style={{ margin: "2px 0 0 18px", padding: 0 }}>
            {(ex?.reasons ?? []).map((x: string, i: number) => <li key={i}>{x}</li>)}
            {m?.agentNote && <li>Agent adds: {m.agentNote}</li>}
            {!ex?.reasons?.length && !m?.agentNote && <li className="muted">—</li>}
          </ul>
        </div>
      )}
      {m && (
        <div><b>B · Why {r.payeeEns ?? short(r.payee)}</b>
          <div style={{ marginLeft: 18 }}>{m.whyThisOne}</div>
          {alts.length > 0 && <div style={{ marginLeft: 18 }} className="muted">Not chosen:{alts.map((c: any, i: number) => <div key={i}>✗ {c.ens} — credit <span style={{ color: color(c.credit) }}>{c.credit ?? "?"}</span>/100{c.canDo ? `, ${CANDO[c.canDo]}` : ""}{c.note ? ` — ${c.note}` : ""}</div>)}</div>}
        </div>
      )}
      {m && (
        <div><b>C · What it's for</b>
          <div style={{ marginLeft: 18 }}><b>Task:</b> {m.task ?? m.service}</div>
          <div style={{ marginLeft: 18 }}><b>Buying:</b> {m.service}</div>
          <div style={{ marginLeft: 18 }} className="muted"><b>Why now:</b> {m.purpose}</div>
        </div>
      )}
    </div>
  );
}

export default function Owner({ account, buyerEns, usdc }: { account: string; buyerEns?: string; usdc: string; creditGuard: string }) {
  const [ov, setOv] = useState<any>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState<Record<string, any>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [topAmt, setTopAmt] = useState("100");
  const [topMsg, setTopMsg] = useState<any>(null);
  const [demo, setDemo] = useState<any>(null);
  const load = () => fetch("/api/overview").then((r) => r.json()).then((x) => (x.error ? setErr(x.error) : (setOv(x), setErr("")))).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);

  async function approve(r: any) {
    try { const res = await approveWithMetaMask(r, (s) => setMsg((m) => ({ ...m, [r.id]: s }))); if (res) setMsg((m) => ({ ...m, [r.id]: res })); load(); }
    catch (e: any) { setMsg((m) => ({ ...m, [r.id]: { error: e.message } })); }
  }
  async function mm(data: `0x${string}`, label: string) {
    const eth = (window as any).ethereum;
    if (!eth) { setTopMsg({ error: "MetaMask not found" }); return; }
    const [from] = await eth.request({ method: "eth_requestAccounts" });
    try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); } catch {}
    setTopMsg({ text: `${label}: confirm in MetaMask…` });
    const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from, to: usdc, data }] });
    setTopMsg({ text: `${label}: sent`, hash });
    setTimeout(load, 15_000);
  }
  const topUp = () => mm(encodeFunctionData({ abi: usdcAbi, functionName: "transfer", args: [account as `0x${string}`, BigInt(Math.round(Number(topAmt) * 1e6))] }), `Top up ${topAmt} USDC`).catch((e) => setTopMsg({ error: e.message }));
  const faucet = async () => { const [from] = await (window as any).ethereum.request({ method: "eth_requestAccounts" }); return mm(encodeFunctionData({ abi: usdcAbi, functionName: "mint", args: [from, 1000n * 10n ** 6n] }), "Get 1000 test USDC"); };
  async function runDemo(d: (typeof DEMOS)[number]) {
    setDemo({ text: `Agent is paying ${d.amount} USDC to ${d.ens}…` });
    const r = await fetch("/api/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ens: d.ens, amount: d.amount, memo: d.memo }) }).then((r) => r.json());
    setDemo(r); load();
  }

  if (!ov) return <div className="card">{err ? <span style={{ color: "var(--bad)" }}>Error: {err}</span> : "Loading your wallet from chain… (first load after idle can take ~30 s)"}</div>;
  const actions = ov.pending.length > 0 || ov.low || ov.gas.low;
  return (
    <>
      {/* 1. Action bar — pinned on top, only when something needs you */}
      {actions && (
        <section id="pending" style={{ display: "grid", gap: 10, marginBottom: 18 }}>
          {ov.low && (
            <div className="card" style={{ borderColor: "var(--bad)" }}>
              <div className="row between">
                <div><b style={{ color: "var(--bad)" }}>🔴 Wallet low:</b> {ov.balance.toFixed(2)} USDC left{ov.runwayPayments != null ? ` — about ${ov.runwayPayments} more payments` : ""}. Top up so your agent doesn't stall.</div>
                <a href="#topup"><button>Top up</button></a>
              </div>
            </div>
          )}
          {ov.gas.low && <div className="card" style={{ borderColor: "var(--warn)" }}>⚠️ Relayer / agent gas is low (relayer {ov.gas.relayerEth.toFixed(4)} ETH, agent {ov.gas.agentEth.toFixed(4)} ETH).</div>}
          {ov.pending.map((r: any) => (
            <div key={r.id} className="card" style={{ borderColor: "var(--warn)" }}>
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ marginBottom: 6 }}>🟠 <b>Your agent asks to pay {r.amount} USDC</b> to <a href={`/agents?agent=${r.payeeEns ?? r.payee}`}>{r.payeeEns ?? short(r.payee)}</a> · #{r.id} · {ago(r.at)}</div>
                  <ScoreLine r={r} />
                  <Why r={r} held />
                </div>
                <div style={{ textAlign: "right" }}>
                  <button onClick={() => approve(r)}>Approve with MetaMask</button>
                  <div className="muted" style={{ marginTop: 6, maxWidth: 260 }}>Not approving = never paid</div>
                </div>
              </div>
              {msg[r.id] && <div className="log">{typeof msg[r.id] === "string" ? msg[r.id] : msg[r.id].hash ? <a href={etx(msg[r.id].hash)} target="_blank">{msg[r.id].status === "COMPLETED" ? "Paid ✅" : "Refused ⛔"} — view tx</a> : <span style={{ color: "var(--bad)" }}>{msg[r.id].error}</span>}</div>}
            </div>
          ))}
        </section>
      )}

      {/* 2. Overview */}
      <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", marginBottom: 18 }}>
        <div className="card"><div className="muted">Balance</div><div className="big" style={{ color: ov.low ? "var(--bad)" : undefined }}>{ov.balance.toFixed(2)} USDC</div><div className="muted">{ov.runwayPayments != null ? `≈ ${ov.runwayPayments} payments left` : ""}</div></div>
        <div className="card"><div className="muted">Spent today / 7 days</div><div className="big">{ov.spentToday.toFixed(2)} / {ov.spent7d.toFixed(2)}</div><div className="muted">USDC</div></div>
        <div className="card"><div className="muted">Auto-pay limit</div><div className="big">{ov.perPaymentLimit} USDC</div><div className="muted">per payment, score ≥ 70</div></div>
        <div className="card"><div className="muted">Waiting for you</div><div className="big" style={{ color: ov.pending.length ? "var(--warn)" : undefined }}>{ov.pending.length}</div><div className="muted">held payments</div></div>
      </section>
      <div className="muted" style={{ marginBottom: 18 }}>Agent wallet: <a href={eaddr(account)} target="_blank">{buyerEns ?? short(account)}</a> (Bloxchain governed account)</div>

      {/* 3. Recent payments */}
      <h2>Recent payments</h2>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ marginTop: 0 }}>
          <thead><tr><th>When</th><th>To</th><th>For</th><th>Amount</th><th>Credit /100</th><th>Result</th></tr></thead>
          <tbody>
            {ov.recent.map((r: any) => (
              <Fragment key={r.id}>
                <tr onClick={() => setOpen(open === r.id ? null : r.id)} style={{ cursor: "pointer" }}>
                  <td className="muted">{ago(r.at)}</td>
                  <td>{r.payeeEns ?? <span className="mono">{short(r.payee)}</span>}</td>
                  <td>{r.memo?.service ?? <span className="muted">—</span>}</td>
                  <td>{r.amount} USDC</td>
                  <td style={{ color: color(r.score) }}>{r.score ?? "—"}</td>
                  <td>{r.status === "paid" ? "✅ paid" : r.status === "refused" ? "⛔ blocked" : r.status}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={6} style={{ background: "var(--panel2)" }}>
                    <Why r={r} />
                    <div className="muted" style={{ marginTop: 6 }}>
                      {autoWhy(r)} · Bloxchain tx #{r.id}{r.memo?.memoTx && <> · <a href={etx(r.memo.memoTx)} target="_blank">agent's reason on-chain</a></>} · <a href={`/agents?agent=${r.payeeEns ?? r.payee}`}>payee credit breakdown</a>
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted" style={{ marginTop: 6 }}>Click a row for the agent's reasoning.</div>

      {/* 4. Top up */}
      <h2 id="topup">Top up</h2>
      <div className="card">
        <div className="row">
          <input value={topAmt} onChange={(e) => setTopAmt(e.target.value)} /> <span className="muted">USDC</span>
          <button onClick={topUp}>Send from MetaMask</button>
          <button className="ghost" onClick={() => faucet().catch((e) => setTopMsg({ error: e.message }))}>Get 1000 test USDC</button>
        </div>
        <div className="muted" style={{ marginTop: 6 }}>Sends Sepolia USDC from your MetaMask to the agent wallet {short(account)}. Testnet: get free test USDC first.</div>
        {topMsg && <div className="log">{topMsg.error ? <span style={{ color: "var(--bad)" }}>{topMsg.error}</span> : <>{topMsg.text} {topMsg.hash && <a href={etx(topMsg.hash)} target="_blank">view tx</a>}</>}</div>}
      </div>

      {/* 5. Demo */}
      <h2>Try it: let the agent buy something</h2>
      <div className="card">
        <div className="muted" style={{ marginBottom: 8 }}>In real use your agent calls VouchPay through MCP (<code>compare_agents</code> → <code>pay</code>). These buttons simulate that call, with the agent's written reasoning.</div>
        <div style={{ display: "grid", gap: 8 }}>{DEMOS.map((d) => <button key={d.ens} className="ghost" style={{ textAlign: "left" }} onClick={() => runDemo(d)}>{d.label} · {d.amount} USDC</button>)}</div>
        {demo && <div className="log">{demo.text ?? (demo.error ? <span style={{ color: "var(--bad)" }}>{demo.error}</span> : <>{demo.path === "hold" ? "⏸ Held — see the approval card at the top" : demo.status === "COMPLETED" ? "✅ Paid" : "⛔ Refused on-chain by CreditGuard"} · <a href={etx(demo.hash)} target="_blank">view tx</a></>)}</div>}
      </div>
    </>
  );
}
