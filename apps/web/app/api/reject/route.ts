import { NextResponse } from "next/server";
import { verifyMessage, keccak256, toBytes, getAddress, type Hex } from "viem";
import { writeDecision, rejectMessage, invalidateMemos, readDecisions } from "@vouchpay/wallet/src/memo";
import { notify } from "@vouchpay/wallet/src/notify";
import { clients } from "@vouchpay/wallet/src/bx";
import { deployment } from "@vouchpay/wallet/src/deployment";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const site = () => process.env.PUBLIC_URL || "https://vouchpay-i052.onrender.com";
// The owner rejects a held payment with a note. The note is signed in MetaMask (personal_sign, no gas);
// we verify the signer holds the approver role (or is the owner), then record it on-chain for the agent to read.
export async function POST(req: Request) {
  const { txId, note, signer, signature } = (await req.json()) as { txId: string; note: string; signer: string; signature: Hex };
  try {
    const who = getAddress(signer);
    const ok = await verifyMessage({ address: who, message: rejectMessage(String(txId), note), signature });
    if (!ok) return NextResponse.json({ error: "signature does not match" }, { status: 403 });
    const d = deployment as any;
    const { gc } = clients(d.account);
    const isApprover = who.toLowerCase() === d.owner.toLowerCase() || (await gc.hasRole(keccak256(toBytes("VOUCHPAY_APPROVER")), who));
    if (!isApprover) return NextResponse.json({ error: "this wallet is not an approver of the agent wallet" }, { status: 403 });
    const t: any = await gc.getTransaction(BigInt(txId));
    if (Number(t.status) !== 1) return NextResponse.json({ error: "this payment is no longer pending" }, { status: 409 });
    const prior = (await readDecisions(d.agent).catch(() => new Map())).get(String(txId));
    if (prior) return NextResponse.json({ ok: true, decisionTx: prior.decisionTx, already: true });
    const decisionTx = await writeDecision({ bloxTxId: String(txId), decision: "rejected", note, by: who, signature, at: Math.floor(Date.now() / 1000) });
    invalidateMemos();
    await notify(`❌ You rejected a payment request`, [`**Your note to the agent:** ${note}`, `The agent will read this through \`payment_status\` and adjust. The held payment can never execute.`], site(), 0x8b949e);
    return NextResponse.json({ ok: true, decisionTx });
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
