import { NextResponse } from "next/server";
import { approveHeld, relayApproval, fromJson } from "@trustpay/wallet/src/payments";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const out = (r: any) => { const inner = r.inner?.[0] ?? {}; return NextResponse.json({ hash: r.receipt.transactionHash, status: inner.statusName ?? "UNKNOWN", revert: inner.failure?.raw }); };
// Two ways to approve a held payment:
//  1. { unsigned, signature }: a human approver signed in MetaMask (TRUSTPAY_APPROVER role); we only relay.
//     The contract verifies the signature and role — the server cannot approve on its own this way.
//  2. { txId, passcode }: fallback demo path, the owner key on the server signs (passcode-protected).
export async function POST(req: Request) {
  const body = await req.json();
  try {
    if (body.signature) return out(await relayApproval(fromJson(body.unsigned), body.signature));
    if (!process.env.APPROVER_PASSCODE || body.passcode !== process.env.APPROVER_PASSCODE) return NextResponse.json({ error: "wrong approver passcode" }, { status: 403 });
    return out(await approveHeld(BigInt(body.txId)));
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
