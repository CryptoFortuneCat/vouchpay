"use client";
import { Fragment, useEffect, useState } from "react";
import { encodeFunctionData, parseAbi } from "viem";
import { prepareApproval, signAndRelay, openInMetaMask, connectApprover } from "@/lib/approve";

const etx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const eaddr = (a: string) => `https://sepolia.etherscan.io/address/${a}`;
const short = (a: string) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
const ago = (t: number) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const color = (s?: number) => (s == null ? "var(--muted)" : s >= 70 ? "var(--good)" : s >= 40 ? "var(--warn)" : "var(--bad)");
const autoWhy = (r: any) => r.status === "rejected" ? `You rejected it: "${r.decision?.note}"` : r.status === "paid" ? (r.path === "instant" ? "Auto-paid: score ≥ 70 and within the limit" : "Paid after your approval") : r.status === "refused" ? `Blocked by CreditGuard: score ${r.score} is below the minimum` : r.status;
const usdcAbi = parseAbi(["function transfer(address,uint256) returns (bool)", "function mint(address,uint256)"]);



const RISK: Record<string, { label: string; color: string }> = { low: { label: "Low", color: "var(--good)" }, medium: { label: "Medium", color: "var(--warn)" }, high: { label: "High", color: "var(--bad)" }, unknown: { label: "Unknown", color: "var(--muted)" } };
const riskOf = (s?: number) => (s == null ? "unknown" : s >= 70 ? "low" : s >= 40 ? "medium" : "high");
const CANDO: Record<string, string> = { full: "can do all of it", partial: "can do only part of it", none: "cannot do it" };

const memoText = (m: any) => m?.reason ?? [m?.task, m?.service, m?.whyThisOne].filter(Boolean).join(". ");
const memoTitle = (m: any) => m?.title ?? m?.service ?? (m?.reason ? m.reason.split(/(?<=[.!?])\s/)[0].slice(0, 80) : undefined);

