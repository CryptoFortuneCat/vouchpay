import "server-only";
import { score, decide, config } from "@trustpay/scoring";
import { buildScoreInput } from "@trustpay/wallet/src/indexer";
import { deployment } from "@trustpay/wallet/src/deployment";
import { pub } from "@trustpay/wallet/src/chain";
import type { Address } from "viem";

export const AGENTS = ["good", "fresh", "sybil"] as const;
export type AgentKey = (typeof AGENTS)[number];
export const scoringConfig = { ...config, SEED_TRUSTED: (deployment.seedTrusted ?? []).map((a: string) => a.toLowerCase()) };

const cache = new Map<string, { at: number; v: any }>();
export async function liveScore(k: AgentKey) {
  const c = cache.get(k);
  if (c && Date.now() - c.at < 10 * 60_000) return c.v;
  const a = deployment.agents[k];
  const input = await buildScoreInput(BigInt(a.agentId), { payee: a.wallet });
  const result = score(input, scoringConfig);
  const v = { key: k, agentId: a.agentId, payee: input.payee, score: result.score, decision: decide(result.score, 1, 10, input.registered), breakdown: result.breakdown, at: input.now };
  cache.set(k, { at: Date.now(), v });
  return v;
}

const GUARD = [
  { type: "function", name: "check", stateMutability: "view", inputs: [{ name: "payee", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ name: "decision", type: "uint8" }, { name: "score", type: "uint8" }] },
] as const;
export async function onChainCheck(payee: Address, amount: bigint) {
  const [decision, s] = await pub.readContract({ address: deployment.creditGuard, abi: GUARD, functionName: "check", args: [payee, amount] });
  return { decision: (["allow", "pending", "reject"] as const)[decision], score: s };
}
