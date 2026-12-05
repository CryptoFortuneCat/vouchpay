// ENSv2 on Sepolia: register <label>.eth with our own PermissionedResolver, publish agent subnames + records,
// and delegate ONLY the vouchgate.score / vouchgate.decision text keys to the scoring service (Enhanced Access Control).
//   tsx src/05-ens.ts <label>
import "./env.js";
import { decodeEventLog, encodeFunctionData, keccak256, toHex, parseAbi, type Hex, type Address } from "viem";
import { pub, wallet, acct, OFFICIAL, ENS, ERC8004, tx } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { call, erc7930, ALL_ROOT_WITH_ADMIN, dnsEncode } from "./ens.js";
import Registrar from "./abi/ETHRegistrar.js";
import PR from "./abi/PermissionedResolver.js";
import VF from "./abi/VerifiableFactory.js";

const label = process.argv[2];
if (!label) throw new Error("usage: 05-ens.ts <label>");
const D = loadDeploy();
const dep = wallet("DEPLOYER_PRIVATE_KEY");
const me = acct("DEPLOYER_PRIVATE_KEY").address;
const wait = async (h: Hex, l: string) => { const r = await pub.waitForTransactionReceipt({ hash: h }); console.log(l, r.status, tx(h)); if (r.status !== "success") throw new Error(l); return r; };
const usdc = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const parent = `${label}.eth`;
const ens: Record<string, any> = D.ens?.name === parent ? D.ens : { name: parent };

// 1. resolver (our own PermissionedResolver proxy; deployer holds all root roles + admin)
if (!ens.resolver) {
  const salt = BigInt(keccak256(toHex(`trustpay-resolver-${parent}-${Date.now()}`)));
  const init = encodeFunctionData({ abi: PR, functionName: "initialize", args: [[{ account: me, roleBitmap: ALL_ROOT_WITH_ADMIN }], []] });
  const r = await wait(await dep.writeContract({ address: ENS.VerifiableFactory, abi: VF, functionName: "deployProxy", args: [ENS.PermissionedResolverImpl, salt, init] }), "deploy PermissionedResolver");
  const ev = r.logs.map((l) => { try { return decodeEventLog({ abi: VF, ...l }); } catch { return null; } }).find((e) => e?.eventName === "ProxyDeployed") as any;
  ens.resolver = ev.args.proxyAddress; ens.txResolver = r.transactionHash; saveDeploy({ ens });
}

// 2. register <label>.eth (commit-reveal, paid in MockUSDC)
if (!ens.txRegister) {
  const duration = 365n * 86400n;
  const [base, premium] = (await pub.readContract({ address: ENS.ETHRegistrar, abi: Registrar, functionName: "getRegisterPrice", args: [label, duration, OFFICIAL.MockUSDC] })) as [bigint, bigint];
  const price = base + premium;
  if ((await pub.readContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "balanceOf", args: [me] })) < price)
    await wait(await dep.writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "mint", args: [me, price * 2n] }), "mint MockUSDC");
  await wait(await dep.writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "approve", args: [ENS.ETHRegistrar, price] }), "approve registrar");
  const secret = keccak256(toHex(`${label}-${Date.now()}-${Math.random()}`));
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  const z32 = ("0x" + "00".repeat(32)) as Hex;
  const commitment = await pub.readContract({ address: ENS.ETHRegistrar, abi: Registrar, functionName: "makeCommitment", args: [label, me, secret, zero, ens.resolver, duration, z32] });
  await wait(await dep.writeContract({ address: ENS.ETHRegistrar, abi: Registrar, functionName: "commit", args: [commitment] }), "commit");
  console.log("waiting 70s (MIN_COMMITMENT_AGE)…");
  await new Promise((s) => setTimeout(s, 70_000));
  const r = await wait(await dep.writeContract({ address: ENS.ETHRegistrar, abi: Registrar, functionName: "register", args: [label, me, secret, zero, ens.resolver, duration, OFFICIAL.MockUSDC, z32], gas: 2_000_000n }), `register ${parent}`);
  ens.txRegister = r.transactionHash; saveDeploy({ ens });
}

