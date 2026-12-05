// Slice 1 / step 2: deploy CreditGuard, fund helper wallets, mint MockUSDC into the governed account,
// and write the three demo payees' scores.
import "./env.js";
import { readFileSync } from "node:fs";
import { parseAbi, parseEther, type Hex } from "viem";
import { pub, wallet, acct, OFFICIAL, tx } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";

const art = JSON.parse(readFileSync(new URL("../../../contracts/artifacts/contracts/CreditGuard.sol/CreditGuard.json", import.meta.url), "utf8"));
const d = loadDeploy();
const dep = wallet("DEPLOYER_PRIVATE_KEY");
const wait = async (h: Hex, label: string) => { const r = await pub.waitForTransactionReceipt({ hash: h }); console.log(label, r.status, tx(h)); if (r.status !== "success") throw new Error(label); return r; };
const U = (n: number) => BigInt(n) * 10n ** 6n;

if (!d.creditGuard) {
  const h = await dep.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [d.account, OFFICIAL.MockUSDC, acct("SCORER_PRIVATE_KEY").address, U(10)] });
  const r = await wait(h, "deploy CreditGuard");
  saveDeploy({ creditGuard: r.contractAddress, txDeployCreditGuard: h, perPaymentLimit: "10 USDC" });
}
const D = loadDeploy();
// gas for broadcaster (relays meta-txs), agent (requests held payments), scorer (writes scores)
for (const [k, amt] of [["BROADCASTER_PRIVATE_KEY", "0.004"], ["AGENT_PRIVATE_KEY", "0.001"], ["SCORER_PRIVATE_KEY", "0.001"]] as const) {
  const a = acct(k).address;
  if ((await pub.getBalance({ address: a })) < parseEther(amt) / 2n) await wait(await dep.sendTransaction({ to: a, value: parseEther(amt) }), `fund ${k.split("_")[0]}`);
}
const usdc = parseAbi(["function mint(address,uint256)", "function balanceOf(address) view returns (uint256)"]);
if ((await pub.readContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "balanceOf", args: [D.account] })) < U(100))
  await wait(await dep.writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "mint", args: [D.account, U(1000)] }), "mint 1000 USDC to account");

const payees = { good: acct("PAYEE_GOOD_PRIVATE_KEY").address, fresh: acct("PAYEE_NEW_PRIVATE_KEY").address, sybil: acct("PAYEE_SYBIL_PRIVATE_KEY").address };
const sc = wallet("SCORER_PRIVATE_KEY");
// provisional scores from the synthetic scenarios; the scoring service overwrites them from on-chain data later
await wait(await sc.writeContract({ address: D.creditGuard, abi: art.abi, functionName: "setScores", args: [[payees.good, payees.fresh, payees.sybil], [99, 45, 0]] }), "setScores");
saveDeploy({ payees });
