import { describe, it, expect } from "vitest";
import { score, config, explain } from "../src/index.js";
import type { ScoreInput } from "../src/index.js";

const NOW = 1_765_000_000;
const DAY = 86400;
const oldWallet = (a: string) => ({ address: a, firstSeen: NOW - 300 * DAY, txCount: 100, counterparties: 40, fundingSource: "0xsrc" + a });
const base = (extra: Partial<ScoreInput>): ScoreInput => ({ payee: "0xp", registered: true, payments: [], wallets: {}, sources: {}, now: NOW, ...extra });
const rev = (from: string, value = 95) => ({ from, value, ts: NOW - DAY });

describe("rule 6: reviews", () => {
  it("140 reviews from 5 wallets is flagged as farmed and loses points", () => {
    const reviews = Array.from({ length: 140 }, (_, i) => rev("0xr" + (i % 5)));
    const r = score(base({ reviews }));
    expect(r.breakdown.rule6_reviews.farmed).toBe(true);
    expect(r.score).toBeLessThan(config.BASE_REGISTERED);
    expect(explain(r).headline).toBe("Reviews look farmed");
  });
  it("reviews from fresh wallets add almost nothing", () => {
    const reviews = Array.from({ length: 30 }, (_, i) => rev("0xf" + i));
    const r = score(base({ reviews }));
    expect(r.breakdown.rule6_reviews.freshReviewers).toBe(30);
    expect(r.score - config.BASE_REGISTERED).toBeLessThanOrEqual(1);
  });
  it("credible reviewers add points, unhappy credible reviewers remove them", () => {
    const wallets = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ["0xo" + i, oldWallet("0xo" + i)]));
    const up = score(base({ wallets, reviews: Object.keys(wallets).map((a) => rev(a, 95)) }));
    const down = score(base({ wallets, reviews: Object.keys(wallets).map((a) => rev(a, 10)) }));
    expect(up.score).toBeGreaterThan(config.BASE_REGISTERED + 5);
    expect(down.score).toBeLessThan(config.BASE_REGISTERED - 5);
  });
  it("same-owner payments and reviews are ignored without a penalty", () => {
    const wallets = { "0xsib": oldWallet("0xsib") };
    const r = score(base({ related: ["0xsib"], ownerAgentCount: 3, wallets, payments: [{ from: "0xsib", to: "0xp", amount: 500, ts: NOW - DAY }], reviews: [rev("0xsib")] }));
    expect(r.score).toBe(config.BASE_REGISTERED);
    expect(r.breakdown.rule6_reviews.sameOwnerReviews).toBe(1);
    expect(explain(r).reasons.join(" ")).toContain("same owner runs 3 agents");
  });
  it("no data at all stays neutral", () => {
    const r = score(base({}));
    expect(r.score).toBe(config.BASE_REGISTERED);
    expect(explain(r).headline).toBe("Not enough data (neutral)");
  });
});

describe("rule 6: volume from a broad, established reviewer is not farming", () => {
  it("650 checks from one validator that reviews 2000 agents count as one vote, not a farm", () => {
    const v = "0xvalidator";
    const reviews = Array.from({ length: 650 }, () => rev(v, 100));
    const r = score(base({ reviews, wallets: { [v]: oldWallet(v) }, reviewerBreadth: { [v]: 2000 } }));
    expect(r.breakdown.rule6_reviews.farmed).toBe(false);
    expect(r.breakdown.rule6_reviews.reviewers).toBe(1);
    expect(r.score).toBeGreaterThanOrEqual(config.BASE_REGISTERED);
    expect(r.score).toBeLessThan(config.BASE_REGISTERED + 6);
  });
});

describe("rule 6: funding clusters", () => {
  it("reviewers created by the same wallet share one vote and are flagged as farmed", () => {
    const ws = Array.from({ length: 12 }, (_, i) => "0xc" + i);
    const wallets = Object.fromEntries(ws.map((a) => [a, { ...oldWallet(a), fundingSource: "0xboss" }]));
    const r = score(base({ wallets, reviews: ws.map((a) => rev(a, 100)) }));
    expect(r.breakdown.rule6_reviews.clusters).toBe(1);
    expect(r.breakdown.rule6_reviews.farmed).toBe(true);
    expect(r.score).toBeLessThan(config.BASE_REGISTERED);
  });
});
