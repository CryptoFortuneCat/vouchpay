import { NextResponse } from "next/server";
import { overview } from "@vouchpay/wallet/src/overview";
import { explainDecision } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const j = (v: any) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
export async function GET() {
  try {
    const ov: any = await overview();
    ov.pending = await Promise.all(ov.pending.map(async (r: any) => ({ ...r, explain: await explainDecision(r.payeeEns ?? r.payee, r.amount, r.score, ov.perPaymentLimit).catch(() => null) })));
    return NextResponse.json(j(ov));
  } catch (e: any) { return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 }); }
}
