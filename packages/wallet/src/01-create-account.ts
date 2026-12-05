// Slice 1 / step 1: mint a Bloxchain BasicAccount from the official factory (owner = deployer).
import "./env.js";
import { BasicFactory } from "@bloxchain/sdk";
import { pub, wallet, acct, chain, OFFICIAL, tx } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";

const d = loadDeploy();
if (d.account) { console.log("account exists", d.account); process.exit(0); }
const owner = acct("DEPLOYER_PRIVATE_KEY").address;
const f = new BasicFactory(pub as any, wallet("DEPLOYER_PRIVATE_KEY") as any, OFFICIAL.BasicFactory, chain);
const res = await f.cloneBlox({
  initialOwner: owner,
  broadcaster: acct("BROADCASTER_PRIVATE_KEY").address,
  recovery: acct("RECOVERY_PRIVATE_KEY").address,
  timeLockPeriodSec: 86400n, // minimum allowed; human approvals use the meta-tx path (no wait)
}, { from: owner });
const receipt = await pub.waitForTransactionReceipt({ hash: res.hash as `0x${string}` });
const account = f.cloneAddressFromReceipt(receipt as any);
console.log("status", receipt.status, "gas", receipt.gasUsed, "account", account, tx(receipt.transactionHash));
saveDeploy({ account, owner, broadcaster: acct("BROADCASTER_PRIVATE_KEY").address, agent: acct("AGENT_PRIVATE_KEY").address, recovery: acct("RECOVERY_PRIVATE_KEY").address, txCreateAccount: receipt.transactionHash });
