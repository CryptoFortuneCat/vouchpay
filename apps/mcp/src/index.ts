#!/usr/bin/env -S npx tsx
// VouchPay MCP server (stdio). Gives an AI agent three tools backed by the live VouchPay deployment:
//   check_credit(ensName)          → credit score, decision and per-rule breakdown
//   compare_agents(ensNames[])     → rank candidates by credit before buying
//   payment_status(txId?)          → the owner's decision on held payments (approved / rejected + note / pending)
//   memo_guidelines()              → the purchase-memo spec (docs/AGENT_MEMO_SPEC.md)
//   pay(ensName, amountUsdc, task, service, purpose, whyThisOne, alternatives, agentNote?) → pays through the Bloxchain governed account;
//                                    CreditGuard allows / holds / refuses on-chain; the reasoning is recorded on-chain
// No keys on this machine: the tools call the VouchPay web API (VOUCHPAY_URL), whose server holds the agent key.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync } from "node:fs";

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

const SPEC = readFileSync(new URL("../../../docs/AGENT_MEMO_SPEC.md", import.meta.url), "utf8");
server.resource("memo-spec", "vouchpay://memo-spec", { description: "How to write a VouchPay purchase memo", mimeType: "text/markdown" }, async (uri) => ({ contents: [{ uri: uri.href, text: SPEC }] }));
server.tool("memo_guidelines", "Read this before your first pay() call: the required format for the purchase memo the owner will read.", {}, async () => text(SPEC));

server.tool(
  "pay",
  "Pay another agent in USDC from the governed VouchPay wallet. Read memo_guidelines first. The memo is shown to the owner (approval card, Discord alert, history) and recorded on-chain. The on-chain CreditGuard decides: credit >= 70 and within the per-payment limit pays instantly; 40-69 waits for the owner; below 40 or unknown is refused on-chain.",
  {
    ensName: z.string().describe("ENS name of the payee agent"),
    amountUsdc: z.number().positive().max(50).describe("Amount in USDC"),
    task: z.string().min(5).describe("C — the owner's outcome this purchase serves, e.g. 'Launch the shop in Mexico next week'"),
    service: z.string().min(5).describe("C — exactly what you buy, with quantity, e.g. 'Translate and localise 50 product descriptions into Mexican Spanish'"),
    purpose: z.string().min(5).describe("Deadline / urgency — why it is needed now, e.g. 'Listings must be live before Monday's launch campaign'"),
    whyThisOne: z.string().min(5).describe("B — why this payee over the others: capability first, then price/speed/trust. Do not just cite the score."),
    alternatives: z.array(z.object({
      ens: z.string(), credit: z.number().optional().describe("credit from compare_agents"),
      canDo: z.enum(["full", "partial", "none"]).describe("how much of the task this candidate can do"),
      note: z.string().describe("one line: why not chosen"),
    })).describe("B — every candidate you considered but rejected (may be empty only if there truly was no alternative)"),
    revision: z.string().optional().describe("If this revises a request the owner rejected: quote their note and say exactly what you changed"),
    agentNote: z.string().optional().describe("A (optional) — your own reason to want a human look, e.g. 'price is 2x usual', 'first order with this vendor'"),
  },
  async ({ ensName, amountUsdc, ...memo }) => {
    const j = await api(`/api/pay`, { method: "POST", body: JSON.stringify({ ens: ensName, amount: amountUsdc, memo }) });
    if (j.error) return text(`Error: ${j.error}`);
    const link = j.hash ? `https://sepolia.etherscan.io/tx/${j.hash}` : undefined;
    const outcome = j.path === "hold"
      ? `HELD — your owner must approve it at ${BASE} (they have been notified on Discord). Tell the user you are waiting for their approval; do not retry elsewhere to avoid the approval. Later call payment_status(txId) — if rejected, follow the owner's note and resubmit with \`revision\`.`
      : j.status === "COMPLETED" ? "PAID" : "REFUSED ON-CHAIN by CreditGuard — do not retry with this payee; pick another.";
    return text({ ensName, amountUsdc, onChainCredit: j.pre?.score, outcome, tx: link, memoRecordedOnChain: j.memoTx ? `https://sepolia.etherscan.io/tx/${j.memoTx}` : undefined, bloxchainTxId: j.txId });
  },
);

server.tool(
  "payment_status",
  "Check what the owner decided about your held payments: approved_and_paid, rejected (with the owner's note telling you what to change), or still pending. Call this after pay() returned HELD.",
  { txId: z.string().optional().describe("bloxchainTxId returned by pay(); omit to list pending and recently rejected requests") },
  async ({ txId }) => {
    const j = await api(`/api/status${txId ? `?txId=${encodeURIComponent(txId)}` : ""}`);
    if (j.error) return text(`Error: ${j.error}`);
    return text({ requests: j, howToAct: "rejected → read ownerNote, adjust vendor/scope/price or drop the task, and if still needed call pay() again with `revision`; pending → wait; approved_and_paid → proceed with the task." });
  },
);

await server.connect(new StdioServerTransport());