// 3. records: parent + one subname per agent (resolved by wildcard through the parent's resolver)
const WEB = process.env.PUBLIC_URL || "https://vouchgate.vercel.app";
const reg7930 = erc7930(11155111, ERC8004.identity);
const usdcPref = erc7930(11155111, OFFICIAL.MockUSDC);
const subs: Record<string, { name: string; addr: Address; agentId?: string; context: string }> = {
  buyer: { name: `buyer.${parent}`, addr: D.account, context: "# Buyer agent\nPays other agents from a Bloxchain governed account. Every payment is checked against the payee's VouchGate credit score on-chain (CreditGuard)." },
  good: { name: `good.${parent}`, addr: D.agents.good.wallet, agentId: D.agents.good.agentId, context: "# Good service agent\nData-labelling agent with real paying customers." },
  fresh: { name: `new.${parent}`, addr: D.agents.fresh.wallet, agentId: D.agents.fresh.agentId, context: "# New agent\nJust registered; no history yet." },
  sybil: { name: `sybil.${parent}`, addr: D.agents.sybil.wallet, agentId: D.agents.sybil.agentId, context: "# Sybil agent\nLooks popular: 100 five-star reviews." },
};
if (!ens.txRecords) {
  const calls: Hex[] = [
    call.text(parent, "description", "VouchGate: credit scores for AI agents, enforced by a governed wallet."),
    call.text(parent, "url", WEB),
    call.text(parent, "agent-context", "# VouchGate\nAgents under this name carry a VouchGate credit score (text record `vouchgate.score`, 0-100) computed only from paid ERC-8004 feedback. Look up any agent at the web endpoint."),
    call.text(parent, "agent-endpoint[web]", WEB),
    call.addr(parent, D.account),
  ];
  for (const s of Object.values(subs)) {
    calls.push(call.addr(s.name, s.addr), call.text(s.name, "agent-context", s.context), call.text(s.name, "agent-endpoint[web]", `${WEB}/?agent=${s.name}`), call.data(s.name, "payment-preference", usdcPref));
    if (s.agentId) calls.push(call.text(s.name, `agent-registration[${reg7930}][${s.agentId}]`, "1"));
  }
  const gas = await pub.estimateGas({ account: me, to: ens.resolver, data: encodeFunctionData({ abi: PR, functionName: "multicall", args: [calls] }) });
  console.log("records multicall gas estimate", gas);
  const r = await wait(await dep.writeContract({ address: ens.resolver, abi: PR, functionName: "multicall", args: [calls], gas: (gas * 13n) / 10n }), `records for ${parent} + ${Object.keys(subs).length} subnames`);
  ens.txRecords = r.transactionHash; ens.subnames = Object.fromEntries(Object.entries(subs).map(([k, v]) => [k, v.name])); saveDeploy({ ens });
}

// 4. Enhanced Access Control: scorer may set ONLY these two text keys (on any name served by this resolver)
if (!ens.txDelegate) {
  const scorer = acct("SCORER_PRIVATE_KEY").address;
  const hs: Hex[] = [];
  for (const key of ["vouchgate.score", "vouchgate.decision"]) {
    const setter = encodeFunctionData({ abi: PR, functionName: "setText", args: [dnsEncode(parent), key, ""] });
    const h = await dep.writeContract({ address: ens.resolver, abi: PR, functionName: "grantSetterRoles", args: [setter, scorer] });
    await wait(h, `grant scorer ROLE_SET_TEXT for "${key}" only`);
    hs.push(h);
  }
  ens.txDelegate = hs; ens.scorer = scorer; saveDeploy({ ens });
}
console.log(JSON.stringify(ens, null, 2));
