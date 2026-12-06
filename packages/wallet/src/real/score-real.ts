// Score real ERC-8004 agents on a public chain and save "original rating vs VouchPay score" for the web list.
//   tsx src/real/score-real.ts ethereum [--limit 150]
// Output: deployments/real-<chain>.json (public chain data only). Caches in data/ so reruns are cheap.
import "../env.js";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { score, explain, decide, config, type ScoreInput, type WalletInfo, type SourceInfo, type Review } from "@vouchpay/scoring";
import { getAddress, type Hex } from "viem";
import IdentityAbi from "../abi/IdentityRegistry.js";
import { CHAINS } from "./chains.js";
import { backendFor, ethPrice, rpcClient, type FeedbackLog } from "./data.js";

const ROOT = resolve(import.meta.dirname, "../../../..");
const DATA = resolve(ROOT, "data");
mkdirSync(DATA, { recursive: true });
const chainKey = process.argv[2] ?? "ethereum";
const LIMIT = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 150;
const C = CHAINS[chainKey];
if (!C) throw new Error("unknown chain " + chainKey);
const lc = (a?: string) => (a ?? "").toLowerCase();
const ZERO = "0x0000000000000000000000000000000000000000";
const HUB_TXCOUNT = 50_000; // payers with more txs than this are exchanges / infrastructure, not customers
const PLATFORM_AGENTS = 20; // an owner wallet with more agents than this is a platform: its income isn't attributable to one agent
const CAP_PAYERS = 20, CAP_REVIEWERS = 60, CAP_SOURCES = 20;
const PROTOCOL_CODE = 1000; // contracts with more bytecode than this are protocols (pools, routers, vaults), not smart wallets
const BUSY_EARLY = 50; // an owner wallet with this many incoming payments before ERC-8004 is a personal / business wallet
const AUTO_MIN = 20; // > this many 0/1 values from one wallet under one tag = automated attestations

const ethUsd = await ethPrice();
const be = backendFor(C, ethUsd);
const pub = rpcClient(C);
const CUTOFF = C.deployBlock ? Number((await pub.getBlock({ blockNumber: BigInt(C.deployBlock) })).timestamp) : 0;
console.log(`${C.name}: backend ${be.name}, ETH $${ethUsd}`);

// ---------- 1. feedback ----------
const fbCache = resolve(DATA, `${chainKey}-feedback.json`);
let fb: FeedbackLog[];
if (existsSync(fbCache)) fb = JSON.parse(readFileSync(fbCache, "utf8"));
else if (chainKey === "ethereum" && existsSync(resolve(DATA, "eth-reputation-logs.json"))) {
  // converted from an earlier Blockscout dump (decoded logs)
  const raw = JSON.parse(readFileSync(resolve(DATA, "eth-reputation-logs.json"), "utf8"));
  fb = raw.filter((x: any) => x.m === "NewFeedback" || x.m === "FeedbackRevoked").map((x: any) => ({
    agentId: x.p.agentId, client: x.p.clientAddress, value: Number(x.p.value ?? 0), decimals: Number(x.p.valueDecimals ?? 0),
    tag1: x.p.tag1 ?? "", index: String(x.p.feedbackIndex), ts: Math.floor(Date.parse(x.ts) / 1000) || 0, revoked: x.m === "FeedbackRevoked",
  }));
  writeFileSync(fbCache, JSON.stringify(fb));
} else { fb = await be.feedback(); writeFileSync(fbCache, JSON.stringify(fb)); }
const revoked = new Set(fb.filter((f) => f.revoked).map((f) => `${f.agentId}|${lc(f.client)}|${f.index}`));
fb = fb.filter((f) => !f.revoked && !revoked.has(`${f.agentId}|${lc(f.client)}|${f.index}`));

