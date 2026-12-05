import { NextResponse } from "next/server";
import { AGENTS, liveScore } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const j = (v: any) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = sp.get("ens") ?? sp.get("agent");
  try {
    if (q) return NextResponse.json(j(await liveScore(q)));
    return NextResponse.json(j(await Promise.all(AGENTS.map((a) => liveScore(a)))));
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
