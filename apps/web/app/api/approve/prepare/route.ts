import { NextResponse } from "next/server";
import { getAddress } from "viem";
import { prepareApproval, toJson, plainJson } from "@vouchpay/wallet/src/payments";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const { txId, signer } = await req.json();
  try {
    const { unsigned, typedData } = await prepareApproval(BigInt(txId), getAddress(signer));
    return NextResponse.json({ unsigned: toJson(unsigned), typedData: plainJson(typedData) });
  } catch (e: any) {
    return NextResponse.json({ error: e.shortMessage ?? e.message }, { status: 500 });
  }
}
