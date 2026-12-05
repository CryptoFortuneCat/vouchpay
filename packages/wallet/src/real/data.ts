// Chain data for scoring real agents: payments (stablecoins + native), wallet profiles, funding fan-out, ERC-8004 feedback.
// Two interchangeable backends: Alchemy (needs ALCHEMY_API_KEY, covers Base) and Blockscout (no key).
import type { Payment, WalletInfo, SourceInfo } from "@vouchpay/scoring";
import { createPublicClient, http, decodeEventLog, type Hex, type PublicClient } from "viem";
import ReputationAbi from "../abi/ReputationRegistry.js";
import type { ChainCfg } from "./chains.js";

const lc = (a: string) => (a ?? "").toLowerCase();
const nowS = () => Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((s) => setTimeout(s, ms));

export interface FeedbackLog { agentId: string; client: string; value: number; decimals: number; tag1: string; revoked?: boolean; index: string; ts: number }

export interface Backend {
  name: string;
  payments(payee: string): Promise<Payment[]>;
  walletInfo(a: string): Promise<WalletInfo>;
  sourceInfo(a: string): Promise<SourceInfo>;
  feedback(): Promise<FeedbackLog[]>;
}

/** Simple global throttle per backend. */
function throttle(minGapMs: number) {
  let gate = Promise.resolve();
  return async () => { const t = gate.then(() => sleep(minGapMs)); gate = t as Promise<void>; await t; };
}

export function rpcClient(c: ChainCfg): PublicClient {
  return createPublicClient({ transport: http(c.rpc, { batch: true, retryCount: 4 }) }) as PublicClient;
}

// ---------------- Blockscout ----------------
export function blockscout(c: ChainCfg, ethUsd: number): Backend {
  const BS = c.blockscout!;
  const turn = throttle(170);
  const pub = rpcClient(c);
  async function get(path: string, tries = 8): Promise<any> {
    for (let i = 0; ; i++) {
      await turn();
      try {
        const r = await fetch(BS + path, { headers: { accept: "application/json", "user-agent": "vouchpay-indexer" } });
        if (r.ok) return await r.json();
        if (i >= tries || (r.status >= 400 && r.status < 429)) throw new Error(`blockscout ${r.status} ${path}`);
        await sleep((r.status === 429 ? 1500 : 600) * (i + 1));
      } catch (e) { if (i >= tries) throw e; await sleep(800 * (i + 1)); }
    }
  }
  async function pages(path: string, max: number) {
    const items: any[] = []; let q = ""; let complete = false;
    for (let p = 0; p < max; p++) {
      const d = await get(path + (path.includes("?") ? "&" : "?") + q);
      items.push(...(d.items ?? []));
      if (!d.next_page_params) { complete = true; break; }
      q = new URLSearchParams(Object.entries(d.next_page_params).map(([k, v]) => [k, String(v)])).toString();
    }
    return { items, complete };
  }
  const ts = (iso?: string) => { const t = Math.floor(Date.parse(iso ?? "") / 1000); return Number.isFinite(t) ? t : nowS(); };
  return {
    name: "blockscout",
    async payments(payee) {
      const out: Payment[] = [];
      for (const [, token] of Object.entries(c.stables)) {
        const { items } = await pages(`/addresses/${payee}/token-transfers?type=ERC-20&filter=to&token=${token}`, 4).catch(() => ({ items: [] as any[] }));
        for (const t of items) out.push({ from: t.from.hash, to: t.to.hash, ts: ts(t.timestamp), txHash: t.transaction_hash, amount: Number(BigInt(t.total.value)) / 10 ** Number(t.total.decimals ?? 6) });
      }
      const { items } = await pages(`/addresses/${payee}/transactions?filter=to`, 3).catch(() => ({ items: [] as any[] }));
      for (const t of items) if (BigInt(t.value ?? 0) > 0n && lc(t.to?.hash) === lc(payee) && t.status === "ok")
        out.push({ from: t.from.hash, to: t.to.hash, ts: ts(t.timestamp), txHash: t.hash, amount: (Number(BigInt(t.value)) / 1e18) * ethUsd });
      return out;
    },
    async walletInfo(address) {
      const [{ items: txs, complete }, nonce] = await Promise.all([
        pages(`/addresses/${address}/transactions`, 2).catch(() => ({ items: [] as any[], complete: false })),
        pub.getTransactionCount({ address: address as Hex }).catch(() => 0),
      ]);
      const asc = [...txs].sort((a, b) => ts(a.timestamp) - ts(b.timestamp));
      const firstIn = complete ? asc.find((t) => lc(t.to?.hash) === lc(address) && BigInt(t.value) > 0n) : undefined;
      const cps = new Set<string>();
      for (const t of txs) for (const x of [t.from?.hash, t.to?.hash]) if (x && lc(x) !== lc(address)) cps.add(lc(x));
      // when history is longer than we fetched, the oldest fetched tx is a lower bound on age — use the counters' first tx if present
      let firstSeen = asc.length ? ts(asc[0].timestamp) : nowS();
      if (!complete) firstSeen = Math.min(firstSeen, nowS() - 90 * 86400); // long history → treat as established
      return { address, firstSeen, txCount: Math.max(nonce, txs.length), counterparties: cps.size, fundingSource: firstIn?.from?.hash };
    },
    async sourceInfo(address) {
      const { items } = await pages(`/addresses/${address}/transactions?filter=from`, 2).catch(() => ({ items: [] as any[] }));
      return { address, fundedFreshAt: items.filter((t) => BigInt(t.value ?? 0) > 0n && t.to && !t.to.is_contract).map((t) => ts(t.timestamp)) };
    },
    async feedback() {
      const out: FeedbackLog[] = [];
      const { items } = await pages(`/addresses/${c.reputation}/logs`, 400);
      for (const l of items) {
        const f = decodeFb(l.topics.filter(Boolean), l.data, ts(l.block_timestamp));
        if (f) out.push(f);
      }
      return out;
    },
  };
}

