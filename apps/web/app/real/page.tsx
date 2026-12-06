import Nav from "../nav";
import RealList from "./list";
import eth from "../../../../deployments/real-ethereum.json" with { type: "json" };
import base from "../../../../deployments/real-base.json" with { type: "json" };
import featured from "../../../../deployments/real-featured.json" with { type: "json" };

export const metadata = { title: "VouchPay · Real agents" };

export default function Page() {
  const notes = new Map((featured as any[]).map((f, i) => [`${f.chain}:${f.agentId}`, { featured: i + 1, verified: f.note }]));
  const sets = ([base, eth] as any[]).filter((s) => s.agents?.length).map((s) => ({
    ...s, agents: s.agents.map((r: any) => ({ ...r, ...(notes.get(`${s.chain}:${r.agentId}`) ?? {}) })),
  }));
  return (
    <main className="wrap">
      <Nav active="real" />
      <h1>Real agents: reviews vs VouchPay credit</h1>
      <p className="sub">
        Live ERC-8004 agents on mainnet, scored by the same algorithm the VouchPay wallet enforces on Sepolia.
        <b> Average review</b> is what a buyer sees today: the plain average of every feedback entry.
        <b> VouchPay credit</b> counts money from independent customers first, gives each independent reviewer one vote,
        and ignores reviews and payments from the agent's own wallets. No data means a neutral 45, never a penalty.
      </p>
      <RealList sets={sets} />
    </main>
  );
}