// normalise each tag to 0..100 from the data itself; skip non-rating metrics (latency, revenue, ...)
const SKIP = /time|latency|revenue|yield|count|volume|price|cost/i;
const tagMax = new Map<string, number>();
for (const f of fb) { const v = f.value / 10 ** f.decimals; tagMax.set(f.tag1, Math.max(tagMax.get(f.tag1) ?? -Infinity, v)); }
const norm = (f: FeedbackLog): number | undefined => {
  if (SKIP.test(f.tag1)) return undefined;
  const v = f.value / 10 ** f.decimals, mx = tagMax.get(f.tag1)!;
  if (v < 0) return undefined;
  if (mx <= 1) return v * 100;
  if (mx <= 100) return v;
  return undefined;
};
const byAgent = new Map<string, FeedbackLog[]>();
const breadthSets = new Map<string, Set<string>>();
for (const f of fb) {
  byAgent.set(f.agentId, [...(byAgent.get(f.agentId) ?? []), f]);
  const k = lc(f.client); if (!breadthSets.has(k)) breadthSets.set(k, new Set()); breadthSets.get(k)!.add(f.agentId);
}
const breadth = Object.fromEntries([...breadthSets].map(([k, s]) => [k, s.size]));
console.log(`${fb.length} feedback entries, ${byAgent.size} agents, ${breadthSets.size} reviewers`);

// ---------- 2. pick a representative set ----------
const stats = [...byAgent].map(([id, fs]) => ({ id, n: fs.length, reviewers: new Set(fs.map((f) => lc(f.client))).size }));
const pick = new Set<string>();
for (const s of [...stats].sort((a, b) => b.n - a.n).slice(0, Math.round(LIMIT * 0.35))) pick.add(s.id); // most-reviewed
for (const s of [...stats].sort((a, b) => b.reviewers - a.reviewers).filter((s) => s.reviewers >= 3).slice(0, Math.round(LIMIT * 0.35))) pick.add(s.id); // most reviewers
const rest = stats.filter((s) => !pick.has(s.id) && s.n >= 2).sort((a, b) => Number(BigInt(a.id) % 97n) - Number(BigInt(b.id) % 97n)); // deterministic sample
for (const s of rest) { if (pick.size >= LIMIT) break; pick.add(s.id); }
const ids = [...pick];
console.log(`scoring ${ids.length} agents`);

// ---------- 3. identity data ----------
const idc = { address: C.identity, abi: IdentityAbi } as const;
const meta = new Map<string, { owner: string; wallet?: string; uri?: string; ownerAgents?: number }>();
for (let i = 0; i < ids.length; i += 50) {
  const chunk = ids.slice(i, i + 50);
  const res = await pub.multicall({ contracts: chunk.flatMap((id) => [
    { ...idc, functionName: "ownerOf", args: [BigInt(id)] },
    { ...idc, functionName: "getAgentWallet", args: [BigInt(id)] },
    { ...idc, functionName: "tokenURI", args: [BigInt(id)] },
  ]) as any, allowFailure: true, multicallAddress: "0xcA11bde05977b3631167028862bE2a173976CA11" });
  chunk.forEach((id, k) => {
    const [o, w, u] = res.slice(k * 3, k * 3 + 3);
    meta.set(id, { owner: (o.result as string) ?? ZERO, wallet: w.result && w.result !== ZERO ? (w.result as string) : undefined, uri: u.result as string | undefined });
  });
}
const owners = [...new Set([...meta.values()].map((m) => lc(m.owner)).filter((o) => o !== lc(ZERO)))];
for (let i = 0; i < owners.length; i += 100) {
  const chunk = owners.slice(i, i + 100);
  const res = await pub.multicall({ contracts: chunk.map((o) => ({ ...idc, functionName: "balanceOf", args: [o as Hex] })) as any, allowFailure: true, multicallAddress: "0xcA11bde05977b3631167028862bE2a173976CA11" });
  chunk.forEach((o, k) => { for (const m of meta.values()) if (lc(m.owner) === o) m.ownerAgents = Number(res[k].result ?? 0n); });
}

async function nameOf(uri?: string): Promise<{ name?: string; description?: string }> {
  if (!uri) return {};
  try {
    let j: any;
    if (uri.startsWith("data:")) {
      const body = uri.slice(uri.indexOf(",") + 1);
      j = JSON.parse(uri.includes(";base64,") ? Buffer.from(body, "base64").toString("utf8") : decodeURIComponent(body));
    } else {
      const url = uri.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + uri.slice(7) : uri;
      if (!/^https?:\/\//.test(url)) return {};
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      j = await r.json();
    }
    const s = (x: any, n: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, n) : undefined);
    return { name: s(j.name, 60), description: s(j.description, 160) };
  } catch { return {}; }
}

