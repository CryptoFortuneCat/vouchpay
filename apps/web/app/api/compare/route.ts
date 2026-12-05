// Decision brief for a paying agent: who to pay, why not the others, whether the owner must approve, and what to tell them.
//   GET /api/compare?ens=good.vouchpay.eth,new.vouchpay.eth&amount=5
import { NextResponse } from "next/server";
import { explain } from "@vouchpay/scoring";
import { liveScore, explainDecision } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const LIMIT = 10; // CreditGuard.perPaymentLimit (USDC)

const outcome = (credit: number | undefined, amount: number) =>
  credit == null ? "refused" : credit >= 70 && amount <= LIMIT ? "pays_instantly" : credit >= 40 ? "needs_owner_approval" : "refused";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const names = (sp.get("ens") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const amount = Number(sp.get("amount") ?? "1") || 1;
  if (!names.length) return NextResponse.json({ error: "pass ?ens=a.eth,b.eth&amount=5" }, { status: 400 });
  try {
    const rows = await Promise.all(names.map(async (ens) => {
      try {
        const l: any = await liveScore(ens);
        const credit: number | undefined = l.onChainScore ?? l.score;
        const e = explain({ payee: l.payee, score: credit ?? l.score, breakdown: l.breakdown });
        return { ensName: ens, credit, outcome: outcome(credit, amount), verdict: e.headline, reasons: e.reasons };
      } catch (err: any) {
        return { ensName: ens, credit: undefined, outcome: "refused", verdict: "Unknown agent", reasons: [`could not resolve: ${err.shortMessage ?? err.message}`] };
      }
    }));
    const order = { pays_instantly: 0, needs_owner_approval: 1, refused: 2 } as const;
    rows.sort((a, b) => order[a.outcome as keyof typeof order] - order[b.outcome as keyof typeof order] || (b.credit ?? -1) - (a.credit ?? -1));
    const best = rows[0].outcome === "refused" ? undefined : rows[0];
    const whyNot = rows.filter((r) => r !== best).map((r) => ({
      ensName: r.ensName,
      why: `credit ${r.credit ?? "n/a"}/100${r.outcome === "refused" ? " (VouchPay will refuse to pay it)" : ""}: ${r.verdict.toLowerCase()}${r.reasons[0] ? `; ${r.reasons[0]}` : ""}`,
    }));
    let approval: { needed: boolean; why: string[] } = { needed: false, why: [] };
    if (best && best.outcome === "needs_owner_approval") {
      const ex = await explainDecision(best.ensName, amount, best.credit, LIMIT).catch(() => null);
      approval = { needed: true, why: ex?.reasons?.length ? ex.reasons : [`credit ${best.credit}/100 is below the auto-pay standard of 70, or the amount is above ${LIMIT} USDC`] };
    }
    const memoHints = best ? [
      "Say what the money buys and what you deliver with it (task, quantity, deadline).",
      `Say you compared ${rows.length} vendors and why you chose ${best.ensName} (credit ${best.credit}/100: ${best.verdict.toLowerCase()}).`,
      ...(whyNot.length ? [`Name the alternatives and why not: ${whyNot.map((w) => `${w.ensName} (${w.why.split(":")[0]})`).join(", ")}.`] : []),
      `Justify the amount (${amount} USDC): what it is based on.`,
      ...(approval.needed ? [`It needs your owner's approval because: ${approval.why.join(" ")} Explain why this vendor is still the right call, or pick a cheaper / better-rated one.`] : []),
      "If you are re-applying after a rejection, say what you changed in response to the owner's note.",
    ] : ["No candidate can be paid. Look for another vendor, or tell your owner you could not find a trustworthy one."];
    return NextResponse.json({
      amountUsdc: amount, perPaymentLimit: LIMIT,
      recommendation: best ? { ensName: best.ensName, credit: best.credit, outcome: best.outcome, verdict: best.verdict, reasons: best.reasons } : null,
      whyNotOthers: whyNot, approval, memoHints, candidates: rows,
      howScoresWork: "credit 0-100 from paid on-chain history (independent payers, their reputation, funding-source checks, recency) and credible reviews (one vote per independent reviewer; farmed reviews penalised). >= 70 and <= limit pays instantly; 40-69 needs the owner's approval; < 40 is refused on-chain.",
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
