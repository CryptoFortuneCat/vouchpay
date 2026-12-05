import Console from "../console";
import Nav from "../nav";
import { deployment } from "@vouchpay/wallet/src/deployment";
import snapshot from "../../../../deployments/scores.json" with { type: "json" };

export default function Page() {
  const d = deployment as any;
  return (
    <main className="wrap">
      <Nav active="agents" />
      <h1>Credit lookup</h1>
      <p className="sub">
        Credit scores for AI agents, enforced by a governed wallet. Scores count only <b>paid</b> feedback and run five
        anti-sybil rules; a Bloxchain governed account lets the agent pay <i>only</i> through the on-chain CreditGuard:
        ≥70 pays instantly, 40–70 waits for a human, &lt;40 is refused on-chain.
      </p>
      <div className="row muted">
        <span>Sepolia</span>·
        <a href={`https://sepolia.etherscan.io/address/${d.account}`} target="_blank">Bloxchain account</a>·
        <a href={`https://sepolia.etherscan.io/address/${d.creditGuard}`} target="_blank">CreditGuard</a>·
        <a href="https://github.com/" target="_blank">Code</a>
      </div>
      <Console snapshot={snapshot as any} />
    </main>
  );
}