function decodeFb(topics: Hex[], data: Hex, t: number): FeedbackLog | undefined {
  try {
    const d: any = decodeEventLog({ abi: ReputationAbi, topics: topics as any, data });
    if (d.eventName === "NewFeedback") return { agentId: d.args.agentId.toString(), client: d.args.clientAddress, value: Number(d.args.value), decimals: Number(d.args.valueDecimals), tag1: d.args.tag1 ?? "", index: String(d.args.feedbackIndex), ts: t };
    if (d.eventName === "FeedbackRevoked") return { agentId: d.args.agentId.toString(), client: d.args.clientAddress, value: 0, decimals: 0, tag1: "", index: String(d.args.feedbackIndex), ts: t, revoked: true };
  } catch {}
  return undefined;
}

// ---------------- Alchemy ----------------
export function alchemy(c: ChainCfg, key: string, ethUsd: number): Backend {
  const URL_ = `https://${c.alchemy}.g.alchemy.com/v2/${key}`;
  const turn = throttle(60);
  const pub = createPublicClient({ transport: http(URL_, { retryCount: 4 }) }) as PublicClient;
  async function rpc(method: string, params: any[], tries = 6): Promise<any> {
    for (let i = 0; ; i++) {
      await turn();
      try {
        const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
        const j: any = await r.json();
        if (j.result !== undefined) return j.result;
        if (i >= tries) throw new Error(`alchemy ${method}: ${JSON.stringify(j.error)}`);
      } catch (e) { if (i >= tries) throw e; }
      await sleep(700 * (i + 1));
    }
  }
  const transfers = async (p: Record<string, any>, maxPages = 1) => {
    const out: any[] = []; let pageKey: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const r = await rpc("alchemy_getAssetTransfers", [{ fromBlock: "0x0", toBlock: "latest", withMetadata: true, excludeZeroValue: true, maxCount: "0x3e8", ...p, ...(pageKey ? { pageKey } : {}) }]);
      out.push(...(r.transfers ?? []));
      pageKey = r.pageKey; if (!pageKey) break;
    }
    return out;
  };
  const tsOf = (t: any) => Math.floor(Date.parse(t.metadata?.blockTimestamp ?? "") / 1000) || nowS();
  const stableSet = new Set(Object.values(c.stables).map(lc));
  return {
    name: "alchemy",
    async payments(payee) {
      const [tok, eth] = await Promise.all([
        transfers({ toAddress: payee, category: ["erc20"], contractAddresses: Object.values(c.stables), order: "desc" }, 2),
        transfers({ toAddress: payee, category: ["external"], order: "desc" }, 1),
      ]);
      const out: Payment[] = [];
      for (const t of tok) if (stableSet.has(lc(t.rawContract?.address))) out.push({ from: t.from, to: t.to, ts: tsOf(t), txHash: t.hash, amount: Number(t.value ?? 0) });
      for (const t of eth) out.push({ from: t.from, to: t.to, ts: tsOf(t), txHash: t.hash, amount: Number(t.value ?? 0) * ethUsd });
      return out;
    },
    async walletInfo(address) {
      const cats = ["external", "erc20"];
      const [nonce, firstOut, firstIn, recentOut, recentIn] = await Promise.all([
        pub.getTransactionCount({ address: address as Hex }).catch(() => 0),
        transfers({ fromAddress: address, category: cats, order: "asc", maxCount: "0x1" }),
        transfers({ toAddress: address, category: ["external"], order: "asc", maxCount: "0x1" }),
        transfers({ fromAddress: address, category: cats, order: "desc", maxCount: "0x64" }),
        transfers({ toAddress: address, category: cats, order: "desc", maxCount: "0x64" }),
      ]);
      const firsts = [...firstOut, ...firstIn].map(tsOf);
      const cps = new Set<string>();
      for (const t of recentOut) if (t.to) cps.add(lc(t.to));
      for (const t of recentIn) if (t.from) cps.add(lc(t.from));
      cps.delete(lc(address));
      return { address, firstSeen: firsts.length ? Math.min(...firsts) : nowS(), txCount: Math.max(nonce, recentOut.length), counterparties: cps.size, fundingSource: firstIn[0]?.from };
    },
    async sourceInfo(address) {
      const out = await transfers({ fromAddress: address, category: ["external"], order: "desc", maxCount: "0xc8" });
      return { address, fundedFreshAt: out.map(tsOf) };
    },
    async feedback() {
      const logs: any[] = await rpc("eth_getLogs", [{ address: c.reputation, fromBlock: "0x0", toBlock: "latest" }]);
      const blocks = new Map<string, number>();
      const out: FeedbackLog[] = [];
      for (const l of logs) {
        if (!blocks.has(l.blockNumber)) blocks.set(l.blockNumber, Number((await rpc("eth_getBlockByNumber", [l.blockNumber, false])).timestamp));
        const f = decodeFb(l.topics, l.data, blocks.get(l.blockNumber)!);
        if (f) out.push(f);
      }
      return out;
    },
  };
}

export async function ethPrice(): Promise<number> {
  try {
    const r: any = await (await fetch("https://eth.blockscout.com/api/v2/stats", { headers: { "user-agent": "vouchpay-indexer" } })).json();
    const p = Number(r.coin_price); if (p > 100) return p;
  } catch {}
  return 3000;
}

export function backendFor(c: ChainCfg, ethUsd: number): Backend {
  const key = process.env.ALCHEMY_API_KEY;
  if (key && c.alchemy) return alchemy(c, key, ethUsd);
  if (c.blockscout) return blockscout(c, ethUsd);
  throw new Error(`${c.name}: needs ALCHEMY_API_KEY (no keyless data source)`);
}
