// Agent purchase justifications ("memos"), written on-chain by the agent wallet as a self-transaction whose calldata
// is "vouchpay-memo:v1:" + JSON. Immutable and auditable; read back through Blockscout.
import { toHex, hexToString, type Address, type Hex } from "viem";
import { wallet, acct, pub } from "./chain.js";

export interface Memo {
  bloxTxId?: string;
  payee: string;
  payeeEns?: string;
  amountUsdc: number;
  service: string; // what is being bought
  purpose: string; // why the agent needs it
  compared?: { ens: string; score?: number; note?: string }[];
  whyThisOne: string; // why this payee was chosen
  score?: number; // payee score at decision time
  at?: number;
}
const PREFIX = "vouchpay-memo:v1:";
const BS = process.env.BLOCKSCOUT_URL || "https://eth-sepolia.blockscout.com/api/v2";

export async function writeMemo(m: Memo): Promise<Hex> {
  const me = acct("AGENT_PRIVATE_KEY").address;
  const data = toHex(PREFIX + JSON.stringify({ ...m, at: m.at ?? Math.floor(Date.now() / 1000) }));
  const h = await wallet("AGENT_PRIVATE_KEY").sendTransaction({ to: me, data, value: 0n });
  await pub.waitForTransactionReceipt({ hash: h });
  return h;
}

let cache: { at: number; v: Map<string, Memo & { memoTx: string }> } | undefined;
/** All memos keyed by Bloxchain txId (latest wins). */
export async function readMemos(agent: Address, maxPages = 5) {
  if (cache && Date.now() - cache.at < 20_000) return cache.v;
  const out = new Map<string, Memo & { memoTx: string }>();
  let q = "";
  for (let p = 0; p < maxPages; p++) {
    const r = await fetch(`${BS}/addresses/${agent}/transactions?filter=from${q ? "&" + q : ""}`, { headers: { accept: "application/json" } });
    if (!r.ok) break;
    const d = await r.json();
    for (const t of d.items ?? []) {
      if ((t.to?.hash ?? "").toLowerCase() !== agent.toLowerCase() || !t.raw_input) continue;
      try {
        const s = hexToString(t.raw_input as Hex);
        if (!s.startsWith(PREFIX)) continue;
        const m = JSON.parse(s.slice(PREFIX.length)) as Memo;
        if (m.bloxTxId && !out.has(m.bloxTxId)) out.set(m.bloxTxId, { ...m, memoTx: t.hash });
      } catch {}
    }
    if (!d.next_page_params) break;
    q = new URLSearchParams(Object.entries(d.next_page_params).map(([k, v]) => [k, String(v)])).toString();
  }
  cache = { at: Date.now(), v: out };
  return out;
}
export const invalidateMemos = () => { cache = undefined; };
