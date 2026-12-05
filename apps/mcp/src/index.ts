#!/usr/bin/env -S npx tsx
// VouchGate MCP server (stdio). Gives an AI agent two tools backed by the live VouchGate deployment:
//   check_credit(ensName)          → credit score, decision and per-rule breakdown
//   pay(ensName, amountUsdc)       → pays through the Bloxchain governed account; CreditGuard allows / holds / refuses on-chain
// No keys on this machine: the tools call the VouchGate web API (VOUCHGATE_URL), whose server holds the agent key.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.VOUCHGATE_URL || "https://vouchgate.vercel.app").replace(/\/$/, "");
const api = async (path: string, init?: RequestInit) => {
  const r = await fetch(BASE + path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  return j;
};
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });

const server = new McpServer({ name: "vouchgate", version: "0.1.0" });

server.tool(
  "check_credit",
  "Look up an AI agent's VouchGate credit score by ENS name (e.g. good.vouchgate.eth). Scores count only paid ERC-8004 feedback and apply five anti-sybil rules. Returns score (0-100), the wallet decision (allow / pending / reject) and a per-rule breakdown.",
  { ensName: z.string().describe("ENS name of the agent to check, e.g. sybil.vouchgate.eth") },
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
  "pay",
  "Pay another agent in USDC from the governed VouchGate wallet. The on-chain CreditGuard decides: score >= 70 and within the per-payment limit pays instantly; 40-69 is held for human approval; below 40 or unknown is refused on-chain. Always returns the Sepolia transaction link.",
  { ensName: z.string().describe("ENS name of the payee agent"), amountUsdc: z.number().positive().max(50).describe("Amount in USDC") },
  async ({ ensName, amountUsdc }) => {
    const j = await api(`/api/pay`, { method: "POST", body: JSON.stringify({ ens: ensName, amount: amountUsdc }) });
    if (j.error) return text(`Error: ${j.error}`);
    const link = j.hash ? `https://sepolia.etherscan.io/tx/${j.hash}` : undefined;
    const outcome = j.path === "hold" ? "HELD — waiting for a human approver in the VouchGate console" : j.status === "COMPLETED" ? "PAID" : "REFUSED ON-CHAIN by CreditGuard";
    return text({ ensName, amountUsdc, onChainScore: j.pre?.score, outcome, tx: link, bloxchainTxId: j.txId });
  },
);

await server.connect(new StdioServerTransport());
