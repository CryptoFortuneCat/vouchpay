import { config as defaultConfig, type Config } from "./config.js";
import type { Address, Breakdown, Decision, PayerBreakdown, ScoreInput, ScoreResult, WalletInfo, SourceInfo } from "./types.js";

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

  // group payments to this payee by payer (rule 2), ignore self-payments
  const byPayer = new Map<Address, typeof input.payments>();
  for (const p of input.payments) {
    if (lc(p.to) !== payee || lc(p.from) === payee) continue;
    const k = lc(p.from);
    byPayer.set(k, [...(byPayer.get(k) ?? []), p]);
  }

  const payers: PayerBreakdown[] = [];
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
    const w = wallets.get(payer);
    let rep = payerRep(w, input.now, cfg);
    const flags: PayerBreakdown["flags"] = [];
    const src = lc(w?.fundingSource);
    // rule 4: one hop up
    const fan = !!src && !seed.has(src) && isFanOut(sources.get(src), cfg);
    if (fan) {
      flags.push("fan-out-source");
      fanOutSources.add(src);
      rep *= cfg.FANOUT_REP_MULT;
    }
    if (src && ((payeeSrc && src === payeeSrc) || src === payee || (payeeOwner && src === payeeOwner))) {
      flags.push("self-funded");
      rep = 0;
    }
    if (counted.length === 0) flags.push("dust-only");
    payers.push({
      payer, payments: ps.length, dustPayments: dust, total: r3(total), amountScore: r3(amountScore),
      decay: r3(decay), rep: r3(rep), contribution: amountScore * decay * rep, flags,
    });
  }

  const totalEvidence = payers.reduce((s, p) => s + p.contribution, 0);
  const flagged = payers.filter((p) => p.flags.length > 0).length;
  const flaggedShare = payers.length ? flagged / payers.length : 0;
  const base = input.registered ? cfg.BASE_REGISTERED : 0;
  const evidence = cfg.EVIDENCE_MAX * (1 - Math.exp(-totalEvidence / cfg.EVIDENCE_K));
  const sybilPenalty = cfg.SYBIL_PENALTY * flaggedShare;
  const raw = input.registered ? base + evidence - sybilPenalty : 0;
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
    points: { base, rawEvidence: r3(totalEvidence), evidence: r3(evidence), sybilPenalty: r3(sybilPenalty) },
    payers: payers.sort((a, b) => b.contribution - a.contribution).map((p) => ({ ...p, contribution: r3(p.contribution) })),
    rawFeedback: input.rawFeedback,
  };
  return { payee: input.payee, score: final, breakdown };
}
