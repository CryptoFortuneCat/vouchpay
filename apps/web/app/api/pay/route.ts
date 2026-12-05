import { NextResponse } from "next/server";
import { instantPay, holdPay, feedbackAfterPayment } from "@vouchpay/wallet/src/payments";
import { writeMemo, invalidateMemos, type Memo } from "@vouchpay/wallet/src/memo";
import { notify } from "@vouchpay/wallet/src/notify";
import { overview } from "@vouchpay/wallet/src/overview";
import { onChainCheck, resolveTarget, explainDecision } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = { agent?: string; ens?: string; amount: number; memo?: Partial<Memo> };
let last = 0;
const site = () => process.env.PUBLIC_URL || "https://vouchpay-i052.onrender.com";

export async function POST(req: Request) {
  const { agent, ens, amount, memo } = (await req.json()) as Body;
  const t = await resolveTarget(ens ?? agent ?? "");
  if (!t.address) return NextResponse.json({ error: `could not resolve ${ens ?? agent} to an address` }, { status: 400 });
  const amt = Math.min(Math.max(Number(amount) || 1, 0.01), 50); // demo cap
  if (Date.now() - last < 8_000) return NextResponse.json({ error: "one payment at a time — try again in a few seconds" }, { status: 429 });
  last = Date.now();
  const units = BigInt(Math.round(amt * 1e6));
  const pre = await onChainCheck(t.address, units);
  const name = t.ens ?? t.address;
  const legacy = [memo?.service, memo?.whyThisOne].filter(Boolean).join(". ");
  const m: Memo = {
    payee: t.address, payeeEns: t.ens, amountUsdc: amt, score: pre.score,
    reason: (memo?.reason || legacy || "(no reason given)").slice(0, 1200),
    ...(memo?.title ? { title: String(memo.title).slice(0, 80) } : {}),
  };
  try {
    let out: any;
    if (pre.decision === "pending") {
      const r = await holdPay(t.address, units);
      out = { path: "hold", pre, hash: r.receipt.transactionHash, txId: r.txId?.toString(), status: "PENDING" };
    } else {
      // allow → instant pay succeeds; reject → we still submit, so the refusal is recorded on-chain by CreditGuard
      const r = await instantPay(t.address, units);
      const inner = r.inner?.[0] ?? {};
      out = { path: "instant", pre, hash: r.receipt.transactionHash, status: inner.statusName ?? "UNKNOWN", txId: inner.txId?.toString?.() ?? inner.txId, revert: inner.failure?.raw };
      if (out.status === "COMPLETED" && t.agentId) out.feedbackTx = await feedbackAfterPayment(BigInt(t.agentId), r.receipt.transactionHash).catch(() => undefined);
    }
    if (out.txId) { out.memoTx = await writeMemo({ ...m, bloxTxId: String(out.txId) }).catch(() => undefined); invalidateMemos(); }
    // owner alerts
    if (out.path === "hold" || out.status !== "COMPLETED") {
      const ex = await explainDecision(t.ens ?? t.address, amt, pre.score, 10).catch(() => null);
      const lines = [`Credit **${pre.score}/100** · Risk **${ex?.risk ?? "?"}**`, `*VouchPay: ${ex?.fact ?? "—"}*`, `> ${m.reason}`];
      const host = site().replace(/^https?:\/\//, "");
      if (out.path === "hold") await notify(`🟠 Approval needed: ${amt} USDC → ${name}`, [...lines, `📱 On your phone: [open in MetaMask app](https://metamask.app.link/dapp/${host}/)`], `${site()}/#pending`);
      else await notify(`⛔ Blocked on-chain: ${amt} USDC → ${name}`, lines, `${site()}/`, 0xf85149);
    }
    const ov = await overview().catch(() => null);
    if (ov?.low) await notify(`🔴 Wallet low: ${ov.balance.toFixed(2)} USDC left`, [`Below your ${ov.lowBalanceThreshold} USDC threshold${ov.runwayPayments != null ? ` — about ${ov.runwayPayments} more payments` : ""}.`, `Top up so your agent doesn't stall.`], `${site()}/#topup`, 0xf85149);
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message, pre }, { status: 500 });
  }
}
