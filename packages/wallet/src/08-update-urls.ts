// Point ENS web records at the live deployment.
import "./env.js";
import { pub, wallet, tx } from "./chain.js";
import { loadDeploy } from "./deploy-fs.js";
import { call } from "./ens.js";
import PR from "./abi/PermissionedResolver.js";
const D = loadDeploy(); const WEB = process.env.PUBLIC_URL!;
const parent = D.ens.name;
const calls = [call.text(parent, "url", WEB), call.text(parent, "agent-endpoint[web]", WEB),
  ...Object.values(D.ens.subnames as Record<string, string>).map((n) => call.text(n, "agent-endpoint[web]", `${WEB}/?agent=${n}`))];
const h = await wallet("DEPLOYER_PRIVATE_KEY").writeContract({ address: D.ens.resolver, abi: PR, functionName: "multicall", args: [calls] });
await pub.waitForTransactionReceipt({ hash: h }); console.log("ENS web records →", WEB, tx(h));
