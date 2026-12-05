import { NextResponse } from "next/server";
import { overview } from "@vouchpay/wallet/src/overview";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const j = (v: any) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
export async function GET() {
  try { return NextResponse.json(j(await overview())); }
  catch (e: any) { return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 }); }
}
