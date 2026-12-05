import { NextResponse } from "next/server";
import { pendingPayments } from "@vouchpay/wallet/src/payments";
import { decodeAbiParameters } from "viem";
import { deployment } from "@vouchpay/wallet/src/deployment";
const d = deployment as any;
const ensOf = (a: string) => { const k = Object.keys(d.agents ?? {}).find((k) => d.agents[k].wallet.toLowerCase() === a.toLowerCase()); return k ? d.ens?.subnames?.[k] : undefined; };
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const p = await pendingPayments();
    return NextResponse.json(p.map(({ id, tx }: any) => {
      let payee = "", amount = 0;
      try { const [a, v] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], tx.params.executionParams); payee = a; amount = Number(v) / 1e6; } catch {}
      return { id: id.toString(), payee, payeeEns: payee ? ensOf(payee) : undefined, amount, requester: tx.params.requester, releaseTime: Number(tx.releaseTime) };
    }));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
