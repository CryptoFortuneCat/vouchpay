import { describe, it, expect } from "vitest";
import { score, decide, payerRep, isFanOut, config, scenarios, explain } from "../src/index.js";
import type { ScoreInput } from "../src/index.js";

const NOW = 1_765_000_000;
const DAY = 86400;
const S = scenarios(NOW);
const oldWallet = (a: string, src = "0xsrc" + a) => ({ address: a, firstSeen: NOW - 300 * DAY, txCount: 100, counterparties: 40, fundingSource: src });

describe("demo scenarios", () => {
  it("good agent scores >= 70 and is allowed", () => {
    const r = score(S.good);
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(decide(r.score, 1, 10)).toBe("allow");
  });
  it("new agent lands in 40..70 and is pending", () => {
    const r = score(S.fresh);
    expect(r.score).toBeGreaterThanOrEqual(40);
    expect(r.score).toBeLessThan(70);
    expect(decide(r.score, 1, 10)).toBe("pending");
  });
  it("sybil agent: 100 five-star reviews but score < 40 and rejected", () => {
    const r = score(S.sybil);
    expect(r.breakdown.rawFeedback?.count).toBe(100);
    expect(r.score).toBeLessThan(40);
    expect(decide(r.score, 1, 10)).toBe("reject");
    // breakdown explains it through rules 1-4
    expect(r.breakdown.rule1_amount.dustPayments).toBe(100);
    expect(r.breakdown.rule2_distinctPayers.distinctPayers).toBe(100);
    expect(r.breakdown.rule3_payerRep.avgRep).toBeLessThan(0.05);
    expect(r.breakdown.rule4_funding.fanOutFunded).toHaveLength(100);
  });
});

describe("rule 1: amount weighting", () => {
  it("100 dust payments add ~0 evidence", () => {
    const pays = Array.from({ length: 100 }, (_, i) => ({ from: "0xa", to: "0xp", amount: 0.001, ts: NOW - i }));
    const r = score({ payee: "0xp", registered: true, payments: pays, wallets: { "0xa": oldWallet("0xa") }, sources: {}, now: NOW });
    expect(r.breakdown.points.evidence).toBe(0);
  });
  it("one real payment beats 100 dust ones", () => {
    const w = { "0xa": oldWallet("0xa") };
    const one = score({ payee: "0xp", registered: true, payments: [{ from: "0xa", to: "0xp", amount: 10, ts: NOW }], wallets: w, sources: {}, now: NOW });
    expect(one.breakdown.points.evidence).toBeGreaterThan(5);
  });
});

describe("rule 2: distinct payers", () => {
  it("10 payments from one payer score less than 1 payment each from 10 payers", () => {
    const wallets: ScoreInput["wallets"] = {};
    const many = [], spread = [];
    for (let i = 0; i < 10; i++) {
      const a = "0xb" + i; wallets[a] = oldWallet(a);
      many.push({ from: "0xb0", to: "0xp", amount: 5, ts: NOW });
      spread.push({ from: a, to: "0xp", amount: 5, ts: NOW - i * 3600 });
    }
    const a = score({ payee: "0xp", registered: true, payments: many, wallets, sources: {}, now: NOW });
    const b = score({ payee: "0xp", registered: true, payments: spread, wallets, sources: {}, now: NOW });
    expect(b.breakdown.points.rawEvidence).toBeGreaterThan(a.breakdown.points.rawEvidence * 3);
  });
});

describe("rule 3: payer reputation", () => {
  it("fresh wallet ~0, established ~1, seed = 1", () => {
    expect(payerRep({ address: "0xn", firstSeen: NOW - 3600, txCount: 1, counterparties: 1 }, NOW)).toBeLessThan(0.02);
    expect(payerRep({ ...oldWallet("0xo"), paidHighScore: true, identitySince: NOW - 60 * DAY }, NOW)).toBeCloseTo(1, 5);
    const cfg = { ...config, SEED_TRUSTED: ["0xSEED"] };
    expect(payerRep({ address: "0xseed", firstSeen: NOW, txCount: 0, counterparties: 0 }, NOW, cfg)).toBe(1);
  });
});

