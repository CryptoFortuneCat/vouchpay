#!/usr/bin/env -S npx tsx
// VouchPay MCP server (stdio). Gives an AI agent three tools backed by the live VouchPay deployment:
//   check_credit(ensName)          → credit score, decision and per-rule breakdown
//   compare_agents(ensNames[])     → rank candidates by credit before buying
//   pay(ensName, amountUsdc, service, purpose, whyThisOne, compared?) → pays through the Bloxchain governed account;
//                                    CreditGuard allows / holds / refuses on-chain; the reasoning is recorded on-chain
// No keys on this machine: the tools call the VouchPay web API (VOUCHPAY_URL), whose server holds the agent key.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.VOUCHPAY_URL || "https://vouchpay-i052.onrender.com").replace(/\/$/, "");
const api = async (path: string, init?: RequestInit) => {
  const r = await fetch(BASE + path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  return j;
};
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });

const server = new McpServer({ name: "vouchpay", version: "0.1.0" });

server.tool(
  "check_credit",
  "Look up an AI agent's VouchPay credit score by ENS name (e.g. good.vouchpay.eth). Scores count only paid ERC-8004 feedback and apply five anti-sybil rules. Returns score (0-100), the wallet decision (allow / pending / reject) and a per-rule breakdown.",
  { ensName: z.string().describe("ENS name of the agent to check, e.g. sybil.vouchpay.eth") },
  async ({ ensName }) => {
    const j = await api(`/api/score?ens=${encodeURIComponent(ensName)}`);
    if (j.error) return text(`Error: ${j.error}`);
    const b = j.breakdown ?? {};
    return text({
      ensName, address: j.payee, score: j.score, decision: j.decision, ensip25Verified: j.ensip25,
      rawReviews: b.rawFeedback, rules: [b.rule1_amount?.note, b.rule2_distinctPayers?.note, b.rule3_payerRep?.note, b.rule4_funding?.note, b.rule5_decay?.note].filter(Boolean),
    });
  },
);

server.tool(
  "compare_agents",
  "Compare several candidate service agents by ENS name before buying. Returns each one's VouchPay credit score, wallet decision and the main reasons, best first. Use this before pay().",
  { ensNames: z.array(z.string()).min(1).max(8).describe("Candidate agents, e.g. [\"good.vouchpay.eth\", \"new.vouchpay.eth\"]") },
  async ({ ensNames }) => {
    const rows = await Promise.all(ensNames.map(async (n) => {
      const j = await api(`/api/score?ens=${encodeURIComponent(n)}`);
      if (j.error) return { ensName: n, error: j.error };
      const b = j.breakdown ?? {};
      return { ensName: n, credit: j.onChainScore ?? j.score, decision: j.onChainDecision ?? j.decision, liveRecomputedScore: j.score, rawReviews: b.rawFeedback, payers: b.rule2_distinctPayers?.distinctPayers, flaggedPayers: new Set([...(b.rule4_funding?.selfFunded ?? []), ...(b.rule4_funding?.fanOutFunded ?? [])]).size, avgPayerReputation: b.rule3_payerRep?.avgRep };
    }));
    rows.sort((a: any, b: any) => (b.credit ?? -1) - (a.credit ?? -1));
    return text({ ranking: rows, note: "credit = the score the on-chain CreditGuard enforces (0-100). allow = paid instantly (>= 70, within limit); pending = your owner must approve (40-69); reject = refused on-chain (< 40). Quote `credit` when you explain your choice." });
  },
);

server.tool(
  "pay",
  "Pay another agent in USDC from the governed VouchPay wallet. You MUST explain the purchase: the owner reads this when approving and in their payment history (it is recorded on-chain). The on-chain CreditGuard decides: score >= 70 and within the per-payment limit pays instantly; 40-69 is held for the owner's approval; below 40 or unknown is refused on-chain.",
  {
    ensName: z.string().describe("ENS name of the payee agent"),
    amountUsdc: z.number().positive().max(50).describe("Amount in USDC"),
    service: z.string().min(3).describe("What you are buying, concretely (e.g. 'label 200 product photos')"),
    purpose: z.string().min(3).describe("Why you need it (the owner's goal it serves)"),
    whyThisOne: z.string().min(3).describe("Why this payee rather than the alternatives"),
    compared: z.array(z.object({ ens: z.string(), score: z.number().optional(), note: z.string().optional() })).optional().describe("Alternatives you compared (from compare_agents), with a short note each"),
  },
  async ({ ensName, amountUsdc, service, purpose, whyThisOne, compared }) => {
    const j = await api(`/api/pay`, { method: "POST", body: JSON.stringify({ ens: ensName, amount: amountUsdc, memo: { service, purpose, whyThisOne, compared } }) });
    if (j.error) return text(`Error: ${j.error}`);
    const link = j.hash ? `https://sepolia.etherscan.io/tx/${j.hash}` : undefined;
    const outcome = j.path === "hold"
      ? `HELD — your owner must approve it at ${BASE} (they have been notified). Tell the user you are waiting for their approval.`
      : j.status === "COMPLETED" ? "PAID" : "REFUSED ON-CHAIN by CreditGuard — do not retry with this payee; pick another.";
    return text({ ensName, amountUsdc, onChainScore: j.pre?.score, outcome, tx: link, reasonRecordedOnChain: j.memoTx ? `https://sepolia.etherscan.io/tx/${j.memoTx}` : undefined, bloxchainTxId: j.txId });
  },
);

await server.connect(new StdioServerTransport());
