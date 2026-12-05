"use client";
import { useEffect, useState } from "react";

const NAMES: Record<string, string> = { good: "Good service agent", fresh: "New agent", sybil: "Sybil agent" };
const color = (s: number) => (s >= 70 ? "var(--good)" : s >= 40 ? "var(--warn)" : "var(--bad)");
const short = (a: string) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
const etx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const eaddr = (a: string) => `https://sepolia.etherscan.io/address/${a}`;

function Breakdown({ b }: { b: any }) {
  const p = b.points;
  const rules = [
    ["1 · Amount-weighted", b.rule1_amount.note],
    ["2 · Distinct payers", b.rule2_distinctPayers.note],
    ["3 · Payer reputation", b.rule3_payerRep.note],
    ["4 · Funding source", b.rule4_funding.note],
    ["5 · Time decay", b.rule5_decay.note],
  ];
  return (
    <>
      <div className="muted">
        {p.base} prior + {p.evidence.toFixed(1)} paid evidence − {p.sybilPenalty.toFixed(1)} sybil penalty
      </div>
      <ul className="rules">{rules.map(([h, n]) => <li key={h}><b>{h}</b><br /><span className="muted">{n}</span></li>)}</ul>
      {b.payers?.length > 0 && (
        <table>
          <thead><tr><th>payer</th><th>paid</th><th>rep</th><th>contrib</th><th>flags</th></tr></thead>
          <tbody>
            {b.payers.slice(0, 6).map((x: any) => (
              <tr key={x.payer}>
                <td className="mono"><a href={eaddr(x.payer)} target="_blank">{short(x.payer)}</a></td>
                <td>{x.total} ({x.payments})</td><td>{x.rep}</td><td>{x.contribution}</td>
                <td className="flag">{x.flags.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {b.payers?.length > 6 && <div className="muted">…and {b.payers.length - 6} more payers</div>}
    </>
  );
}

function AgentCard({ a, onPaid }: { a: any; onPaid: () => void }) {
  const [amt, setAmt] = useState("2");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<any>(null);
  const rf = a.breakdown.rawFeedback ?? { count: 0, avg: 0 };
  async function pay() {
    setBusy(true); setLog({ msg: "Agent signing… broadcaster relaying to the Bloxchain account…" });
    try {
      const r = await fetch("/api/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: a.key, ens: a.ens, amount: Number(amt) }) }).then((r) => r.json());
      setLog(r); onPaid();
    } catch (e: any) { setLog({ error: e.message }); }
    setBusy(false);
  }
  return (
    <div className="card">
      <div className="row between">
        <div>
          <div style={{ fontWeight: 700 }}>{a.ens ?? NAMES[a.key]}</div>
          <div className="muted mono">{a.ens ? NAMES[a.key] ?? "ENS lookup" : ""} {a.agentId ? `· 8004 #${a.agentId}` : "· no 8004 identity"} · <a href={eaddr(a.payee)} target="_blank">{short(a.payee)}</a></div>
          {a.ensip25 && <div className="muted" style={{ color: "var(--good)" }}>✓ ENSIP-25: name ⇄ 8004 identity verified</div>}
        </div>
        <span className={`chip ${a.decision}`}>{a.decision === "allow" ? "auto-allow" : a.decision === "pending" ? "needs approval" : "on-chain reject"}</span>
      </div>
      <div className="contrast">
        <div><div className="muted">Raw 8004 reviews</div><div className="big">{rf.count} · {rf.count ? `${rf.avg}/100` : "—"}</div></div>
        <div><div className="muted">VouchPay score</div><div className="big" style={{ color: color(a.score) }}>{a.score}</div></div>
      </div>
      <div className="bar"><div style={{ width: `${a.score}%`, background: color(a.score) }} /></div>
      <Breakdown b={a.breakdown} />
      <div className="row" style={{ marginTop: 12 }}>
        <input value={amt} onChange={(e) => setAmt(e.target.value)} /> <span className="muted">USDC</span>
        <button onClick={pay} disabled={busy}>Agent pays this agent</button>
      </div>
      {log && (
        <div className="log">
          {log.msg && <div>{log.msg}</div>}
          {log.error && <div style={{ color: "var(--bad)" }}>Error: {log.error}</div>}
          {log.pre && <div>CreditGuard.check → <b>{log.pre.decision}</b> (on-chain score {log.pre.score})</div>}
          {log.hash && (
            <div>
              {log.path === "hold" ? "⏸ Held for human approval" : log.status === "COMPLETED" ? "✅ Paid" : "⛔ Refused on-chain by CreditGuard"} ·{" "}
              <a href={etx(log.hash)} target="_blank">view tx</a>{log.txId ? ` · Bloxchain tx #${log.txId}` : ""}
              {log.feedbackTx && <> · <a href={etx(log.feedbackTx)} target="_blank">paid 8004 feedback written</a></>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Pending({ tick }: { tick: number }) {
  const [rows, setRows] = useState<any[]>([]);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<any>({});
  const load = () => fetch("/api/pending").then((r) => r.json()).then((x) => Array.isArray(x) && setRows(x));
  useEffect(() => { load(); }, [tick]);
  async function approveMM(id: string) {
    const eth = (window as any).ethereum;
    if (!eth) { setMsg({ ...msg, [id]: { error: "MetaMask not found" } }); return; }
    try {
      setMsg({ ...msg, [id]: "Connect MetaMask (Sepolia)…" });
      const [from] = await eth.request({ method: "eth_requestAccounts" });
      try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); } catch {}
      const prep = await fetch("/api/approve/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txId: id, signer: from }) }).then((r) => r.json());
      if (prep.error) throw new Error(prep.error);
      const td = prep.typedData;
      const row = rows.find((r) => r.id === id);
      const m: any = td.message;
      const pr = m?.txRecord?.params ?? {};
      const summary = [
        `You are approving held payment #${id}:`,
        `  pay ${row?.amount} USDC to ${row?.payeeEns ?? row?.payee} (${row?.payee})`,
        ``,
        `What MetaMask will show you (EIP-712 "MetaTransaction"):`,
        `  verifyingContract = ${td.domain.verifyingContract}  (the Bloxchain governed account)`,
        `  txId = ${m?.txRecord?.txId}  (this held payment)`,
        `  target = ${pr.target}  (CreditGuard)`,
        `  executionSelector = ${pr.executionSelector}  (payApproved(address,uint256))`,
        `  executionParams encode the payee ${row?.payee?.slice(2, 10).toLowerCase()}… and ${row?.amount} USDC`,
        ``,
        `This signature only lets the Bloxchain account execute this one payment from ITS balance.`,
        `It cannot move anything from your MetaMask wallet, and you pay no gas.`,
        `MetaMask may flag it as unusual because it cannot decode Bloxchain's data. Continue?`,
      ].join("\n");
      if (!window.confirm(summary)) { setMsg({ ...msg, [id]: "Cancelled — nothing was signed." }); return; }
      const types = { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...td.types };
      setMsg({ ...msg, [id]: "Sign the approval in MetaMask (no gas — the broadcaster relays it)…" });
      const signature = await eth.request({ method: "eth_signTypedData_v4", params: [from, JSON.stringify({ ...td, types })] });
      setMsg({ ...msg, [id]: "Relaying signed approval to the Bloxchain account…" });
      const r = await fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unsigned: prep.unsigned, signature }) }).then((r) => r.json());
      setMsg({ ...msg, [id]: r });
      load();
    } catch (e: any) { setMsg({ ...msg, [id]: { error: e.message } }); }
  }
  async function approve(id: string) {
    setMsg({ ...msg, [id]: "Owner signing approval (meta-tx, no timelock wait)…" });
    const r = await fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txId: id, passcode: code }) }).then((r) => r.json());
    setMsg({ ...msg, [id]: r });
    load();
  }
  return (
    <div className="card">
      <div className="row between">
        <div><b>Held payments</b> <span className="muted">— agent may only request these; the owner approves</span></div>
        <div className="row"><input placeholder="passcode" value={code} onChange={(e) => setCode(e.target.value)} style={{ width: 120 }} /><button className="ghost" onClick={load}>Refresh</button></div>
      </div>
      {rows.length === 0 && <div className="muted" style={{ marginTop: 8 }}>Nothing pending.</div>}
      <table>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>#{r.id}</td><td className="mono"><a href={eaddr(r.payee)} target="_blank">{r.payeeEns ?? short(r.payee)}</a></td><td>{r.amount} USDC</td>
              <td className="row"><button onClick={() => approveMM(r.id)}>Approve with MetaMask</button><button className="ghost" onClick={() => approve(r.id)}>Owner (passcode)</button></td>
              <td className="muted">{typeof msg[r.id] === "string" ? msg[r.id] : msg[r.id]?.hash ? <a href={etx(msg[r.id].hash)} target="_blank">{msg[r.id].status === "COMPLETED" ? "paid ✅" : "refused ⛔"}</a> : msg[r.id]?.error}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Lookup({ onResult }: { onResult: (a: any) => void }) {
  const [q, setQ] = useState("");
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("agent");
    if (a && a.includes(".")) { setQ(a); go(a); }
  }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go(name = q) {
    setBusy(true); setErr("");
    const r = await fetch(`/api/score?ens=${encodeURIComponent(name.trim())}`).then((r) => r.json()).catch((e) => ({ error: e.message }));
    setBusy(false);
    if (r.error) setErr(r.error); else onResult(r);
  }
  return (
    <div className="row" style={{ marginBottom: 14 }}>
      <input style={{ width: 280 }} placeholder="any ENS name, e.g. sybil.vouchpay.eth" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
      <button onClick={() => go()} disabled={busy || !q}>Check credit</button>
      {err && <span style={{ color: "var(--bad)" }} className="muted">{err}</span>}
    </div>
  );
}

export default function Console({ snapshot }: { snapshot: Record<string, any> }) {
  const [agents, setAgents] = useState<any[]>(Object.entries(snapshot).map(([key, v]) => ({ key, ...v, decision: v.score >= 70 ? "allow" : v.score >= 40 ? "pending" : "reject" })));
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState(false);
  useEffect(() => {
    fetch("/api/score").then((r) => r.json()).then((x) => { if (Array.isArray(x)) { setAgents(x); setLive(true); } }).catch(() => {});
  }, []);
  return (
    <>
      <h2>Agents <span className="muted">{live ? "· live from chain" : "· snapshot, refreshing…"}</span></h2>
      <Lookup onResult={(a) => setAgents((xs) => [a, ...xs.filter((x) => x.ens !== a.ens)])} />
      <div className="grid">{agents.map((a) => <AgentCard key={a.key} a={a} onPaid={() => setTick((t) => t + 1)} />)}</div>
      <h2>Human in the loop</h2>
      <Pending tick={tick} />
    </>
  );
}
