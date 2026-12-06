import { config as defaultConfig, type Config } from "./config.js";
import type { ExclusionReason, Address, Breakdown, Decision, PayerBreakdown, ScoreInput, ScoreResult, WalletInfo, SourceInfo } from "./types.js";

const lc = (a?: string) => (a ?? "").toLowerCase();
const sat = (x: number, full: number) => Math.max(0, Math.min(1, x / full));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Rule 4 helper: did this source fund >= FANOUT_MIN fresh wallets within any FANOUT_WINDOW? */
export function isFanOut(src: SourceInfo | undefined, cfg: Config = defaultConfig): boolean {
  if (!src) return false;
  const t = [...src.fundedFreshAt].sort((a, b) => a - b);
  for (let i = 0, j = 0; j < t.length; j++) {
    while (t[j] - t[i] > cfg.FANOUT_WINDOW) i++;
    if (j - i + 1 >= cfg.FANOUT_MIN) return true;
  }
  return false;
}

/** Rule 3: payer reputation in [0, 1]. */
export function payerRep(w: WalletInfo | undefined, now: number, cfg: Config = defaultConfig): number {
  if (!w) return 0;
  const seed = new Set(cfg.SEED_TRUSTED.map(lc));
  if (seed.has(lc(w.address))) return 1;
  const r = cfg.rep;
  let rep =
    r.W_AGE * sat(now - w.firstSeen, r.AGE_FULL) +
    r.W_TX * sat(w.txCount, r.TX_FULL) +
    r.W_CP * sat(w.counterparties, r.CP_FULL) +
    (w.paidHighScore ? r.W_PAID_GOOD : 0) +
    (w.identitySince !== undefined && now - w.identitySince >= r.IDENTITY_MIN_AGE ? r.W_IDENTITY : 0);
  if (w.fundingSource && seed.has(lc(w.fundingSource))) rep += r.SEED_FUNDED_BONUS;
  return clamp01(rep);
}

export function decide(score: number, amount: number, limit: number, registered = true, cfg: Config = defaultConfig): Decision {
  if (!registered || score < cfg.PENDING_MIN) return "reject";
  if (score >= cfg.ALLOW_MIN && amount <= limit) return "allow";
  return "pending";
}

