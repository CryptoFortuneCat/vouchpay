// pnpm seed:demo — builds the three demo scenarios on Sepolia (idempotent; progress in deployments/seed.json).
//  good agent : 6 customers funded by 3 different "exchanges"; 2 are manual seeds (SEED_TRUSTED) who also paid
//               the other 4; each customer pays normal amounts and leaves paid feedback
//  new agent  : registered in ERC-8004, no history
//  sybil agent: a farm wallet funds itself + 100 fresh wallets within minutes; each pays 0.01 USDC dust and
//               leaves a 100/100 review
import "./env.js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createWalletClient, http, parseAbi, parseEther, decodeEventLog, type Hex, type Address, type PrivateKeyAccount } from "viem";
import { privateKeyToAccount, nonceManager } from "viem/accounts";
import { pub, chain, RPC, key, OFFICIAL, ERC8004 } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { demoKey, CUSTOMERS, EXCHANGES, SYBILS, labels } from "./demo-keys.js";
import IdentityAbi from "./abi/IdentityRegistry.js";
import ReputationAbi from "./abi/ReputationRegistry.js";

const STATE = fileURLToPath(new URL("../../../deployments/seed.json", import.meta.url));
const st: Record<string, any> = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(st, null, 2) + "\n");
const usdc = parseAbi(["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const U = (n: number) => BigInt(Math.round(n * 1e6));
const acctOf = (pk: Hex) => privateKeyToAccount(pk, { nonceManager });
const W = (a: PrivateKeyAccount) => createWalletClient({ account: a, chain, transport: http(RPC) });
const D = loadDeploy();

const deployer = acctOf(key("DEPLOYER_PRIVATE_KEY"));
const payeeKeys = { good: key("PAYEE_GOOD_PRIVATE_KEY"), fresh: key("PAYEE_NEW_PRIVATE_KEY"), sybil: key("PAYEE_SYBIL_PRIVATE_KEY") };
const payee = Object.fromEntries(Object.entries(payeeKeys).map(([k, v]) => [k, acctOf(v)])) as Record<"good" | "fresh" | "sybil", PrivateKeyAccount>;
const customers = Array.from({ length: CUSTOMERS }, (_, i) => acctOf(demoKey(labels.customer(i))));
const exchanges = Array.from({ length: EXCHANGES }, (_, i) => acctOf(demoKey(labels.exchange(i))));
const farm = acctOf(demoKey(labels.farm));
const sybils = Array.from({ length: SYBILS }, (_, i) => acctOf(demoKey(labels.sybil(i))));

async function waitAll(hashes: Hex[], label: string) {
  const rs = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash, timeout: 300_000 })));
  const bad = rs.filter((r) => r.status !== "success").length;
  console.log(`${label}: ${rs.length} tx, ${bad} failed`);
  if (bad) throw new Error(label);
  return rs;
}
/** run fn over items, at most `n` in flight per batch */
async function batched<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<Hex>, label: string) {
  const out: Hex[] = [];
  for (let i = 0; i < items.length; i += n) {
    const hs = await Promise.all(items.slice(i, i + n).map((x, j) => fn(x, i + j)));
    await waitAll(hs, `${label} [${i}-${i + hs.length - 1}]`);
    out.push(...hs);
  }
  return out;
}
const sendEth = (from: PrivateKeyAccount, to: Address, eth: string) => W(from).sendTransaction({ to, value: parseEther(eth) });
const needsEth = async (a: Address, min: string) => (await pub.getBalance({ address: a })) < parseEther(min);

const agentCard = (name: string, description: string) =>
  "data:application/json;base64," + Buffer.from(JSON.stringify({
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name, description, image: "",
    services: [{ name: "web", endpoint: "https://github.com/" }],
    supportedTrust: ["reputation"],
  })).toString("base64");

// ---------- 1. gas for every actor ----------
if (!st.funded) {
  const hs: Hex[] = [];
  for (const e of exchanges) if (await needsEth(e.address, "0.0002")) hs.push(await sendEth(deployer, e.address, "0.0006"));
  for (const p of [payee.good, payee.fresh]) if (await needsEth(p.address, "0.0001")) hs.push(await sendEth(deployer, p.address, "0.0003"));
  if (await needsEth(farm.address, "0.001")) hs.push(await sendEth(deployer, farm.address, "0.003"));
  await waitAll(hs, "deployer funds exchanges / payees / farm");
  // exchanges fund customers (2 each); farm funds the sybil payee (its operator) and 100 fresh wallets
  const hs2: Hex[] = [];
  for (let i = 0; i < CUSTOMERS; i++) if (await needsEth(customers[i].address, "0.00005")) hs2.push(await sendEth(exchanges[i % EXCHANGES], customers[i].address, "0.0002"));
  if (await needsEth(payee.sybil.address, "0.0001")) hs2.push(await sendEth(farm, payee.sybil.address, "0.0003"));
  await waitAll(hs2, "exchanges fund customers; farm funds sybil agent");
  await batched(sybils, 20, async (s) => sendEth(farm, s.address, "0.00001"), "farm fans out to sybil wallets");
  st.funded = true; save();
}

