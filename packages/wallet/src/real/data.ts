// Chain data for scoring real agents: payments (stablecoins + native), wallet profiles, funding fan-out, ERC-8004 feedback.
// Two interchangeable backends: Alchemy (needs ALCHEMY_API_KEY, covers Base) and Blockscout (no key).
import type { Payment, WalletInfo, SourceInfo } from "@vouchpay/scoring";
import { createPublicClient, http, fallback, decodeEventLog, type Hex, type PublicClient } from "viem";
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
  // public RPCs (e.g. mainnet.base.org) rate-limit hard; use the Alchemy node when we have a key
  const key = process.env.ALCHEMY_API_KEY;
  const url = key && c.alchemy ? `https://${c.alchemy}.g.alchemy.com/v2/${key}` : c.rpc;
  // falls back to the public RPC when the Alchemy free quota runs out
  return createPublicClient({ transport: url === c.rpc ? http(c.rpc, { batch: true, retryCount: 4 }) : fallback([http(url, { batch: true, retryCount: 1 }), http(c.rpc, { batch: true, retryCount: 4 })]) }) as PublicClient;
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

// ---------------- plain RPC (Infura) ----------------
// Events and current state only: feedback, stablecoin payments (Transfer logs), nonces. No wallet history, so wallet age is
// approximated from the nonce and funding sources are unknown (funding-cluster and fan-out checks are off). Native ETH
// payments are not visible without an indexer.
export function plainRpc(c: ChainCfg, url: string): Backend & { lighter: true } {
  const pub = createPublicClient({ transport: http(url, { retryCount: 5, retryDelay: 800 }) }) as PublicClient;
  const turn = throttle(80);
  const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as Hex;
  let head: bigint | undefined;
  /** getLogs over [from, to], splitting the range when the node refuses (too many results / too wide / timeout). */
  async function logs(filter: { address: Hex; topics?: (Hex | null)[] }, from: bigint, to: bigint, depth = 0): Promise<any[]> {
    await turn();
    try {
      return (await pub.request({ method: "eth_getLogs", params: [{ address: filter.address, topics: filter.topics as any, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }] } as any)) as any[];
    } catch (e) {
      if (to - from < 100n || depth > 24) throw e;
      const mid = (from + to) / 2n;
      return [...(await logs(filter, from, mid, depth + 1)), ...(await logs(filter, mid + 1n, to, depth + 1))];
    }
  }
  const blockTs = new Map<string, number>();
  const tsOf = async (bn: string) => {
    if (!blockTs.has(bn)) { await turn(); blockTs.set(bn, Number((await pub.getBlock({ blockNumber: BigInt(bn) })).timestamp)); }
    return blockTs.get(bn)!;
  };
  const tip = async () => (head ??= await pub.getBlockNumber());
  const pad = (a: string) => ("0x" + a.toLowerCase().replace(/^0x/, "").padStart(64, "0")) as Hex;
  const decimals = new Map<string, number>();
  const dec = async (t: Hex) => {
    if (!decimals.has(t)) decimals.set(t, Number(await pub.readContract({ address: t, abi: [{ type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] }], functionName: "decimals" }).catch(() => 6)));
    return decimals.get(t)!;
  };
  return {
    name: "rpc", lighter: true,
    async payments(payee) {
      const out: Payment[] = [];
      for (const token of Object.values(c.stables)) {
        const ls = await logs({ address: token, topics: [TRANSFER, null, pad(payee)] }, 0n, await tip()).catch(() => []);
        const d = await dec(token);
        for (const l of ls.slice(-200)) out.push({ from: "0x" + l.topics[1].slice(26), to: payee, txHash: l.transactionHash, ts: await tsOf(l.blockNumber), amount: Number(BigInt(l.data)) / 10 ** d });
      }
      return out;
    },
    async walletInfo(address) {
      await turn();
      const nonce = await pub.getTransactionCount({ address: address as Hex }).catch(() => 0);
      // no history: treat an active wallet as established, a wallet with no outgoing txs as fresh
      return { address, firstSeen: nowS() - Math.min(nonce, 90) * 86400, txCount: nonce, counterparties: Math.min(nonce, 20) };
    },
    async sourceInfo(address) { return { address, fundedFreshAt: [] }; },
    async feedback() {
      const head = await tip();
      // walk in fixed windows (Infura caps eth_getLogs at 10k blocks) from the registry's deploy block
      const ls: any[] = [];
      const STEP = 10_000n;
      for (let from = BigInt(c.deployBlock ?? 0); from <= head; from += STEP) {
        const to = from + STEP - 1n < head ? from + STEP - 1n : head;
        ls.push(...(await logs({ address: c.reputation }, from, to)));
        if ((from / STEP) % 200n === 0n) console.log(`  feedback logs: block ${from} / ${head}, ${ls.length} so far`);
      }
      // timestamps by linear interpolation between the first log's block and the head (L2s have a fixed block time)
      const out: FeedbackLog[] = [];
      if (!ls.length) return out;
      const b0 = BigInt(ls[0].blockNumber), t0 = await tsOf(ls[0].blockNumber), t1 = await tsOf(`0x${head.toString(16)}`);
      const per = head > b0 ? (t1 - t0) / Number(head - b0) : 0;
      for (const l of ls) { const f = decodeFb(l.topics, l.data, Math.round(t0 + per * Number(BigInt(l.blockNumber) - b0))); if (f) out.push(f); }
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
  const infura = process.env.INFURA_API_KEY && c.infura ? `https://${c.infura}.infura.io/v3/${process.env.INFURA_API_KEY}` : undefined;
  if (key && c.alchemy) {
    const a = alchemy(c, key, ethUsd);
    // Alchemy's free tier caps eth_getLogs at 10 blocks, so read feedback events through Infura when we have it
    if (infura && !c.blockscout) { const r = plainRpc(c, infura); return { ...a, feedback: () => r.feedback() }; }
    return a;
  }
  if (c.blockscout) return blockscout(c, ethUsd);
  if (infura) return plainRpc(c, infura);
  throw new Error(`${c.name}: needs ALCHEMY_API_KEY or INFURA_API_KEY (no keyless data source)`);
}
