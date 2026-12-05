import Owner from "./owner";
import Nav from "./nav";
import { deployment } from "@vouchpay/wallet/src/deployment";

export default function Page() {
  const d = deployment as any;
  return (
    <main className="wrap">
      <Nav active="console" />
      <Owner account={d.account} buyerEns={d.ens?.subnames?.buyer} usdc="0x240b0316df57887dbbe58b586508b19e633a14aa" creditGuard={d.creditGuard} />
    </main>
  );
}
