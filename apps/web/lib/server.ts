import "server-only";
import { score, decide, config } from "@vouchpay/scoring";
import { buildScoreInput } from "@vouchpay/wallet/src/indexer";
import { deployment } from "@vouchpay/wallet/src/deployment";
import { ensAddress, ensip25Verified } from "@vouchpay/wallet/src/resolve";
import { pub } from "@vouchpay/wallet/src/chain";
import type { Address } from "viem";

export const AGENTS = ["good", "fresh", "sybil"] as const;
export type AgentKey = (typeof AGENTS)[number];
export const scoringConfig = { ...config, SEED_TRUSTED: (deployment.seedTrusted ?? []).map((a: string) => a.toLowerCase()) };
const d = deployment as any;

/** Resolve "good" | "good.vouchpay.eth" | any ENS name → { ens, address, agentId? } */
export async function resolveTarget(q: string): Promise<{ key?: AgentKey; ens?: string; address?: Address; agentId?: string }> {
  const k = AGENTS.find((a) => a === q || d.ens?.subnames?.[a] === q.toLowerCase());
  const ens = k ? d.ens?.subnames?.[k] : q.includes(".") ? q.toLowerCase() : undefined;
  let address: Address | undefined = ens ? await ensAddress(ens).catch(() => undefined) : undefined;
  if (!address && k) address = d.agents[k].wallet;
  const known = AGENTS.find((a) => address && d.agents[a].wallet.toLowerCase() === address.toLowerCase());
  return { key: k ?? known, ens, address, agentId: known ? d.agents[known].agentId : undefined };
}

const cache = new Map<string, { at: number; v: any }>();
export async function liveScore(q: string) {
  const c = cache.get(q);
  if (c && Date.now() - c.at < 10 * 60_000) return c.v;
  const t = await resolveTarget(q);
  const input = await buildScoreInput(t.agentId ? BigInt(t.agentId) : undefined, { payee: t.address });
  const result = score(input, scoringConfig);
  const ensip25 = t.ens && t.agentId ? await ensip25Verified(t.ens, t.agentId).catch(() => false) : false;
  const onChain = input.payee && input.payee !== "0x0" ? await onChainCheck(input.payee as Address, 1n).catch(() => null) : null;
  const v = { key: t.key, ens: t.ens, agentId: t.agentId, payee: input.payee, score: result.score, onChainScore: onChain?.score, onChainDecision: onChain?.decision, decision: decide(result.score, 1, 10, input.registered), ensip25, breakdown: result.breakdown, at: input.now };
  cache.set(q, { at: Date.now(), v });
  return v;
}

const GUARD = [
  { type: "function", name: "check", stateMutability: "view", inputs: [{ name: "payee", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ name: "decision", type: "uint8" }, { name: "score", type: "uint8" }] },
] as const;
export async function onChainCheck(payee: Address, amount: bigint) {
  const [decision, s] = await pub.readContract({ address: deployment.creditGuard, abi: GUARD, functionName: "check", args: [payee, amount] });
  return { decision: (["allow", "pending", "reject"] as const)[decision], score: s };
}
