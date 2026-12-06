"use client";
import { useMemo, useState } from "react";

type Row = {
  chain: string; agentId: string; name: string | null; description: string | null; owner: string; payee: string;
  original: number | null; reviews: number; reviewers: number; score: number; decision: string; headline: string;
  reasons: string[]; paidUsd: number; payers: number; farmed: boolean; ownerAgents: number;
  featured?: number; verified?: string;
};
type Set_ = { dataQuality?: string; chain: string; chainName: string; explorer: string; identity: string; generatedAt: string; tokens: string[]; totals: any; agents: Row[] };

const color = (s: number | null) => (s == null ? "var(--muted)" : s >= 70 ? "var(--good)" : s >= 40 ? "var(--warn)" : "var(--bad)");
const FILTERS = {
  all: { label: "All", f: (_: Row) => true },
  verified: { label: "Verified by hand", f: (r: Row) => !!r.featured },
  drop: { label: "Big drop (≥30)", f: (r: Row) => r.original != null && r.original - r.score >= 30 },
  farmed: { label: "Farmed reviews", f: (r: Row) => r.farmed },
  proven: { label: "Proven by payments", f: (r: Row) => r.payers > 0 },
  neutral: { label: "Not enough data", f: (r: Row) => r.headline.startsWith("Not enough") },
} as const;
const feat = (r: Row) => (r.featured ? -1000 + r.featured : 0);
const SORTS = {
  gap: { label: "Verified first, then biggest gap", f: (a: Row, b: Row) => feat(a) - feat(b) || Math.abs((b.original ?? 45) - b.score) - Math.abs((a.original ?? 45) - a.score) },
  ours: { label: "VouchPay credit", f: (a: Row, b: Row) => b.score - a.score },
  reviews: { label: "Most reviews", f: (a: Row, b: Row) => b.reviews - a.reviews },
} as const;

