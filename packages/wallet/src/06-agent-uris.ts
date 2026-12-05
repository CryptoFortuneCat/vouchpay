// Point each ERC-8004 registration back at its ENS name (the other half of ENSIP-25's two-way link).
import "./env.js";
import { pub, wallet, ERC8004, tx } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import IdentityAbi from "./abi/IdentityRegistry.js";

const D = loadDeploy();
const WEB = process.env.PUBLIC_URL || "https://vouchpay-i052.onrender.com";
const meta = { good: ["Good service agent", "Data-labelling agent with real paying customers."], fresh: ["New agent", "Just registered; no history yet."], sybil: ["Sybil agent", "Looks popular: 100 five-star reviews."] } as const;
const keys = { good: "PAYEE_GOOD_PRIVATE_KEY", fresh: "PAYEE_NEW_PRIVATE_KEY", sybil: "PAYEE_SYBIL_PRIVATE_KEY" } as const;
const out: Record<string, string> = {};
for (const k of ["good", "fresh", "sybil"] as const) {
  const ens = D.ens.subnames[k];
  const card = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: ens, description: `VouchPay demo · ${meta[k][0]}. ${meta[k][1]}`, image: "",
    services: [{ name: "ENS", endpoint: ens }, { name: "web", endpoint: `${WEB}/?agent=${ens}` }],
    registrations: [{ agentId: Number(D.agents[k].agentId), agentRegistry: `eip155:11155111:${ERC8004.identity}` }],
    supportedTrust: ["reputation"],
  };
  const uri = "data:application/json;base64," + Buffer.from(JSON.stringify(card)).toString("base64");
  const h = await wallet(keys[k]).writeContract({ address: ERC8004.identity, abi: IdentityAbi, functionName: "setAgentURI", args: [BigInt(D.agents[k].agentId), uri] });
  const r = await pub.waitForTransactionReceipt({ hash: h });
  console.log(k, r.status, tx(h)); out[k] = h;
}
saveDeploy({ txAgentUris: out });
