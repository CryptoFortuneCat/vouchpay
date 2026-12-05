export type Agent = {
  key: "good" | "fresh" | "sybil"; agentId: string; payee: string; score: number; decision: "allow" | "pending" | "reject"; at: number;
  breakdown: any; name?: string; ens?: string;
};
