// Builds a ScoreInput for an ERC-8004 agent from chain data:
//  - ERC-8004: agent wallet (payee) + raw feedback
//  - Blockscout (Sepolia, no key): USDC payments to the payee, each payer's history and first funding source,
//    and each funding source's outgoing fan-out
import type { ScoreInput, WalletInfo, SourceInfo, Payment } from "@vouchpay/scoring";
import { type Address } from "viem";
import { pub, OFFICIAL, ERC8004 } from "./chain.js";
import IdentityAbi from "./abi/IdentityRegistry.js";
import ReputationAbi from "./abi/ReputationRegistry.js";

const BS = process.env.BLOCKSCOUT_URL || "https://eth-sepolia.blockscout.com/api/v2";
const lc = (a: string) => a.toLowerCase();
const ts = (iso: string) => { const t = Math.floor(Date.parse(iso) / 1000); return Number.isFinite(t) ? t : Math.floor(Date.now() / 1000); }; // pending txs have no timestamp yet

const memo = new Map<string, { at: number; v: any }>();
const TTL = 10 * 60_000;
let gate = Promise.resolve();
/** Blockscout GET with a global ~6 req/s throttle, 429 backoff and a 10-minute memo. */
async function bs(path: string, tries = 8): Promise<any> {
  const hit = memo.get(path);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  for (let i = 0; ; i++) {
    const turn = gate.then(() => new Promise<void>((s) => setTimeout(s, 170)));
    gate = turn;
    await turn;
    const r = await fetch(BS + path, { headers: { accept: "application/json" } });
    if (r.ok) { const v = await r.json(); memo.set(path, { at: Date.now(), v }); return v; }
    if (i >= tries) throw new Error(`blockscout ${r.status} ${path}`);
    await new Promise((s) => setTimeout(s, (r.status === 429 ? 1500 : 600) * (i + 1)));
  }
}
async function pages(path: string, maxPages: number) {
  const items: any[] = [];
  let q = "";
  let complete = false;
  for (let p = 0; p < maxPages; p++) {
    const d = await bs(path + (path.includes("?") ? "&" : "?") + q);
    items.push(...(d.items ?? []));
    if (!d.next_page_params) { complete = true; break; }
    q = new URLSearchParams(Object.entries(d.next_page_params).map(([k, v]) => [k, String(v)])).toString();
  }
  return { items, complete };
}
async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}

/** History-based profile of a wallet. */
export async function walletInfo(address: Address): Promise<WalletInfo> {
  const [{ items: txs, complete }, nonce] = await Promise.all([pages(`/addresses/${address}/transactions`, 4), pub.getTransactionCount({ address })]);
  const asc = [...txs].sort((a, b) => ts(a.timestamp) - ts(b.timestamp));
  const firstIn = complete ? asc.find((t) => lc(t.to?.hash ?? "") === lc(address) && BigInt(t.value) > 0n) : undefined;
  const cps = new Set<string>();
  for (const t of txs) for (const x of [t.from?.hash, t.to?.hash]) if (x && lc(x) !== lc(address)) cps.add(lc(x));
  return {
    address,
    firstSeen: asc.length ? ts(asc[0].timestamp) : Math.floor(Date.now() / 1000),
    txCount: Math.max(nonce, txs.length),
    counterparties: cps.size,
    fundingSource: firstIn?.from?.hash,
  };
}

/** Times at which this source sent ETH to other wallets (fan-out detection). */
export async function sourceInfo(address: Address): Promise<SourceInfo> {
  const { items } = await pages(`/addresses/${address}/transactions?filter=from`, 4);
  return { address, fundedFreshAt: items.filter((t) => BigInt(t.value) > 0n && t.to && !t.to.is_contract).map((t) => ts(t.timestamp)) };
}

export async function paymentsTo(payee: Address, token: Address = OFFICIAL.MockUSDC): Promise<Payment[]> {
  const { items } = await pages(`/addresses/${payee}/token-transfers?type=ERC-20&filter=to&token=${token}`, 10);
  return items.map((t) => ({
    from: t.from.hash, to: t.to.hash, ts: ts(t.timestamp), txHash: t.transaction_hash,
    amount: Number(BigInt(t.total.value)) / 10 ** Number(t.total.decimals ?? 6),
  }));
}

export async function agentWallet(agentId: bigint): Promise<Address | undefined> {
  try { return (await pub.readContract({ address: ERC8004.identity, abi: IdentityAbi, functionName: "getAgentWallet", args: [agentId] })) as Address; }
  catch { return undefined; }
}

export async function rawFeedback(agentId: bigint) {
  const r = (await pub.readContract({ address: ERC8004.reputation, abi: ReputationAbi, functionName: "readAllFeedback", args: [agentId, [], "", "", false] })) as any;
  const values: number[] = r[2].map((v: bigint, i: number) => Number(v) / 10 ** Number(r[3][i]));
  return { count: values.length, avg: values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : 0, clients: r[0] as Address[], values };
}

export async function buildScoreInput(agentId: bigint | undefined, opts: { now?: number; payee?: Address } = {}): Promise<ScoreInput> {
  const payee = opts.payee ?? (agentId !== undefined ? await agentWallet(agentId) : undefined);
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (!payee || payee === "0x0000000000000000000000000000000000000000") return { payee: payee ?? "0x0", registered: false, payments: [], wallets: {}, sources: {}, now };
  const [payments, fb, payeeInfo] = await Promise.all([paymentsTo(payee), agentId !== undefined ? rawFeedback(agentId) : Promise.resolve({ count: 0, avg: 0, clients: [] as Address[], values: [] as number[] }), walletInfo(payee)]);
  const payers = [...new Set(payments.map((p) => lc(p.from)))] as Address[];
  // rule 6: reviews (one vote per reviewer wallet) — profile reviewers that are not already payers
  const reviews = fb.clients.map((c, i) => ({ from: c, value: fb.values[i], ts: now }));
  const reviewers = [...new Set(fb.clients.map(lc))].filter((a) => !payers.includes(a as Address)).slice(0, 30) as Address[];
  const infos = await pool([...payers, ...reviewers], 4, walletInfo);
  const wallets = Object.fromEntries(infos.map((w) => [lc(w.address), w]));
  const srcs = [...new Set(infos.map((w) => w.fundingSource).filter(Boolean).map((s) => lc(s!)))] as Address[];
  const sources = Object.fromEntries((await pool(srcs, 2, sourceInfo)).map((s) => [lc(s.address), s]));
  return { payee, registered: true, payeeFundingSource: payeeInfo.fundingSource, payments, wallets, sources, reviews, rawFeedback: { count: fb.count, avg: fb.avg }, now };
}