export function score(input: ScoreInput, cfg: Config = defaultConfig): ScoreResult {
  const payee = lc(input.payee);
  const payeeSrc = lc(input.payeeFundingSource);
  const payeeOwner = lc(input.payeeOwner);
  const seed = new Set(cfg.SEED_TRUSTED.map(lc));
  const wallets = new Map(Object.values(input.wallets).map((w) => [lc(w.address), w]));
  const sources = new Map(Object.values(input.sources).map((s) => [lc(s.address), s]));
  const related = new Set((input.related ?? []).map(lc).filter((a) => a && a !== payee));
  /** Reputation of a wallet as a payer / reviewer, after the funding checks (rule 3 + 4). */
  const weigh = (addr: Address) => {
    const w = wallets.get(addr);
    let rep = payerRep(w, input.now, cfg);
    const flags: ExclusionReason[] = [];
    const src = lc(w?.fundingSource);
    const fan = !!src && !seed.has(src) && isFanOut(sources.get(src), cfg);
    if (fan) { flags.push("fan-out-source"); rep *= cfg.FANOUT_REP_MULT; }
    if (src && ((payeeSrc && src === payeeSrc) || src === payee || (payeeOwner && src === payeeOwner) || related.has(src))) { flags.push("self-funded"); rep = 0; }
    return { rep, flags, src, fan };
  };

  // group payments to this payee by payer (rule 2), ignore self-payments
  const byPayer = new Map<Address, typeof input.payments>();
  for (const p of input.payments) {
    if (lc(p.to) !== payee || lc(p.from) === payee) continue;
    const k = lc(p.from);
    byPayer.set(k, [...(byPayer.get(k) ?? []), p]);
  }

  const payers: PayerBreakdown[] = [];
  const amounts = new Map<Address, { counted: number; decayed: number }>();
  const fanOutSources = new Set<Address>();
  let nPayments = 0, nDust = 0;
  for (const [payer, ps] of byPayer) {
    nPayments += ps.length;
    const counted = ps.filter((p) => p.amount >= cfg.MIN_AMOUNT); // rule 1
    const dust = ps.length - counted.length;
    nDust += dust;
    const total = ps.reduce((s, p) => s + p.amount, 0);
    const countedTotal = counted.reduce((s, p) => s + p.amount, 0);
    // rule 1 + 2: one log over the payer's merged above-threshold total (diminishing per payer)
    const amountScore = countedTotal > 0 ? Math.log(1 + countedTotal / cfg.MIN_AMOUNT) : 0;
    // rule 5: amount-weighted exponential decay of the counted payments
    const decay = countedTotal > 0
      ? counted.reduce((s, p) => s + p.amount * Math.exp(-Math.max(0, input.now - p.ts) / cfg.HALF_LIFE), 0) / countedTotal
      : 0;
    // rule 3 + 4 (one hop up the funding chain); same-owner payments count for nothing
    let { rep, flags, src, fan } = weigh(payer);
    if (fan) fanOutSources.add(src);
    if (related.has(payer) || payer === payeeOwner) { flags = [...flags, "same-owner"]; rep = 0; }
    if (counted.length === 0) flags.push("dust-only");
    amounts.set(payer, { counted: countedTotal, decayed: decay * countedTotal });
    payers.push({
      payer, payments: ps.length, dustPayments: dust, total: r3(total), amountScore: r3(amountScore),
      decay: r3(decay), rep: r3(rep), contribution: amountScore * decay * rep, flags,
    });
  }

  // customers, not wallets: payers that are really one customer are merged before counting evidence and breadth
  //   (a) one payer funded another, or both were funded by the same wallet (hubs/exchanges are stripped upstream)
  //   (b) lockstep: >= LOCKSTEP_MIN wallets paying inside the same LOCKSTEP_WINDOW (a batch run by one operator)
  const goodList = payers.filter((p) => p.contribution > 0 && !p.flags.some((f) => f === "self-funded" || f === "fan-out-source" || f === "same-owner"));
  const parent = new Map(goodList.map((p) => [p.payer, p.payer] as [Address, Address]));
  const find = (a: Address): Address => { let r = a; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(a, r); return r; };
  const union = (a: Address, b: Address) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const payerSrc = new Map<Address, Address>();
  let fundingMerged = 0;
  for (const p of goodList) {
    const src = lc(wallets.get(p.payer)?.fundingSource);
    if (!src) continue;
    if (parent.has(src) && find(src) !== find(p.payer)) { union(p.payer, src); fundingMerged++; }
    const first = payerSrc.get(src);
    if (first && find(first) !== find(p.payer)) { union(p.payer, first); fundingMerged++; } else if (!first) payerSrc.set(src, p.payer);
  }
  const windows = new Map<number, Set<Address>>();
  for (const p of input.payments) {
    const k = lc(p.from);
    if (!parent.has(k) || p.amount < cfg.MIN_AMOUNT || lc(p.to) !== payee) continue;
    const w = Math.floor(p.ts / cfg.LOCKSTEP_WINDOW);
    windows.set(w, (windows.get(w) ?? new Set()).add(k));
  }
  // a wallet is part of a batch only if most of its money arrived inside batch windows (a real customer can coincide once)
  const batchWindows = new Set([...windows].filter(([, set]) => set.size >= cfg.LOCKSTEP_MIN).map(([w]) => w));
  const inBatch = new Map<Address, number>();
  for (const p of input.payments) {
    const k = lc(p.from);
    if (!parent.has(k) || p.amount < cfg.MIN_AMOUNT || lc(p.to) !== payee) continue;
    if (batchWindows.has(Math.floor(p.ts / cfg.LOCKSTEP_WINDOW))) inBatch.set(k, (inBatch.get(k) ?? 0) + p.amount);
  }
  const lockstep = new Set([...inBatch].filter(([a, x]) => x >= 0.5 * amounts.get(a)!.counted).map(([a]) => a));
  for (const w of batchWindows) {
    const xs = [...windows.get(w)!].filter((a) => lockstep.has(a));
    for (const a of xs) union(a, xs[0]);
  }
  const groups = new Map<Address, PayerBreakdown[]>();
  for (const p of goodList) { const r = find(p.payer); groups.set(r, [...(groups.get(r) ?? []), p]); }
  const customerEvidence = [...groups.values()].map((ms) => {
    const counted = ms.reduce((s, m) => s + amounts.get(m.payer)!.counted, 0);
    const decayed = ms.reduce((s, m) => s + amounts.get(m.payer)!.decayed, 0);
    return counted > 0 ? Math.log(1 + counted / cfg.MIN_AMOUNT) * (decayed / counted) * Math.max(...ms.map((m) => m.rep)) : 0;
  });
  const totalEvidence = customerEvidence.reduce((s, c) => s + c, 0);
  // effective number of customers (inverse Herfindahl over evidence): one big customer + two tiny ones is ~1.5, not 3
  const sq = customerEvidence.reduce((s, c) => s + c * c, 0);
  const effectiveCustomers = sq > 0 ? (totalEvidence * totalEvidence) / sq : 0;
  // same-owner payers are ignored (no evidence, no penalty) — running several agents is not suspicious by itself
  const independent = payers.filter((p) => !p.flags.includes("same-owner"));
  // dust-only payers are ignored but not penalised: on mainnet they are mostly address-poisoning spam the agent can't stop
  const flagged = independent.filter((p) => p.flags.includes("self-funded") || p.flags.includes("fan-out-source")).length;
  const flaggedShare = independent.length ? flagged / independent.length : 0;
  const base = input.registered ? cfg.BASE_REGISTERED : 0;
  // breadth: one big customer is not a track record — full evidence needs DIVERSITY_FULL independent paying customers
  const goodPayers = goodList.length;
  const diversity = Math.min(1, effectiveCustomers / cfg.DIVERSITY_FULL);
  const attrW = input.attribution === "platform" ? 0 : input.attribution === "owner-wallet" ? cfg.OWNER_WALLET_WEIGHT : input.attribution === "personal-wallet" ? cfg.PERSONAL_WALLET_WEIGHT : 1;
  const evidence = cfg.EVIDENCE_MAX * (1 - Math.exp(-totalEvidence / cfg.EVIDENCE_K)) * diversity * attrW;
  // one or two self-funded transfers are usually the owner topping up the agent: ignored, not punished
  const sybilPenalty = flagged >= cfg.SYBIL_MIN_FLAGGED && attrW > 0 ? cfg.SYBIL_PENALTY * flaggedShare * Math.min(1, flagged / cfg.SYBIL_FULL_FLAGGED) : 0;
  // rule 6: reviews — one vote per reviewer wallet, weighted by its reputation; farm detection
  const rv = input.reviews ?? [];
  const byReviewer = new Map<Address, number[]>();
  let sameOwnerReviews = 0;
  for (const r of rv) {
    const k = lc(r.from);
    if (k === payee || k === payeeOwner || related.has(k)) { sameOwnerReviews++; continue; }
    byReviewer.set(k, [...(byReviewer.get(k) ?? []), Math.max(0, Math.min(100, r.value))]);
  }
  const paidBy = new Set(payers.filter((p) => p.amountScore > 0 && p.rep > 0).map((p) => p.payer));
  const breadth = new Map(Object.entries(input.reviewerBreadth ?? {}).map(([k, v]) => [lc(k), v]));
  // reviewers funded by the same wallet are one entity: CLUSTER_MIN+ of them share a single vote
  const bySrc = new Map<string, Address[]>();
  for (const who of byReviewer.keys()) { const src = lc(wallets.get(who)?.fundingSource); if (src) bySrc.set(src, [...(bySrc.get(src) ?? []), who]); }
  const clusterOf = new Map<Address, number>();
  let clusters = 0;
  for (const [, ws] of bySrc) if (ws.length >= cfg.CLUSTER_MIN) { clusters++; for (const w of ws) clusterOf.set(w, ws.length); }
  // two hops: a reviewer funded by the agent's own wallets, or by a wallet the agent funded, is the owner's sock puppet
  const ownerish = (a: string) => !!a && (a === payee || a === payeeOwner || related.has(a) || (!!payeeSrc && a === payeeSrc));
  const ownerFunded = (who: Address) => { const s1 = lc(wallets.get(who)?.fundingSource); return ownerish(s1) || ownerish(lc(wallets.get(s1)?.fundingSource)); };
  let wSum = 0, wVal = 0, fresh = 0, paidReviewers = 0, dedicatedReviews = 0, clusteredReviews = 0, ownerFundedReviews = 0, ownerFundedReviewers = 0;
  for (const [who, vals] of byReviewer) {
    let { rep, flags: rf } = weigh(who);
    if (ownerFunded(who)) { rep = 0; rf = [...rf, "self-funded"]; ownerFundedReviews += vals.length; ownerFundedReviewers++; }
    const g = clusterOf.get(who);
    if (g) { rep /= g; clusteredReviews += vals.length; }
    if (rep < cfg.FRESH_REP) fresh++;
    const br = breadth.get(who);
    // a reviewer is "dedicated" (possible sock puppet) if it is fresh, shares funding with the agent, or only reviews this agent
    if (rep < cfg.FRESH_REP || rf.length > 0 || (br !== undefined && br <= cfg.DEDICATED_BREADTH)) dedicatedReviews += vals.length;
    if (paidBy.has(who)) { rep = Math.min(1, rep + cfg.PAID_REVIEWER_BONUS); paidReviewers++; }
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    wSum += rep; wVal += rep * avg;
  }
  const strength = 1 - Math.exp(-wSum / cfg.REVIEW_K);
  const sentiment = wSum > 0 ? wVal / wSum / 100 : 0.5;
  const reviewPoints = input.registered ? cfg.REVIEW_MAX * strength * (2 * sentiment - 1) : 0;
  const nReviews = rv.length - sameOwnerReviews;
  const perReviewer = byReviewer.size ? nReviews / byReviewer.size : 0;
  const dedicatedShare = nReviews ? dedicatedReviews / nReviews : 0;
  // volume alone is not farming (one validator may post hundreds of checks); it must come from dedicated wallets
  const farmedVolume = nReviews >= cfg.FARM_MIN_REVIEWS && perReviewer >= cfg.FARM_RATIO && dedicatedShare >= cfg.FARM_DEDICATED_SHARE;
  const clusteredShare = nReviews ? clusteredReviews / nReviews : 0;
  const farmedCluster = nReviews >= cfg.FARM_MIN_REVIEWS && clusteredShare >= cfg.FARM_DEDICATED_SHARE;
  const farmedOwner = nReviews >= cfg.FARM_MIN_REVIEWS && ownerFundedReviews >= 0.3 * nReviews;
  const farmed = farmedVolume || farmedCluster || farmedOwner;
  const farmPenalty = farmedOwner ? cfg.FARM_PENALTY : Math.max(farmedVolume ? cfg.FARM_PENALTY * clamp01(perReviewer / (2 * cfg.FARM_RATIO)) : 0, farmedCluster ? cfg.FARM_PENALTY * clusteredShare : 0);

  const raw = input.registered ? base + evidence - sybilPenalty + reviewPoints - farmPenalty : 0;
  const final = Math.round(Math.max(0, Math.min(100, raw)));

  const repOf = payers.map((p) => p.rep);
  const counted = payers.filter((p) => p.amountScore > 0);
  const avgDecay = counted.length ? counted.reduce((s, p) => s + p.decay, 0) / counted.length : 0;
  const selfFunded = payers.filter((p) => p.flags.includes("self-funded")).map((p) => p.payer);
  const fanOutFunded = payers.filter((p) => p.flags.includes("fan-out-source")).map((p) => p.payer);
  const avgRep = repOf.length ? repOf.reduce((a, b) => a + b, 0) / repOf.length : 0;
  const breakdown: Breakdown = {
    rule1_amount: {
      dustPayments: nDust, dustShare: r3(nPayments ? nDust / nPayments : 0),
      note: `${nDust}/${nPayments} payments below MIN_AMOUNT ${cfg.MIN_AMOUNT} scored 0`,
    },
    rule2_distinctPayers: {
      payments: nPayments, distinctPayers: payers.length,
      note: `${nPayments} payments merged into ${payers.length} distinct payers (log of each payer's total)`,
    },
    rule3_payerRep: {
      avgRep: r3(avgRep), seedPayers: payers.filter((p) => seed.has(p.payer)).length,
      note: `average payer reputation ${r3(avgRep)} (0 = fresh wallet, 1 = trusted)`,
    },
    rule4_funding: {
      selfFunded, fanOutFunded, fanOutSources: [...fanOutSources],
      note: `${selfFunded.length} payers share the payee's funding source (excluded); ${fanOutFunded.length} funded by fan-out source(s) ${[...fanOutSources].join(", ") || "-"} (down-weighted)`,
    },
    rule5_decay: { avgDecay: r3(avgDecay), note: `average time-decay weight ${r3(avgDecay)} (half-life ${cfg.HALF_LIFE / 86400}d)` },
    customers: { payers: goodPayers, customers: groups.size, effective: r3(effectiveCustomers), fundingMerged, lockstepPayers: lockstep.size },
    rule6_reviews: {
      ownerFundedReviews, ownerFundedReviewers,
      reviews: rv.length, reviewers: byReviewer.size, countedReviewers: byReviewer.size - fresh, sameOwnerReviews, freshReviewers: fresh,
      paidReviewers, dedicatedShare: r3(dedicatedShare), clusters, clusteredReviews, farmedBy: farmedVolume ? "volume" : farmedCluster ? "cluster" : undefined, weight: r3(wSum), sentiment: r3(sentiment), reviewsPerReviewer: r3(perReviewer), farmed,
      note: `${rv.length} reviews from ${byReviewer.size} wallets (${fresh} fresh, ${paidReviewers} also paid, ${sameOwnerReviews} from the same owner ignored); weighted sentiment ${Math.round(sentiment * 100)}/100${clusters ? `; ${clusteredReviews} reviews from ${clusters} funding cluster(s)` : ""}${farmed ? `; looks farmed (${farmedVolume ? "volume" : "cluster"})` : ""}`,
    },
    points: { base, rawEvidence: r3(totalEvidence), evidence: r3(evidence), sybilPenalty: r3(sybilPenalty), reviews: r3(reviewPoints), farmPenalty: r3(farmPenalty) },
    payers: payers.sort((a, b) => b.contribution - a.contribution).map((p) => ({ ...p, contribution: r3(p.contribution) })),
    rawFeedback: input.rawFeedback,
    ownerAgentCount: input.ownerAgentCount,
    attribution: input.attribution,
  };
  return { payee: input.payee, score: final, breakdown };
}
