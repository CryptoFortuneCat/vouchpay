import Owner from "./owner";
import Nav from "./nav";
import { deployment } from "@vouchpay/wallet/src/deployment";

export default function Page() {
  const d = deployment as any;
  return (
    <main className="wrap">
      <Nav active="console" />
      <Owner account={d.account} buyerEns={d.ens?.subnames?.buyer} usdc="0x240b0316df57887dbbe58b586508b19e633a14aa" creditGuard={d.creditGuard} />
      <p className="muted" style={{ marginTop: 28 }}>
        Your agent pays from a Bloxchain governed wallet that may only pay through the on-chain CreditGuard: payees scoring ≥70
        are paid instantly, 40–69 wait for you, &lt;40 are refused on-chain. Scores count only paid ERC-8004 feedback.{" "}
        <a href="/agents">How scores work →</a>
      </p>
    </main>
  );
}