export default function RealList({ sets }: { sets: Set_[] }) {
  const [chain, setChain] = useState(sets[0]?.chain ?? "ethereum");
  const [filter, setFilter] = useState<keyof typeof FILTERS>("all");
  const [sort, setSort] = useState<keyof typeof SORTS>("gap");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const set = sets.find((s) => s.chain === chain) ?? sets[0];
  const rows = useMemo(() => {
    if (!set) return [];
    const ql = q.trim().toLowerCase();
    return set.agents
      .filter(FILTERS[filter].f)
      .filter((r) => !ql || r.agentId.includes(ql) || (r.name ?? "").toLowerCase().includes(ql) || r.payee.toLowerCase().includes(ql))
      .sort(SORTS[sort].f);
  }, [set, filter, sort, q]);
  if (!set) return <p className="muted">No data yet.</p>;

  const A = set.agents;
  const highOrig = A.filter((r) => (r.original ?? 0) >= 80);
  const highBoth = highOrig.filter((r) => r.score >= 70);
  const farmed = A.filter((r) => r.farmed).length;
  const proven = A.filter((r) => r.payers > 0).length;

  return (
    <>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        {sets.map((s) => (
          <button key={s.chain} className={s.chain === chain ? "" : "ghost"} onClick={() => setChain(s.chain)}>{s.chainName}</button>
        ))}
        <span className="muted">
          {set.totals.feedback.toLocaleString()} feedback entries · {set.totals.agentsWithFeedback.toLocaleString()} agents with reviews ·
          payments counted in {set.tokens.join(", ")} · updated {set.generatedAt?.slice(0, 10)}
        </span>
      </div>

      {set.dataQuality === "lighter" && (
        <p className="muted" style={{ margin: "0 0 12px", color: "var(--warn)" }}>
          Lighter data on {set.chainName}: read from a plain RPC node, so wallet history (age, first funder) is not available.
          Funding-cluster and fan-out checks are off and wallet reputation is estimated from the transaction count; native ETH payments are not counted.
        </p>
      )}
      <div className="tiles" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 16 }}>
        <div className="card"><div className="muted">Agents scored</div><div style={{ fontSize: 26, fontWeight: 700 }}>{A.length}</div></div>
        <div className="card"><div className="muted">Average review ≥ 80</div><div style={{ fontSize: 26, fontWeight: 700 }}>{highOrig.length}</div><div className="muted">look great on reviews</div></div>
        <div className="card"><div className="muted">…still ≥ 70 on VouchPay</div><div style={{ fontSize: 26, fontWeight: 700, color: "var(--good)" }}>{highBoth.length}</div><div className="muted">backed by real evidence</div></div>
        <div className="card"><div className="muted">Farmed reviews caught</div><div style={{ fontSize: 26, fontWeight: 700, color: "var(--bad)" }}>{farmed}</div></div>
        <div className="card"><div className="muted">Paid by real customers</div><div style={{ fontSize: 26, fontWeight: 700 }}>{proven}</div></div>
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        {Object.entries(FILTERS).map(([k, v]) => (
          <button key={k} className={filter === k ? "" : "ghost"} onClick={() => setFilter(k as any)} style={{ padding: "5px 10px" }}>{v.label}</button>
        ))}
        <span className="muted" style={{ marginLeft: 8 }}>Sort</span>
        <select value={sort} onChange={(e) => setSort(e.target.value as any)} style={{ background: "var(--panel2)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 8, padding: "5px 8px" }}>
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <input placeholder="Search id / name / address" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        <span className="muted">{rows.length} shown</span>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr><th>Agent</th><th>Reviews</th><th style={{ textAlign: "right" }}>Average review</th><th style={{ textAlign: "right" }}>VouchPay credit</th><th>Why</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = r.chain + r.agentId;
              const isOpen = open === k;
              return (
                <tr key={k} onClick={() => setOpen(isOpen ? null : k)} style={{ cursor: "pointer", verticalAlign: "top" }}>
                  <td style={{ padding: "8px 6px", minWidth: 150 }}>
                    <div><b>#{r.agentId}</b> {r.name ? <span>{r.name}</span> : <span className="muted">unnamed</span>}</div>
                    {r.featured && <div style={{ fontSize: 12, color: "var(--good)", marginTop: 2 }}>✓ verified by hand</div>}
                    {isOpen && (
                      <div className="muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
                        {r.description && <div>{r.description}</div>}
                        <div>wallet <a href={`${set.explorer}/address/${r.payee}`} target="_blank" onClick={(e) => e.stopPropagation()}>{r.payee.slice(0, 8)}…{r.payee.slice(-4)}</a></div>
                        <div><a href={`${set.explorer}/nft/${set.identity}/${r.agentId}`} target="_blank" onClick={(e) => e.stopPropagation()}>ERC-8004 identity</a></div>
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{r.reviews} <span className="muted">from {r.reviewers} wallet{r.reviewers === 1 ? "" : "s"}</span></td>
                  <td style={{ padding: "8px 6px", textAlign: "right", fontWeight: 700, color: color(r.original) }}>{r.original ?? "–"}</td>
                  <td style={{ padding: "8px 6px", textAlign: "right", fontWeight: 700, color: color(r.score) }}>{r.score}</td>
                  <td style={{ padding: "8px 6px" }}>
                    <div style={{ color: color(r.score) }}>{r.headline}</div>
                    {r.verified && <div style={{ margin: "2px 0 4px", lineHeight: 1.45 }}>{r.verified}</div>}
                    <div className="muted">{isOpen ? r.reasons.map((x, i) => <div key={i}>• {x}</div>) : r.reasons[0]}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 14, lineHeight: 1.6 }}>
        Method: payments to the agent's wallet in {set.tokens.join(", ")} (exchange and infrastructure wallets ignored); each payer weighted by its own
        history and checked for a shared funding source with the agent; reviews give one vote per independent reviewer, wallets funded by the same
        source share one vote, and many reviews from a few dedicated wallets are flagged as farmed. A validator that reviews thousands of agents is
        one vote, not a farm. Agents with several siblings under one owner are treated as one entity, without a penalty. Source code:{" "}
        <a href="https://github.com/CryptoFortuneCat/vouchpay/tree/main/packages/scoring" target="_blank">packages/scoring</a>.
      </p>
    </>
  );
}
