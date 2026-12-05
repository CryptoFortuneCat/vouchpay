/** All tunable parameters in one place (spec §4). Amounts are in token units (e.g. USDC, not wei). */
export const config = {
  /** Rule 1: payments below this count for nothing; above it they score log(1 + amount / MIN_AMOUNT). */
  MIN_AMOUNT: 1,
  /** Rule 5: half-life of a payment's contribution, in seconds (30 days). */
  HALF_LIFE: 30 * 24 * 3600,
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
  EVIDENCE_K: 3, // evidence saturation constant: points = EVIDENCE_MAX * (1 - exp(-total / K))
  SYBIL_PENALTY: 45, // max points removed when every payer is flagged (rule 4 / dust-only)
  /** Wallet policy thresholds (spec §4 table). */
  ALLOW_MIN: 70,
  PENDING_MIN: 40,
  /** Manual seed list (lowercase addresses), filled by the demo seed script / env. */
  SEED_TRUSTED: [] as string[],
};
export type Config = typeof config;
