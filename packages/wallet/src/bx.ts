// Thin helpers around @bloxchain/sdk for the VouchPay governed account.
import { GuardController, RuntimeRBAC, MetaTransactionSigner, TxAction, type MetaTransaction } from "@bloxchain/sdk";
import { parseGwei, type Address, type Hex } from "viem";
import { pub, wallet, acct, key, chain, tx } from "./chain.js";
import { deployment } from "./deployment.js";

export const MAX_GAS_PRICE = parseGwei("5");

export function clients(account: Address, sender = "BROADCASTER_PRIVATE_KEY") {
  const w = wallet(sender) as any;
  return {
    gc: new GuardController(pub as any, w, account, chain, deployment.owner),
    rbac: new RuntimeRBAC(pub as any, w, account, chain, deployment.owner),
  };
}

/** Build + sign a "request and approve" meta-tx (new tx) with signerKey. */
export async function signNew(account: Address, signerKey: string, handlerSelector: Hex, target: Address, executionSelector: Hex, params: Hex, operationType: Hex, gasLimit = 0n): Promise<MetaTransaction> {
  const { gc } = clients(account);
  const signer = acct(signerKey).address;
  const mp = await gc.createMetaTxParams(account, handlerSelector, TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n, MAX_GAS_PRICE, signer);
  const un = await gc.generateUnsignedMetaTransactionForNew(signer, target, 0n, gasLimit, operationType, executionSelector, params, mp);
  return new MetaTransactionSigner(pub as any, undefined, account, chain).signMetaTransaction(un, signer, key(signerKey));
}

/** Build + sign an approval meta-tx for an existing pending txId. */
export async function signApprove(account: Address, signerKey: string, handlerSelector: Hex, txId: bigint): Promise<MetaTransaction> {
  const { gc } = clients(account);
  const signer = acct(signerKey).address;
  const mp = await gc.createMetaTxParams(account, handlerSelector, TxAction.SIGN_META_APPROVE, 3600n, MAX_GAS_PRICE, signer);
  const un = await gc.generateUnsignedMetaTransactionForExisting(txId, mp);
  return new MetaTransactionSigner(pub as any, undefined, account, chain).signMetaTransaction(un, signer, key(signerKey));
}

export async function waitInner(account: Address, hash: Hex, label: string) {
  const r = await pub.waitForTransactionReceipt({ hash });
  const { gc } = clients(account);
  let inner: any[] = [];
  try { inner = gc.readInnerOutcomes(r as any); } catch (e: any) { inner = [{ err: e.message }]; }
  console.log(label, r.status, tx(hash), JSON.stringify(inner, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return { receipt: r, inner };
}
