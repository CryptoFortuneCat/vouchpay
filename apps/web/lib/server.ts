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

export const riskOf = (s?: number) => (s == null ? "unknown" : s >= 70 ? "low" : s >= 40 ? "medium" : "high");

/** System-written explanation of why a payment was held / blocked (A), from the payee's live breakdown. */
export async function explainDecision(q: string, amount: number, onChainScore: number | undefined, limit: number) {
  const live = await liveScore(q).catch(() => null);
  const b = live?.breakdown;
  const reasons: string[] = [];
  const s = onChainScore ?? live?.score;
  if (s != null && s >= 70 && amount > limit) reasons.push(`The amount (${amount} USDC) is above your auto-pay limit of ${limit} USDC.`);
  if (s != null && s < 70) {
    reasons.push(s >= 40 ? `Credit ${s}/100 is below the auto-pay standard of 70.` : `Credit ${s}/100 is below 40, the minimum VouchPay will pay at all.`);
    if (b) {
      const payers = b.rule2_distinctPayers?.distinctPayers ?? 0, pays = b.rule2_distinctPayers?.payments ?? 0;
      const flagged = new Set([...(b.rule4_funding?.selfFunded ?? []), ...(b.rule4_funding?.fanOutFunded ?? [])]).size;
      const rf = b.rawFeedback ?? { count: 0, avg: 0 };
      if (flagged > 0) reasons.push(`${flagged} of its ${payers} payers were funded by the agent's own money source or a wallet farm — likely fake customers.`);
      if (b.rule1_amount?.dustPayments > 0 && b.rule1_amount.dustShare > 0.5) reasons.push(`${b.rule1_amount.dustPayments} of ${pays} payments are dust (below 1 USDC) and count for nothing.`);
      if (!flagged && payers < 5) reasons.push(`It is new: only ${payers} paying customer${payers === 1 ? "" : "s"} and ${pays} payment${pays === 1 ? "" : "s"} on record${rf.count ? `, ${rf.count} review${rf.count === 1 ? "" : "s"}` : ", no reviews yet"}.`);
      else if (!flagged && (b.rule3_payerRep?.avgRep ?? 1) < 0.3) reasons.push(`Its customers are mostly new wallets (average payer reputation ${b.rule3_payerRep.avgRep}).`);
      if (rf.count >= 20 && s < 40) reasons.push(`It shows ${rf.count} reviews averaging ${rf.avg}/100, but VouchPay only trusts reviews backed by real payments.`);
    }
  }
  return { onChainScore: s, liveScore: live?.score, risk: riskOf(s), reasons, fact: b ? factLine(b, s, amount, limit) : reasons.join(' '), rawFeedback: b?.rawFeedback, trustNote: b ? trustNote(b) : undefined };
}

/** Why public reviews are (not) trusted, in one line. */
export function trustNote(b: any) {
  const rf = b.rawFeedback ?? { count: 0 };
  if (!rf.count) return "";
  const flagged = new Set([...(b.rule4_funding?.selfFunded ?? []), ...(b.rule4_funding?.fanOutFunded ?? [])]).size;
  if (flagged) return `not trusted: ${flagged} of ${b.rule2_distinctPayers?.distinctPayers} payers were funded from the agent's own source or a wallet farm`;
  if (b.rule1_amount?.dustShare > 0.5) return "not trusted: most backing payments are dust";
  if ((b.rule3_payerRep?.avgRep ?? 1) < 0.1) return "weak: reviewers are brand-new wallets";
  return "backed by real payments";
}

/** One factual line (computed, not written by the agent) shown next to the agent's reason. */
export function factLine(b: any, s: number | undefined, amount: number, limit: number) {
  const payers = b.rule2_distinctPayers?.distinctPayers ?? 0, pays = b.rule2_distinctPayers?.payments ?? 0;
  const flagged = new Set([...(b.rule4_funding?.selfFunded ?? []), ...(b.rule4_funding?.fanOutFunded ?? [])]).size;
  const rf = b.rawFeedback ?? { count: 0, avg: 0 };
  const parts: string[] = [];
  if (flagged) parts.push(`${rf.count} reviews, but ${flagged} of ${payers} payers were funded by the agent itself or a wallet farm`);
  else if (payers < 5) parts.push(`new vendor — ${payers} paying customer${payers === 1 ? "" : "s"}, ${rf.count ? `${rf.count} review${rf.count === 1 ? "" : "s"}` : "no reviews yet"}`);
  else parts.push(`${payers} paying customers, ${pays} payments${rf.count ? `, ${rf.count} reviews (avg ${rf.avg})` : ""}`);
  if (s != null && s >= 70 && amount > limit) parts.push(`amount is above your ${limit} USDC auto-pay limit`);
  return parts.join("; ");
}