/** System facts (not written by the agent) + the agent's own paragraph. */
function Request({ r, held }: { r: any; held?: boolean }) {
  const ex = r.explain;
  const s = ex?.onChainScore ?? r.score;
  const risk = RISK[ex?.risk ?? riskOf(s)];
  const text = memoText(r.memo);
  return (
    <div style={{ lineHeight: 1.6 }}>
      {held && <div>Credit <b style={{ color: color(s) }}>{s}/100</b> · Risk <b style={{ color: risk.color }}>{risk.label}</b> · <a href={`/agents?agent=${r.payeeEns ?? r.payee}`}>details</a></div>}
      {held && ex?.fact && <div className="muted"><i>VouchPay: {ex.fact}</i></div>}
      {text ? <div style={{ marginTop: 6, borderLeft: "3px solid var(--line)", paddingLeft: 10 }}>"{text}"</div> : !held && <div className="muted">{autoWhy(r)}</div>}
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
  const load = () => fetch("/api/overview").then((r) => r.json()).then((x) => (x.error ? setErr(x.error) : (setOv(x), setErr("")))).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);

  const [modal, setModal] = useState<any>(null);
  const [showTopup, setShowTopup] = useState(false);
  async function approve(r: any) {
    try {
      setMsg((m) => ({ ...m, [r.id]: "Connecting MetaMask…" }));
      const { from, prep } = await prepareApproval(r.id);
      setMsg((m) => ({ ...m, [r.id]: "" }));
      setModal({ r, from, prep });
    } catch (e: any) { setMsg((m) => ({ ...m, [r.id]: { error: e.message } })); }
  }
  const [rej, setRej] = useState<any>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const run = async (id: string, f: () => Promise<void>) => { if (busy[id]) return; setBusy((b) => ({ ...b, [id]: true })); try { await f(); } finally { setBusy((b) => ({ ...b, [id]: false })); } };
  async function confirmReject() {
    const { r, note } = rej;
    if (!note?.trim()) return;
    setRej(null);
    try {
      const eth = (window as any).ethereum;
      setMsg((m) => ({ ...m, [r.id]: "Checking your MetaMask account…" }));
      const from = await connectApprover();
      const message = `VouchPay: reject payment request #${r.id}\nNote: ${note.trim()}`;
      setMsg((m) => ({ ...m, [r.id]: "Sign your note in MetaMask (text signature — no gas, moves nothing)…" }));
      const signature = await eth.request({ method: "personal_sign", params: [message, from] });
      setMsg((m) => ({ ...m, [r.id]: "Sending your note to the agent…" }));
      const res = await fetch("/api/reject", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txId: r.id, note: note.trim(), signer: from, signature }) }).then((x) => x.json());
      if (res.error) setMsg((m) => ({ ...m, [r.id]: { error: res.error } }));
      else { setOv((o: any) => o && { ...o, pending: o.pending.filter((x: any) => x.id !== r.id), recent: [{ ...r, status: "rejected", decision: { note: note.trim(), decisionTx: res.decisionTx } }, ...o.recent] }); setTimeout(load, 3000); }
    } catch (e: any) { setMsg((m) => ({ ...m, [r.id]: { error: e.message } })); }
  }
  async function confirmApprove() {
    const { r, from, prep } = modal;
    setModal(null);
    try {
      setMsg((m) => ({ ...m, [r.id]: "Sign in MetaMask (no gas)…" }));
      const res = await signAndRelay(from, prep);
      setMsg((m) => ({ ...m, [r.id]: res }));
      load();
    } catch (e: any) { setMsg((m) => ({ ...m, [r.id]: { error: e.message } })); }
  }
  async function mm(data: `0x${string}`, label: string) {
    const eth = (window as any).ethereum;
    if (!eth) { openInMetaMask(); setTopMsg({ error: "Opening VouchPay in the MetaMask app… (on desktop, install the MetaMask extension)" }); return; }
    const [from] = await eth.request({ method: "eth_requestAccounts" });
    try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); } catch {}
    setTopMsg({ text: `${label}: confirm in MetaMask…` });
    const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from, to: usdc, data }] });
    setTopMsg({ text: `${label}: sent`, hash });
    setTimeout(load, 15_000);
  }
  const topUp = async () => {
    const eth = (window as any).ethereum;
    if (eth) {
      try {
        const [from] = await eth.request({ method: "eth_requestAccounts" });
        const data = encodeFunctionData({ abi: parseAbi(["function balanceOf(address) view returns (uint256)"]), functionName: "balanceOf", args: [from] });
        const bal = Number(BigInt(await eth.request({ method: "eth_call", params: [{ to: usdc, data }, "latest"] }))) / 1e6;
        if (bal < Number(topAmt)) { setTopMsg({ error: `Your MetaMask has ${bal} USDC — not enough for ${topAmt}. Click "Testnet: get 1000 free USDC first", then send.` }); return; }
      } catch {}
    }
    return topUpSend();
  };
  const topUpSend = () => mm(encodeFunctionData({ abi: usdcAbi, functionName: "transfer", args: [account as `0x${string}`, BigInt(Math.round(Number(topAmt) * 1e6))] }), `Top up ${topAmt} USDC`).catch((e) => setTopMsg({ error: e.message }));
  const faucet = async () => {
    const eth = (window as any).ethereum;
    if (!eth) { openInMetaMask(); return; }
    const [from] = await eth.request({ method: "eth_requestAccounts" });
    await mm(encodeFunctionData({ abi: usdcAbi, functionName: "mint", args: [from, 1000n * 10n ** 6n] }), "Get 1000 test USDC");
    // show the token in MetaMask's asset list
    try { await eth.request({ method: "wallet_watchAsset", params: { type: "ERC20", options: { address: usdc, symbol: "USDC", decimals: 6 } } }); } catch {}
  };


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
                <button onClick={() => { setShowTopup(true); document.getElementById("topup")?.scrollIntoView({ behavior: "smooth" }); }}>Top up</button>
              </div>
            </div>
          )}
          {ov.gas.low && <div className="card" style={{ borderColor: "var(--warn)" }}>⚠️ Relayer / agent gas is low (relayer {ov.gas.relayerEth.toFixed(4)} ETH, agent {ov.gas.agentEth.toFixed(4)} ETH).</div>}
          {ov.pending.map((r: any) => (
            <div key={r.id} className="card" style={{ borderColor: "var(--warn)" }}>
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ marginBottom: 4, fontSize: 17 }}>🟠 <b>{r.amount} USDC → {r.payeeEns ?? short(r.payee)}</b> <span className="muted" style={{ fontSize: 13 }}>· {ago(r.at)}</span></div>
                  <Request r={r} held />
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button className="ghost" disabled={busy[r.id]} onClick={() => setRej({ r, note: "" })}>Reject with a note</button>
                    <button disabled={busy[r.id]} onClick={() => run(r.id, () => approve(r))}>{busy[r.id] ? "Working…" : "Approve"}</button>
                  </div>
                  <div className="muted" style={{ marginTop: 6, maxWidth: 280 }}>Nothing is paid unless you approve.</div>
                </div>
              </div>
              {msg[r.id] && <div className="log">{typeof msg[r.id] === "string" ? msg[r.id] : msg[r.id].hash ? <a href={etx(msg[r.id].hash)} target="_blank">{msg[r.id].status === "COMPLETED" ? "Paid ✅" : "Refused ⛔"} — view tx</a> : <span style={{ color: "var(--bad)" }}>{msg[r.id].error}</span>}</div>}
            </div>
          ))}
        </section>
      )}

      {/* 2. Overview */}
      <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", marginBottom: 18 }}>
        <div className="card" id="topup">
          <div className="row between"><div className="muted">Balance</div><button style={{ padding: "4px 12px" }} onClick={() => setShowTopup((x) => !x)}>Top up</button></div>
          <div className="big" style={{ color: ov.low ? "var(--bad)" : undefined }}>{ov.balance.toFixed(2)} USDC</div>
          <div className="muted">{ov.runwayPayments != null ? `≈ ${ov.runwayPayments} payments left` : ""}</div>
        </div>
        <div className="card"><div className="muted">Spent today / 7 days</div><div className="big">{ov.spentToday.toFixed(2)} / {ov.spent7d.toFixed(2)}</div><div className="muted">USDC</div></div>
        <div className="card"><div className="muted">Auto-pay limit</div><div className="big">{ov.perPaymentLimit} USDC</div><div className="muted">per payment, score ≥ 70</div></div>
        <div className="card"><div className="muted">Waiting for you</div><div className="big" style={{ color: ov.pending.length ? "var(--warn)" : undefined }}>{ov.pending.length}</div><div className="muted">held payments</div></div>
      </section>
      {showTopup && (
        <div className="card" style={{ marginBottom: 18 }}>
          <b>Top up your agent wallet</b>
          <div className="row" style={{ marginTop: 8 }}>
            <input value={topAmt} onChange={(e) => setTopAmt(e.target.value)} /> <span className="muted">USDC</span>
            <button onClick={topUp}>Send from MetaMask</button>
            <button className="ghost" onClick={() => faucet().catch((e) => setTopMsg({ error: e.message }))}>Testnet: get 1000 free USDC first</button>
          </div>
          <div className="muted" style={{ marginTop: 6 }}>Sends USDC from your MetaMask to your agent wallet ({short(account)}).</div>
          {topMsg && <div className="log">{topMsg.error ? <span style={{ color: "var(--bad)" }}>{topMsg.error}</span> : <>{topMsg.text} {topMsg.hash && <a href={etx(topMsg.hash)} target="_blank">view tx</a>}</>}</div>}
        </div>
      )}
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
                  <td>{memoTitle(r.memo) ?? <span className="muted">—</span>}</td>
                  <td>{r.amount} USDC</td>
                  <td style={{ color: color(r.score) }}>{r.score ?? "—"}</td>
                  <td>{r.status === "paid" ? "✅ paid" : r.status === "refused" ? "⛔ blocked" : r.status === "rejected" ? "❌ rejected by you" : r.status}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={6} style={{ background: "var(--panel2)" }}>
                    {r.status === "rejected" && <div style={{ marginBottom: 8 }}><b>Your note to the agent:</b> {r.decision?.note}{r.decision?.decisionTx && <> · <a href={etx(r.decision.decisionTx)} target="_blank">on-chain</a></>}</div>}
                    <Request r={r} />
                    <div className="muted" style={{ marginTop: 6 }}>
                      {autoWhy(r)} · request #{r.id}{r.memo?.memoTx && <> · <a href={etx(r.memo.memoTx)} target="_blank">agent's reason on-chain</a></>} · <a href={`/agents?agent=${r.payeeEns ?? r.payee}`}>payee credit breakdown</a>
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted" style={{ marginTop: 6 }}>Click a row for the agent's reasoning.</div>

      {rej && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", zIndex: 50, padding: 16 }} onClick={() => setRej(null)}>
          <div className="card" style={{ maxWidth: 520, width: "100%", background: "var(--panel)" }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Reject and tell your agent why</h2>
            <div style={{ marginBottom: 8 }}>{rej.r.amount} USDC → {rej.r.payeeEns ?? short(rej.r.payee)}{rej.r.memo ? ` · ${memoTitle(rej.r.memo)}` : ""}</div>
            <textarea value={rej.note} onChange={(e) => setRej({ ...rej, note: e.target.value })} rows={3} style={{ width: "100%", background: "var(--panel2)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 8, padding: 8 }}
              placeholder="e.g. Too expensive — keep it under 2 USDC / Wait for good.vouchpay.eth tomorrow / Drop this task" />
            <div className="row" style={{ gap: 6, margin: "6px 0 10px" }}>
              {["Too expensive — find a cheaper option", "Use a vendor with a better track record", "Not needed right now — drop this task"].map((t) => <button key={t} className="ghost" style={{ padding: "3px 8px", fontSize: 12 }} onClick={() => setRej({ ...rej, note: t })}>{t}</button>)}
            </div>
            <div className="muted" style={{ marginBottom: 12 }}>You'll sign this note in MetaMask as a plain text message (no gas, moves nothing). Your agent reads it and comes back with a revised request. MetaMask may warn about this site because it flags new domains on free hosting; the text signature is harmless.</div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="ghost" onClick={() => setRej(null)}>Cancel</button>
              <button disabled={!rej.note.trim()} onClick={() => run(rej.r.id, confirmReject)}>Sign and send to agent</button>
            </div>
          </div>
        </div>
      )}
      {modal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", zIndex: 50, padding: 16 }} onClick={() => setModal(null)}>
          <div className="card" style={{ maxWidth: 520, width: "100%", background: "var(--panel)" }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Approve this payment?</h2>
            <div style={{ fontSize: 18, margin: "8px 0" }}><b>{modal.r.amount} USDC</b> → <b>{modal.r.payeeEns ?? short(modal.r.payee)}</b></div>
            {modal.r.memo && <div className="muted" style={{ marginBottom: 10 }}>For: {memoTitle(modal.r.memo)}</div>}
            <ul style={{ margin: "0 0 12px 18px", padding: 0, lineHeight: 1.6 }}>
              <li>Your signature releases <b>only this one payment</b>, paid from your agent wallet.</li>
              <li>It <b>cannot move anything</b> from your MetaMask wallet. No gas.</li>
              <li>MetaMask may warn about this site: it flags new domains on free hosting (onrender.com). This is a signature only — it moves no funds.</li>
            </ul>
            <details className="muted" style={{ marginBottom: 12 }}>
              <summary>Technical details (what MetaMask will show)</summary>
              <div className="mono" style={{ marginTop: 6, lineHeight: 1.6, wordBreak: "break-all" }}>
                verifyingContract: {modal.prep.typedData.domain.verifyingContract} (your agent wallet)<br />
                txId: {modal.r.id} (this payment request)<br />
                target: {modal.prep.typedData.message?.txRecord?.params?.target} (CreditGuard)<br />
                executionSelector: {modal.prep.typedData.message?.txRecord?.params?.executionSelector} (payApproved)<br />
                executionParams: payee {modal.r.payee} · {modal.r.amount} USDC
              </div>
            </details>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="ghost" onClick={() => setModal(null)}>Cancel</button>
              <button onClick={() => run(modal.r.id, confirmApprove)}>Approve in MetaMask</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
