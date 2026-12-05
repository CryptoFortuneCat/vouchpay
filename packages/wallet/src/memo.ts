// Agent purchase justifications ("memos"), written on-chain by the agent wallet as a self-transaction whose calldata
// is "vouchpay-memo:v1:" + JSON. Immutable and auditable; read back through Blockscout.
import { toHex, hexToString, type Address, type Hex } from "viem";
import { wallet, acct, pub } from "./chain.js";

export interface Alternative { ens: string; credit?: number; canDo?: "full" | "partial" | "none"; note?: string }
/** Purchase memo — see docs/AGENT_MEMO_SPEC.md. */
export interface Memo {
  bloxTxId?: string;
  payee: string;
  payeeEns?: string;
  amountUsdc: number;
  task: string; // C: the outcome the owner wants (what the purchase accomplishes)
  service: string; // C: what exactly is bought from the payee
  purpose: string; // why the task matters now
  whyThisOne: string; // B: why this payee
  alternatives?: Alternative[]; // B: who else was considered and how much of the task each can do
  revision?: string; // if this revises a rejected request: what the owner said and what changed
  agentNote?: string; // A (optional): the agent's own reason for wanting a human to look (e.g. "price is high")
  /** @deprecated v1 field, read for old memos */
  compared?: { ens: string; score?: number; note?: string }[];
  score?: number; // on-chain credit at decision time
  at?: number;
}
const PREFIX = "vouchpay-memo:v1:";
const DPREFIX = "vouchpay-decision:v1:";
export interface Decision { bloxTxId: string; decision: "rejected"; note: string; by: string; signature: string; at: number }
export const rejectMessage = (txId: string, note: string) => `VouchPay: reject payment request #${txId}\nNote: ${note}`;

/** Record the owner's signed rejection on-chain (sent by the agent wallet; the owner's signature is embedded). */
export async function writeDecision(d: Decision): Promise<Hex> {
  const me = acct("AGENT_PRIVATE_KEY").address;
  const h = await wallet("AGENT_PRIVATE_KEY").sendTransaction({ to: me, data: toHex(DPREFIX + JSON.stringify(d)), value: 0n });
  await pub.waitForTransactionReceipt({ hash: h });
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
  if (cache && Date.now() - cache.at < 20_000) return cache;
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
  cache = { at: Date.now(), v: out, d: dec };
  return cache;
}
export const invalidateMemos = () => { cache = undefined; };
