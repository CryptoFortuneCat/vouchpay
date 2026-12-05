export type Address = string;

/** A payment client → payee, in token units. ts = unix seconds. */
export interface Payment {
  from: Address;
  to: Address;
  amount: number;
  ts: number;
  txHash?: string;
}

/** What the indexer knows about a payer wallet. */
export interface WalletInfo {
  address: Address;
  firstSeen: number; // unix seconds of first tx
  txCount: number;
  counterparties: number; // distinct addresses interacted with
  fundingSource?: Address; // sender of the first incoming transfer
  paidHighScore?: boolean;
  identitySince?: number; // unix seconds when ENS / 8004 identity was registered
}

/** What the indexer knows about a funding source. */
export interface SourceInfo {
  address: Address;
  /** unix-second timestamps of first-funding transfers to fresh wallets */
  fundedFreshAt: number[];
}

export interface ScoreInput {
  payee: Address;
  registered: boolean; // resolvable ENS name / 8004 identity
  payeeFundingSource?: Address;
  payeeOwner?: Address;
  payments: Payment[];
  wallets: Record<Address, WalletInfo>;
  sources: Record<Address, SourceInfo>;
  /** count of raw 8004 feedback entries (for the "raw reviews vs score" contrast) */
  rawFeedback?: { count: number; avg: number };
  now: number;
}

export type ExclusionReason = "self-funded" | "fan-out-source" | "dust-only";

export interface PayerBreakdown {
  payer: Address;
  payments: number;
  dustPayments: number;
  total: number; // sum of amounts
  amountScore: number; // rule 1+2, before rep/decay
  decay: number; // rule 5 weighted factor (0..1)
  rep: number; // rule 3 (after rule 4 multiplier)
  contribution: number; // amountScore * decay * rep
  flags: ExclusionReason[];
}

export interface Breakdown {
  rule1_amount: { dustPayments: number; dustShare: number; note: string };
  rule2_distinctPayers: { payments: number; distinctPayers: number; note: string };
  rule3_payerRep: { avgRep: number; seedPayers: number; note: string };
  rule4_funding: { selfFunded: Address[]; fanOutFunded: Address[]; fanOutSources: Address[]; note: string };
  rule5_decay: { avgDecay: number; note: string };
  points: { base: number; rawEvidence: number; evidence: number; sybilPenalty: number };
  payers: PayerBreakdown[];
  rawFeedback?: { count: number; avg: number };
}

export type Decision = "allow" | "pending" | "reject";

export interface ScoreResult {
  payee: Address;
  score: number; // 0..100 integer
  breakdown: Breakdown;
}
