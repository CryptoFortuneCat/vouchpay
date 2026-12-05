import { NextResponse } from "next/server";
import { keccak256, toBytes, getAddress } from "viem";
import { clients } from "@vouchpay/wallet/src/bx";
import { deployment } from "@vouchpay/wallet/src/deployment";
export const dynamic = "force-dynamic";
// Is this wallet allowed to approve / reject held payments?
export async function GET(req: Request) {
  const d = deployment as any;
  try {
    const a = getAddress(new URL(req.url).searchParams.get("address") ?? "");
    const { gc } = clients(d.account);
    const ok = a.toLowerCase() === d.owner.toLowerCase() || (await gc.hasRole(keccak256(toBytes("VOUCHPAY_APPROVER")), a));
    return NextResponse.json({ address: a, isApprover: ok, expected: d.approver });
  } catch (e: any) { return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 400 }); }
}
