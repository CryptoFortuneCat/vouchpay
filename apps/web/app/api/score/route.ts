import { NextResponse } from "next/server";
import { AGENTS, liveScore, type AgentKey } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const j = (v: any) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
export async function GET(req: Request) {
  const k = new URL(req.url).searchParams.get("agent") as AgentKey | null;
  try {
    if (k) return NextResponse.json(j(await liveScore(k)));
    return NextResponse.json(j(await Promise.all(AGENTS.map(liveScore))));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
