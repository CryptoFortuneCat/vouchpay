import { NextResponse } from "next/server";
import { instantPay, holdPay, feedbackAfterPayment } from "@trustpay/wallet/src/payments";
import { onChainCheck, resolveTarget } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

let last = 0;
export async function POST(req: Request) {
  const { agent, ens, amount } = (await req.json()) as { agent?: string; ens?: string; amount: number };
  const t = await resolveTarget(ens ?? agent ?? "");
  if (!t.address) return NextResponse.json({ error: `could not resolve ${ens ?? agent} to an address` }, { status: 400 });
  const a = { wallet: t.address };
  const amt = Math.min(Math.max(Number(amount) || 1, 0.01), 50); // demo cap
  if (Date.now() - last < 8_000) return NextResponse.json({ error: "one payment at a time — try again in a few seconds" }, { status: 429 });
  last = Date.now();
  const units = BigInt(Math.round(amt * 1e6));
  const pre = await onChainCheck(a.wallet, units);
  try {
    if (pre.decision === "pending") {
      const r = await holdPay(a.wallet, units);
      return NextResponse.json({ path: "hold", pre, hash: r.receipt.transactionHash, txId: r.txId?.toString(), status: "PENDING" });
    }
    // allow → instant pay succeeds; reject → we still submit, so the refusal is recorded on-chain by CreditGuard
    const r = await instantPay(a.wallet, units);
    const inner = r.inner?.[0] ?? {};
    let feedbackTx: string | undefined;
    if (inner.statusName === "COMPLETED" && t.agentId) feedbackTx = await feedbackAfterPayment(BigInt(t.agentId), r.receipt.transactionHash).catch(() => undefined);
    return NextResponse.json({ path: "instant", pre, feedbackTx, hash: r.receipt.transactionHash, status: inner.statusName ?? "UNKNOWN", txId: inner.txId?.toString?.() ?? inner.txId, revert: inner.failure?.raw });
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message, pre }, { status: 500 });
  }
}