// ---------- 2. ERC-8004 registration ----------
st.agents ??= {};
const cards = {
  good: ["VouchGate Demo · Good Agent", "Data-labelling agent with real paying customers."],
  fresh: ["VouchGate Demo · New Agent", "Just registered; no history yet."],
  sybil: ["VouchGate Demo · Sybil Agent", "Looks popular: 100 five-star reviews."],
} as const;
for (const k of ["good", "fresh", "sybil"] as const) {
  if (st.agents[k]?.agentId) continue;
  const h = await W(payee[k]).writeContract({ address: ERC8004.identity, abi: IdentityAbi, functionName: "register", args: [agentCard(cards[k][0], cards[k][1])] });
  const [r] = await waitAll([h], `register ${k} agent in ERC-8004`);
  const ev = r.logs.map((l) => { try { return decodeEventLog({ abi: IdentityAbi, ...l }); } catch { return null; } }).find((e) => e?.eventName === "Registered") as any;
  st.agents[k] = { agentId: ev.args.agentId.toString(), wallet: payee[k].address, txRegister: h }; save();
}
const agentId = (k: "good" | "fresh" | "sybil") => BigInt(st.agents[k].agentId);

// ---------- 3. good agent: real customers pay, then review ----------
if (!st.goodPaid) {
  await waitAll(await Promise.all(customers.map((c) => W(deployer).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "mint", args: [c.address, U(50)] }))), "mint USDC to customers");
  // the two seed customers vouch for the other four by paying them (rule 3: "paid by a seed")
  const vouch: Hex[] = [];
  for (const s of customers.slice(0, 2)) for (const c of customers.slice(2)) vouch.push(await W(s).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "transfer", args: [c.address, U(1)] }));
  await waitAll(vouch, "seed customers pay the other customers");
  const pays: { c: number; hash: Hex }[] = [];
  for (let i = 0; i < CUSTOMERS; i++) for (const amt of [3 + i, 2.5]) pays.push({ c: i, hash: await W(customers[i]).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "transfer", args: [payee.good.address, U(amt)] }) });
  await waitAll(pays.map((p) => p.hash), "customers pay good agent");
  st.goodPayments = pays; st.goodPaid = true; save();
}
if (!st.goodReviewed) {
  const hs: Hex[] = [];
  for (let i = 0; i < CUSTOMERS; i++) {
    const proof = st.goodPayments.find((p: any) => p.c === i).hash;
    hs.push(await W(customers[i]).writeContract({ address: ERC8004.reputation, abi: ReputationAbi, functionName: "giveFeedback", args: [agentId("good"), BigInt(88 + 2 * i), 0, "quality", "paid", "", `eip155:11155111:tx/${proof}`, "0x0000000000000000000000000000000000000000000000000000000000000000"] }));
  }
  await waitAll(hs, "customers review good agent");
  st.goodReviewed = true; save();
}

// ---------- 4. sybil agent: dust payments + perfect reviews ----------
if (!st.sybilPaid) {
  await batched(sybils, 20, async (s) => W(farm).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "mint", args: [s.address, U(0.01)] }), "farm mints dust USDC to sybil wallets");
  await batched(sybils, 25, async (s) => W(s).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "transfer", args: [payee.sybil.address, U(0.01)] }), "sybil wallets pay sybil agent");
  st.sybilPaid = true; save();
}
if (!st.sybilReviewed) {
  await batched(sybils, 25, async (s) => W(s).writeContract({ address: ERC8004.reputation, abi: ReputationAbi, functionName: "giveFeedback", args: [agentId("sybil"), 100n, 0, "quality", "paid", "", "", "0x0000000000000000000000000000000000000000000000000000000000000000"] }), "sybil wallets review sybil agent");
  st.sybilReviewed = true; save();
}

st.seedTrusted = customers.slice(0, 2).map((c) => c.address);
st.customers = customers.map((c) => c.address); st.exchanges = exchanges.map((e) => e.address); st.farm = farm.address;
save();
saveDeploy({ agents: st.agents, seedTrusted: st.seedTrusted });
console.log("seed done", st.agents);
