/** All tunable parameters in one place (spec §4). Amounts are in token units (e.g. USDC, not wei). */
export const config = {
  /** Rule 1: payments below this count for nothing; above it they score log(1 + amount / MIN_AMOUNT). */
  MIN_AMOUNT: 1,
  /** Rule 5: time constant of exp(-age / HALF_LIFE) for a payment's weight (365 days: a year-old payment keeps ~37%). */
  HALF_LIFE: 365 * 24 * 3600,
  /** Rule 3: payer reputation signals. Each signal saturates at its *_FULL value. */
  rep: {
    AGE_FULL: 90 * 24 * 3600, // wallet age (s) for full credit
    TX_FULL: 50, // historical tx count
    CP_FULL: 20, // distinct counterparties
    W_AGE: 0.3,
    W_TX: 0.2,
    W_CP: 0.2,
    W_PAID_GOOD: 0.15, // has paid a high-score service before
    W_IDENTITY: 0.15, // owns an ENS name or 8004 identity older than IDENTITY_MIN_AGE
    IDENTITY_MIN_AGE: 30 * 24 * 3600,
    SEED_FUNDED_BONUS: 0.3, // funded by / paid by a SEED_TRUSTED address
  },
  /** Rule 4: a funding source that sent first funds to >= FANOUT_MIN fresh wallets within FANOUT_WINDOW is a fan-out. */
  FANOUT_MIN: 10,
  FANOUT_WINDOW: 24 * 3600,
  FANOUT_REP_MULT: 0.05, // fan-out-funded payers keep 5% of their reputation
  /** Score assembly. */
  BASE_REGISTERED: 45, // prior for a resolvable, registered agent with no history
  EVIDENCE_MAX: 55, // max points from paid evidence
  EVIDENCE_K: 3,
  OWNER_WALLET_WEIGHT: 0.6, // payments seen on the owner's wallet (no dedicated agentWallet) count 60%
  PERSONAL_WALLET_WEIGHT: 0.3, // ...30% if that wallet was busy long before the agent existed (a personal / business wallet)
  LOCKSTEP_WINDOW: 600, // s: this many distinct wallets paying inside one window are one operator's batch
  LOCKSTEP_MIN: 5,
  DIVERSITY_FULL: 3, // evidence is scaled by min(1, independent paying customers / 3) // evidence saturation constant: points = EVIDENCE_MAX * (1 - exp(-total / K))
  SYBIL_PENALTY: 45,
  SYBIL_FULL_FLAGGED: 10, // the penalty scales up to full at this many flagged payers (3 small top-ups are not a sybil ring)
  SYBIL_MIN_FLAGGED: 3, // the penalty needs at least this many flagged payers (1-2 is usually the owner topping up) // max points removed when every payer is flagged (rule 4 / dust-only)
  /** Rule 6: reviews. One vote per reviewer wallet, weighted by that wallet's reputation (rule 3/4). */
  REVIEW_MAX: 15, // max points reviews can add (or remove, if credible reviewers are unhappy)
  REVIEW_K: 3, // saturation: strength = 1 - exp(-sum(reviewer weight) / K)
  PAID_REVIEWER_BONUS: 0.3, // a reviewer who also paid the agent counts as a verified customer
  FRESH_REP: 0.1, // reviewers below this reputation are "fresh wallets"
  FARM_MIN_REVIEWS: 10, // farm check only applies from this many reviews
  FARM_RATIO: 5, // >= this many reviews per distinct reviewer looks farmed
  FARM_DEDICATED_SHARE: 0.5, // ...and at least this share of reviews comes from dedicated wallets (fresh / own / review only this agent)
  DEDICATED_BREADTH: 2, // a reviewer that reviewed <= this many agents is "dedicated" to this one
  CLUSTER_MIN: 3, // this many reviewers funded by the same wallet share one vote
  FARM_PENALTY: 15, // max points removed for farmed reviews (full at 2 x FARM_RATIO)
  /** Wallet policy thresholds (spec §4 table). */
  ALLOW_MIN: 70,
  PENDING_MIN: 40,
  /** Manual seed list (lowercase addresses), filled by the demo seed script / env. */
  SEED_TRUSTED: [] as string[],
};
export type Config = typeof config;