// ---------- 4. wallet profiles (cached across agents and runs) ----------
const wCache = resolve(DATA, `${chainKey}-wallets.json`);
const wallets: Record<string, WalletInfo> = existsSync(wCache) ? JSON.parse(readFileSync(wCache, "utf8")) : {};
const sCache = resolve(DATA, `${chainKey}-sources.json`);
const sources: Record<string, SourceInfo> = existsSync(sCache) ? JSON.parse(readFileSync(sCache, "utf8")) : {};
const iCache = resolve(DATA, `${chainKey}-inputs.json`);
const inputs: Record<string, { input: ScoreInput; extra: any }> = existsSync(iCache) ? JSON.parse(readFileSync(iCache, "utf8")) : {};
const RESCORE = !process.argv.includes("--refresh"); // reuse cached chain data per agent unless --refresh
const payMemo = new Map<string, Promise<any[]>>();
const paymentsOf = (a: string) => { const k = lc(a); if (!payMemo.has(k)) payMemo.set(k, be.payments(a).catch(() => [])); return payMemo.get(k)!; };
const inflight = new Map<string, Promise<WalletInfo>>();
const wi = (a: string) => {
  const k = lc(a);
  if (wallets[k]) return Promise.resolve(wallets[k]);
  if (!inflight.has(k)) inflight.set(k, be.walletInfo(getAddress(a)).then((w) => (wallets[k] = w)).catch(() => ({ address: a, firstSeen: Math.floor(Date.now() / 1000), txCount: 0, counterparties: 0 })));
  return inflight.get(k)!;
};
const si = async (a: string) => { const k = lc(a); if (!sources[k]) sources[k] = await be.sourceInfo(getAddress(a)).catch(() => ({ address: a, fundedFreshAt: [] })); return sources[k]; };
const saveCaches = () => { writeFileSync(fCache, JSON.stringify(facts)); writeFileSync(wCache, JSON.stringify(wallets)); writeFileSync(sCache, JSON.stringify(sources)); writeFileSync(iCache, JSON.stringify(inputs)); };

// on-chain facts per address (cached): real nonce (the wallet-history tx count is capped) and contract code size
const fCache = resolve(DATA, `${chainKey}-facts.json`);
const facts: Record<string, { nonce: number; code: number; d7702: boolean }> = existsSync(fCache) ? JSON.parse(readFileSync(fCache, "utf8")) : {};
const factMemo = new Map<string, Promise<{ nonce: number; code: number; d7702: boolean }>>();
const factsOf = (a: string) => {
  const k = lc(a);
  if (facts[k]) return Promise.resolve(facts[k]);
  if (!factMemo.has(k)) factMemo.set(k, (async () => {
    const [nonce, code] = await Promise.all([pub.getTransactionCount({ address: getAddress(a) }), pub.getCode({ address: getAddress(a) })]);
    const c = code ?? "0x";
    return (facts[k] = { nonce, code: (c.length - 2) / 2, d7702: c.startsWith("0xef0100") });
  })().catch(() => ({ nonce: 0, code: 0, d7702: false })));
  return factMemo.get(k)!;
};
const nonceOf = async (a: string) => (await factsOf(a)).nonce;

const usd = (x: number) => (x >= 1000 ? `$${(x / 1000).toFixed(1)}k` : `$${x}`);
function dataNotes(x: any): string[] {
  const out: string[] = [];
  if (x.automated) out.push(`${x.automated.toLocaleString("en-US")} automated 0/1 "${x.autoTags.join(", ")}" attestations from ${x.autoWallets} wallet${x.autoWallets === 1 ? "" : "s"}: machine output, counted as one review per wallet (not treated as farming)`);
  if (x.protocol) out.push(`${usd(x.protocolUsd)} from ${x.protocol} protocol contract${x.protocol === 1 ? "" : "s"} (DEX pools, routers, lending, escrow) not counted as customers, no penalty`);
  if (x.early) out.push(`${x.early} payment${x.early === 1 ? "" : "s"} (${usd(x.earlyUsd)}) from before ERC-8004 existed ignored: the owner wallet's earlier activity, not this agent's income`);
  return out;
}

async function pool<T>(xs: T[], n: number, f: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; await f(xs[k], k); } }));
}

