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

/** An ERC-8004 feedback entry, normalised to 0..100. */
export interface Review {
  from: Address;
  value: number;
  ts: number;
}

export interface ScoreInput {
  payee: Address;
  registered: boolean; // resolvable ENS name / 8004 identity
  payeeFundingSource?: Address;
  payeeOwner?: Address;
  payments: Payment[];
  wallets: Record<Address, WalletInfo>;
  sources: Record<Address, SourceInfo>;
  /** ERC-8004 feedback entries (rule 6). Optional: without them the score is payments-only. */
  reviews?: Review[];
  /** Addresses controlled by the same owner (owner EOA, sibling agents' wallets). Their payments / reviews don't count. */
  related?: Address[];
  /** Reviewer wallet → how many distinct agents it has reviewed. Broad reviewers (validators, platforms) are not sock puppets. */
  reviewerBreadth?: Record<Address, number>;
  /** Where the payments were observed: the agent's own ERC-8004 agentWallet (full weight), the owner's wallet (partial),
   *  or a platform wallet that owns many agents (not attributable to this agent: payments ignored). Default agent-wallet. */
  attribution?: "agent-wallet" | "owner-wallet" | "personal-wallet" | "platform";
  /** How many agents the owner runs in this registry (disclosure only, no penalty). */
  ownerAgentCount?: number;
  /** count of raw 8004 feedback entries (for the "raw reviews vs score" contrast) */
  rawFeedback?: { count: number; avg: number };
  now: number;
}

export type ExclusionReason = "self-funded" | "fan-out-source" | "dust-only" | "same-owner";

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
  /** Paying wallets merged into real customers (funding links, lockstep batches) and the effective count after concentration. */
  customers?: { payers: number; customers: number; effective: number; fundingMerged: number; lockstepPayers: number };
  rule6_reviews: {
    ownerFundedReviews?: number; ownerFundedReviewers?: number;
    reviews: number; reviewers: number; countedReviewers: number; sameOwnerReviews: number; freshReviewers: number;
    paidReviewers: number; dedicatedShare: number; clusters: number; clusteredReviews: number; farmedBy?: "volume" | "cluster"; weight: number; sentiment: number; reviewsPerReviewer: number; farmed: boolean; note: string;
  };
  points: { base: number; rawEvidence: number; evidence: number; sybilPenalty: number; reviews: number; farmPenalty: number };
  payers: PayerBreakdown[];
  rawFeedback?: { count: number; avg: number };
  ownerAgentCount?: number;
  attribution?: "agent-wallet" | "owner-wallet" | "personal-wallet" | "platform";
}

export type Decision = "allow" | "pending" | "reject";

export interface ScoreResult {
  payee: Address;
  score: number; // 0..100 integer
  breakdown: Breakdown;
}
