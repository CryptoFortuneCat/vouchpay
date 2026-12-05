import { NextResponse } from "next/server";
import { overview } from "@vouchpay/wallet/src/overview";
export const dynamic = "force-dynamic";
// payment_status for agents: approved (paid) / rejected (with the owner's note) / pending / refused
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("txId");
  try {
    const ov: any = await overview();
    const all = [...ov.pending, ...ov.recent];
    const rows = id ? all.filter((r) => r.id === id) : ov.pending.concat(ov.recent.filter((r: any) => r.status === "rejected")).slice(0, 10);
    return NextResponse.json(rows.map((r: any) => ({
      txId: r.id, payee: r.payeeEns ?? r.payee, amountUsdc: r.amount, status: r.status === "paid" ? (r.path === "held" ? "approved_and_paid" : "paid") : r.status,
      ownerNote: r.decision?.note, task: r.memo?.task, service: r.memo?.service,
    })));
  } catch (e: any) { return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 }); }
}
