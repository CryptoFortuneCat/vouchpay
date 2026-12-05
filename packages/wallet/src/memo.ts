// Agent purchase justifications ("memos"), written on-chain by the agent wallet as a self-transaction whose calldata
// is "vouchpay-memo:v1:" + JSON. Immutable and auditable; read back through Blockscout.
import { toHex, hexToString, type Address, type Hex } from "viem";
import { wallet, acct, pub } from "./chain.js";

/** Purchase request written by the agent — see docs/AGENT_MEMO_SPEC.md (a writing guide, not a form). */
export interface Memo {
  bloxTxId?: string;
  payee: string;
  payeeEns?: string;
  amountUsdc: number;
  reason: string; // one paragraph, the agent's case to its owner
  title?: string; // optional short label for the payment history
  score?: number; // on-chain credit at decision time (system)
  at?: number;
  /** legacy (v1 demo memos) */
  task?: string; service?: string; purpose?: string; whyThisOne?: string; agentNote?: string; revision?: string;
  alternatives?: { ens: string; credit?: number; canDo?: string; note?: string }[];
  compared?: { ens: string; score?: number; note?: string }[];
}
const PREFIX = "vouchpay-memo:v1:";
const DPREFIX = "vouchpay-decision:v1:";
export interface Decision { bloxTxId: string; decision: "rejected"; note: string; by: string; signature: string; at: number }
export const rejectMessage = (txId: string, note: string) => `VouchPay: reject payment request #${txId}\nNote: ${note}`;

/** Record the owner's signed rejection on-chain (sent by the agent wallet; the owner's signature is embedded). */
// Decisions written by this server instance, shown immediately while Blockscout catches up (~1 min indexing lag).
const recentDecisions = new Map<string, Decision & { decisionTx: string }>();
export async function writeDecision(d: Decision): Promise<Hex> {
  const me = acct("AGENT_PRIVATE_KEY").address;
  const h = await wallet("AGENT_PRIVATE_KEY").sendTransaction({ to: me, data: toHex(DPREFIX + JSON.stringify(d)), value: 0n });
  await pub.waitForTransactionReceipt({ hash: h });
  recentDecisions.set(d.bloxTxId, { ...d, decisionTx: h });
  return h;
}
const BS = process.env.BLOCKSCOUT_URL || "https://eth-sepolia.blockscout.com/api/v2";

export async function writeMemo(m: Memo): Promise<Hex> {
  const me = acct("AGENT_PRIVATE_KEY").address;
  const data = toHex(PREFIX + JSON.stringify({ ...m, at: m.at ?? Math.floor(Date.now() / 1000) }));
  const h = await wallet("AGENT_PRIVATE_KEY").sendTransaction({ to: me, data, value: 0n });
  await pub.waitForTransactionReceipt({ hash: h });
  return h;
}

let cache: { at: number; v: Map<string, Memo & { memoTx: string }>; d: Map<string, Decision & { decisionTx: string }> } | undefined;
/** All memos keyed by Bloxchain txId (latest wins). */
export async function readMemos(agent: Address, maxPages = 5) {
  return (await readAll(agent, maxPages)).v;
}
export async function readDecisions(agent: Address, maxPages = 5) {
  return (await readAll(agent, maxPages)).d;
}
async function readAll(agent: Address, maxPages: number) {
  if (cache && Date.now() - cache.at < 20_000) { for (const [k, v] of recentDecisions) if (!cache.d.has(k)) cache.d.set(k, v); return cache; }
  const out = new Map<string, Memo & { memoTx: string }>();
  const dec = new Map<string, Decision & { decisionTx: string }>();
  let q = "";
  for (let p = 0; p < maxPages; p++) {
    const r = await fetch(`${BS}/addresses/${agent}/transactions?filter=from${q ? "&" + q : ""}`, { headers: { accept: "application/json" } });
    if (!r.ok) break;
    const d = await r.json();
    for (const t of d.items ?? []) {
      if ((t.to?.hash ?? "").toLowerCase() !== agent.toLowerCase() || !t.raw_input) continue;
      try {
        const s = hexToString(t.raw_input as Hex);
        if (s.startsWith(DPREFIX)) { const dd = JSON.parse(s.slice(DPREFIX.length)) as Decision; if (!dec.has(dd.bloxTxId)) dec.set(dd.bloxTxId, { ...dd, decisionTx: t.hash }); continue; }
        if (!s.startsWith(PREFIX)) continue;
        const m = JSON.parse(s.slice(PREFIX.length)) as Memo;
        if (m.bloxTxId && !out.has(m.bloxTxId)) out.set(m.bloxTxId, { ...m, memoTx: t.hash });
      } catch {}
    }
    if (!d.next_page_params) break;
    q = new URLSearchParams(Object.entries(d.next_page_params).map(([k, v]) => [k, String(v)])).toString();
  }
  for (const [k, v] of recentDecisions) if (!dec.has(k)) dec.set(k, v);
  cache = { at: Date.now(), v: out, d: dec };
  return cache;
}
export const invalidateMemos = () => { cache = undefined; };
