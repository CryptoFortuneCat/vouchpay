import type { ScoreResult } from "./types.js";

const usd = (x: number) => (x >= 1000 ? `$${Math.round(x / 100) / 10}k` : `$${Math.round(x)}`);

/** Plain-English reasons, most important first. Written for agents and humans, not for engineers. */
export function explain(r: ScoreResult): { headline: string; reasons: string[] } {
  const b = r.breakdown;
  const pts = b.points;
  const rv = b.rule6_reviews;
  const reasons: string[] = [];
  const indep = b.payers.filter((p) => !p.flags.includes("same-owner"));
  const good = indep.filter((p) => p.flags.length === 0 && p.amountScore > 0);
  const paid = good.reduce((s, p) => s + p.total, 0);
  const flagged = indep.filter((p) => p.flags.some((f) => f === "self-funded" || f === "fan-out-source"));
  const dust = indep.filter((p) => p.flags.length === 1 && p.flags[0] === "dust-only");

  const platform = b.attribution === "platform";
  if (platform) reasons.push(`no dedicated agent wallet, and the owner's wallet serves ${b.ownerAgentCount} agents: its income can't be attributed to this one, so payments are not counted`);
  else if (good.length) reasons.push(`${usd(paid)} paid by ${good.length} independent ${good.length === 1 ? "customer" : "customers"}${b.attribution === "owner-wallet" ? " to the owner's wallet (no dedicated agent wallet, counted at 60%)" : ""}`);
  if (platform) {}
  else if (flagged.length >= 3) reasons.push(`${flagged.length} payers look like the agent's own wallets (shared funding source): payments ignored and penalised`);
  else if (flagged.length) reasons.push(`${flagged.length} ${flagged.length === 1 ? "transfer looks" : "transfers look"} like the owner topping up the agent: ignored`);
  if (dust.length >= 5) reasons.push(`${dust.length} senders of dust amounts ignored (often address-poisoning spam), no penalty`);
  if (rv?.farmed && rv.farmedBy === "cluster") reasons.push(`${rv.clusteredReviews} of ${rv.reviews} reviews come from wallets funded by the same ${rv.clusters === 1 ? "wallet" : `${rv.clusters} wallets`}: likely farmed`);
  else if (rv?.farmed) reasons.push(`${rv.reviews} reviews from only ${rv.reviewers} wallets: likely farmed`);
  else if (rv && rv.reviewers > 0) {
    if (rv.freshReviewers > 0 && rv.freshReviewers >= rv.reviewers * 0.6) reasons.push(`${rv.freshReviewers} of ${rv.reviewers} reviewers are brand-new wallets, so reviews carry little weight`);
    else if (rv.weight > 0.5) reasons.push(`${rv.reviewers} credible ${rv.reviewers === 1 ? "reviewer" : "reviewers"}, average ${Math.round(rv.sentiment * 100)}/100${rv.paidReviewers ? ` (${rv.paidReviewers} also paid)` : ""}`);
  }
  if (rv && !rv.farmed && rv.clusters) reasons.push(`${rv.clusteredReviews} reviews from wallets funded by the same source count as one vote`);
  if (rv?.sameOwnerReviews) reasons.push(`${rv.sameOwnerReviews} reviews from the owner's own wallets, ignored`);
  if ((b.ownerAgentCount ?? 0) > 1) reasons.push(`same owner runs ${b.ownerAgentCount} agents (treated as one, no penalty)`);
  if (!platform && !good.length && !(rv && rv.weight > 0.5)) reasons.push("no paid history from independent customers yet");

  let headline: string;
  if (rv?.farmed && good.length >= 3 && !platform) headline = "Real customers, but farmed reviews";
  else if (rv?.farmed) headline = "Reviews look farmed";
  else if (flagged.length >= 3 && flagged.length >= indep.length / 2) headline = "Payments look self-generated";
  else if (!platform && (good.length >= 3 || pts.evidence >= 20) && r.score >= 60) headline = "Proven by paying customers";
  else if ((!platform && good.length) || pts.reviews > 5) headline = "Some real evidence";
  else headline = "Not enough data (neutral)";
  return { headline, reasons };
}