// ---------- 5. score ----------
const out: any[] = [];
const now = Math.floor(Date.now() / 1000);
await pool(ids, 3, async (id, k) => {
  try {
    const m = meta.get(id)!;
    if (lc(m.owner) === lc(ZERO)) return;
    const payee = m.wallet ?? m.owner;
    const fs = byAgent.get(id) ?? [];
    const rated = fs.map((f) => ({ f, v: norm(f) })).filter((x) => x.v !== undefined) as { f: FeedbackLog; v: number }[];
    // high-frequency 0/1 attestations (mining receipts, uptime/verification checks) are machine output, not customer
    // reviews: each such wallet+tag counts as ONE review (its average), and they never trigger the farm check
    const groups = new Map<string, { f: FeedbackLog; v: number }[]>();
    for (const x of rated) { const k = lc(x.f.client) + "|" + x.f.tag1; groups.set(k, [...(groups.get(k) ?? []), x]); }
    const reviews: Review[] = [];
    let automated = 0; const autoTags = new Set<string>(), autoWallets = new Set<string>();
    for (const g of groups.values()) {
      if (g.length > AUTO_MIN && g.every((x) => x.f.decimals === 0 && (x.f.value === 0 || x.f.value === 1))) {
        automated += g.length; autoTags.add(g[0].f.tag1 || "untagged"); autoWallets.add(lc(g[0].f.client));
        reviews.push({ from: g[0].f.client, value: g.reduce((s, x) => s + x.v, 0) / g.length, ts: Math.max(...g.map((x) => x.f.ts)) });
      } else for (const x of g) reviews.push({ from: x.f.client, value: x.v, ts: x.f.ts });
    }
    const original = rated.length ? Math.round(rated.reduce((s, x) => s + x.v, 0) / rated.length) : null;

    // same owner: owner EOA, its agent wallet, and other agents in this set with the same owner
    const related = new Set([lc(m.owner), lc(m.wallet)].filter(Boolean));
    for (const [, o] of meta) if (lc(o.owner) === lc(m.owner)) { related.add(lc(o.owner)); if (o.wallet) related.add(lc(o.wallet)); }

    let input: ScoreInput, extra: any;
    if (RESCORE && inputs[id]) ({ input, extra } = inputs[id]);
    else {
    const [payeeInfo, everyPayment, nm] = await Promise.all([wi(payee), paymentsOf(payee), nameOf(m.uri)]);
    // only money received after ERC-8004 existed can be for an agent's service (older history is the owner's own activity)
    const allPayments = everyPayment.filter((p) => p.ts >= CUTOFF);
    const reviewerCounts = new Map<string, number>();
    for (const r of reviews) reviewerCounts.set(lc(r.from), (reviewerCounts.get(lc(r.from)) ?? 0) + 1);
    // biggest payers first; skip protocol contracts (DEX pools, routers, lending, escrow: swaps and withdrawals, not
    // customers) and exchange / infrastructure hubs. Smart wallets (Safe, Coinbase Smart Wallet, EIP-7702) are small
    // proxies and stay. Skipped payers are ignored, never penalised.
    const totals = new Map<string, number>();
    for (const p of allPayments) totals.set(lc(p.from), (totals.get(lc(p.from)) ?? 0) + p.amount);
    const topPayers: string[] = [], protocol = new Map<string, number>(), hubs0 = new Set<string>();
    for (const [a, usd] of [...totals].sort((a, b) => b[1] - a[1]).slice(0, CAP_PAYERS * 3)) {
      if (topPayers.length >= CAP_PAYERS) break;
      const fa = await factsOf(a);
      if (fa.code > PROTOCOL_CODE && !fa.d7702) { protocol.set(a, usd); continue; }
      if (fa.nonce > HUB_TXCOUNT && !reviewerCounts.has(a)) { hubs0.add(a); continue; }
      topPayers.push(a);
    }
    const topReviewers = [...reviewerCounts].sort((a, b) => b[1] - a[1]).slice(0, CAP_REVIEWERS).map(([a]) => a);
    const infos = await Promise.all([...new Set([...topPayers, ...topReviewers])].map(wi));
    const hubs = new Set([...hubs0, ...infos.filter((w) => w.txCount > HUB_TXCOUNT && !reviewerCounts.has(lc(w.address))).map((w) => lc(w.address))]);
    const keep = new Set(topPayers.filter((a) => !hubs.has(a)));
    const payments = allPayments.filter((p) => keep.has(lc(p.from)));
    const keepReviewers = new Set(topReviewers);
    // exchanges fund millions of wallets: "both funded by Binance" says nothing about common ownership
    const fundSrcs = [...new Set([...infos, payeeInfo].map((w) => lc(w.fundingSource)).filter(Boolean))];
    const hubSrc = new Set((await Promise.all(fundSrcs.map(async (a) => ((await nonceOf(a)) > HUB_TXCOUNT ? a : "")))).filter(Boolean));
    const strip = (w: WalletInfo): WalletInfo => (hubSrc.has(lc(w.fundingSource)) ? { ...w, fundingSource: undefined } : w);
    const infosC = infos.map(strip);
    const payeeSrc = strip(payeeInfo).fundingSource;
    const srcs = [...new Set(infosC.map((w) => lc(w.fundingSource)).filter(Boolean))].slice(0, CAP_SOURCES);
    for (const s of srcs) await si(s);

    input = {
      payee, registered: true, payeeFundingSource: payeeSrc, payeeOwner: m.owner,
      payments, wallets: Object.fromEntries(infosC.map((w) => [lc(w.address), w])),
      sources: Object.fromEntries(srcs.map((s) => [s, sources[s]])),
      reviews: reviews.filter((r) => keepReviewers.has(lc(r.from)) || reviewerCounts.size <= CAP_REVIEWERS),
      reviewerBreadth: Object.fromEntries(topReviewers.map((a) => [a, breadth[a] ?? 1])),
      related: [...related], ownerAgentCount: m.ownerAgents,
      rawFeedback: { count: fs.length, avg: original ?? 0 }, now,
    };
    extra = {
      name: nm.name ?? null, description: nm.description ?? null, hubs: hubs.size, hubSources: hubSrc.size, reviewers: reviewerCounts.size,
      early: everyPayment.length - allPayments.length, earlyUsd: Math.round(everyPayment.filter((p) => p.ts < CUTOFF).reduce((s, p) => s + p.amount, 0)),
      protocol: protocol.size, protocolUsd: Math.round([...protocol.values()].reduce((s, x) => s + x, 0)),
      automated, autoTags: [...autoTags], autoWallets: autoWallets.size,
    };
    inputs[id] = { input, extra };
    }
    input.related = [...related]; input.ownerAgentCount = m.ownerAgents; input.now = now;
    input.attribution = m.wallet && lc(m.wallet) !== lc(m.owner) ? "agent-wallet" : (m.ownerAgents ?? 1) > PLATFORM_AGENTS ? "platform" : (extra.early ?? 0) >= BUSY_EARLY ? "personal-wallet" : "owner-wallet";
    const r = score(input, config);
    const e = explain(r);
    out.push({
      chain: C.key, agentId: id, name: extra.name, description: extra.description, owner: m.owner, payee,
      original, reviews: fs.length, reviewers: extra.reviewers || new Set(fs.map((f) => lc(f.client))).size,
      score: r.score, decision: decide(r.score, 1, 10), headline: e.headline, reasons: [...e.reasons, ...dataNotes(extra)],
      paidUsd: Math.round(r.breakdown.payers.filter((p) => p.flags.length === 0).reduce((s, p) => s + p.total, 0)),
      payers: r.breakdown.customers?.customers ?? r.breakdown.payers.filter((p) => p.flags.length === 0 && p.amountScore > 0).length, effectiveCustomers: r.breakdown.customers?.effective ?? 0,
      hubsIgnored: extra.hubs, hubSources: extra.hubSources, farmed: r.breakdown.rule6_reviews.farmed, ownerAgents: m.ownerAgents ?? 1, attribution: input.attribution,
      points: r.breakdown.points,
    });
    console.log(`[${k + 1}/${ids.length}] #${id} ${extra.name ?? ""} | original ${original} → ${r.score} | ${e.headline}`);
    if (out.length % 10 === 0) saveCaches();
  } catch (err: any) { console.log(`[${k + 1}] #${id} failed: ${err.message?.slice(0, 120)}`); }
});
saveCaches();
out.sort((a, b) => Math.abs((b.original ?? 45) - b.score) - Math.abs((a.original ?? 45) - a.score));
const file = resolve(ROOT, `deployments/real-${chainKey}.json`);
writeFileSync(file, JSON.stringify({
  chain: C.key, chainName: C.name, explorer: C.explorer, identity: C.identity, reputation: C.reputation,
  generatedAt: new Date().toISOString(), ethUsd, tokens: Object.keys(C.stables).concat(be.name === "rpc" ? [] : [C.native]),
  dataQuality: be.name === "rpc" ? "lighter" : "full",
  totals: { feedback: fb.length, agentsWithFeedback: byAgent.size, reviewers: breadthSets.size, scored: out.length },
  agents: out,
}, null, 1) + "\n");
console.log("saved", file, out.length);
