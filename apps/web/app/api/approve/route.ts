import { NextResponse } from "next/server";
import { approveHeld } from "@trustpay/wallet/src/payments";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// Demo approval: the owner key lives server-side; a passcode keeps random visitors from approving.
export async function POST(req: Request) {
  const { txId, passcode } = (await req.json()) as { txId: string; passcode?: string };
  if (process.env.APPROVER_PASSCODE && passcode !== process.env.APPROVER_PASSCODE) return NextResponse.json({ error: "wrong approver passcode" }, { status: 403 });
  try {
    const r = await approveHeld(BigInt(txId));
    const inner = r.inner?.[0] ?? {};
    return NextResponse.json({ hash: r.receipt.transactionHash, status: inner.statusName ?? "UNKNOWN", revert: inner.failure?.raw });
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