describe("rule 4: funding source", () => {
  it("payer funded by the payee's own source is excluded", () => {
    const r = score({
      payee: "0xp", registered: true, payeeFundingSource: "0xboss",
      payments: [{ from: "0xa", to: "0xp", amount: 50, ts: NOW }],
      wallets: { "0xa": oldWallet("0xa", "0xBOSS") }, sources: {}, now: NOW,
    });
    expect(r.breakdown.rule4_funding.selfFunded).toEqual(["0xa"]);
    expect(r.breakdown.points.evidence).toBe(0);
  });
  it("fan-out detection uses a sliding window", () => {
    const tight = { address: "0xf", fundedFreshAt: Array.from({ length: 10 }, (_, i) => NOW + i * 60) };
    const loose = { address: "0xf", fundedFreshAt: Array.from({ length: 10 }, (_, i) => NOW + i * 2 * DAY) };
    expect(isFanOut(tight)).toBe(true);
    expect(isFanOut(loose)).toBe(false);
  });
});

describe("rule 5: time decay", () => {
  it("an old payment counts less than a recent one", () => {
    const w = { "0xa": oldWallet("0xa") };
    const mk = (ts: number) => score({ payee: "0xp", registered: true, payments: [{ from: "0xa", to: "0xp", amount: 5, ts }], wallets: w, sources: {}, now: NOW });
    const recent = mk(NOW), old = mk(NOW - 60 * DAY);
    expect(old.breakdown.rule5_decay.avgDecay).toBeCloseTo(Math.exp(-(60 * DAY) / config.HALF_LIFE), 3);
    expect(recent.breakdown.points.evidence).toBeGreaterThan(old.breakdown.points.evidence);
  });
});

describe("policy", () => {
  it("unregistered is always rejected; over-limit goes pending", () => {
    expect(score({ ...S.good, registered: false }).score).toBe(0);
    expect(decide(95, 1, 10, false)).toBe("reject");
    expect(decide(95, 50, 10)).toBe("pending");
  });
});

describe("customers, not wallets", () => {
  const pay = (from: string, amount: number, ts: number) => ({ from, to: "0xp", amount, ts });
  it("five wallets paying in the same 10 minutes count as one customer", () => {
    const wallets: ScoreInput["wallets"] = {};
    const batch = [], spread = [];
    for (let i = 0; i < 6; i++) {
      const a = "0xc" + i; wallets[a] = oldWallet(a);
      batch.push(pay(a, 20, NOW - 60 * i));
      spread.push(pay(a, 20, NOW - 2 * DAY * i));
    }
    const a = score({ payee: "0xp", registered: true, payments: batch, wallets, sources: {}, now: NOW });
    const b = score({ payee: "0xp", registered: true, payments: spread, wallets, sources: {}, now: NOW });
    expect(a.breakdown.customers?.customers).toBe(1);
    expect(b.breakdown.customers?.customers).toBe(6);
    expect(a.score).toBeLessThan(b.score);
  });
  it("a payer funded by another payer is the same customer", () => {
    const wallets: ScoreInput["wallets"] = { "0xd0": oldWallet("0xd0"), "0xd1": oldWallet("0xd1", "0xd0"), "0xd2": oldWallet("0xd2") };
    const r = score({ payee: "0xp", registered: true, payments: [pay("0xd0", 50, NOW - DAY), pay("0xd1", 30, NOW - 3 * DAY), pay("0xd2", 40, NOW - 5 * DAY)], wallets, sources: {}, now: NOW });
    expect(r.breakdown.customers?.customers).toBe(2);
  });
  it("one big customer and two tiny ones is not three customers", () => {
    const wallets: ScoreInput["wallets"] = { "0xe0": oldWallet("0xe0"), "0xe1": oldWallet("0xe1"), "0xe2": oldWallet("0xe2") };
    const r = score({ payee: "0xp", registered: true, payments: [pay("0xe0", 330, NOW - DAY), pay("0xe1", 2, NOW - 3 * DAY), pay("0xe2", 1.5, NOW - 5 * DAY)], wallets, sources: {}, now: NOW });
    expect(r.breakdown.customers!.effective).toBeLessThan(2);
  });
});
