// Governed payments through the Bloxchain account + CreditGuard (library; used by CLI, web API and MCP).
import { GUARD_CONTROLLER_FUNCTION_SELECTORS as G } from "@bloxchain/sdk";
import { encodeAbiParameters, keccak256, toBytes, toFunctionSelector, maxUint256, type Address } from "viem";
import { acct, OFFICIAL } from "./chain.js";
import { clients, signNew, signApprove, waitInner } from "./bx.js";
import { deployment } from "./deployment.js";

export const SEL = { pay: toFunctionSelector("pay(address,uint256)"), payApproved: toFunctionSelector("payApproved(address,uint256)"), approve: toFunctionSelector("approve(address,uint256)") };
export const OP = { pay: keccak256(toBytes("TRUSTPAY_PAY")), payApproved: keccak256(toBytes("TRUSTPAY_PAY_APPROVED")), approve: keccak256(toBytes("TOKEN_APPROVE")) };
const args = (payee: Address, amt: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [payee, amt]);
const bcast = () => ({ from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 3_000_000n });
const A = () => deployment.account;

/** Agent-signed instant payment (CreditGuard.pay): succeeds only for score >= 70 within the limit. */
export async function instantPay(payee: Address, amount: bigint) {
  const mt = await signNew(A(), "AGENT_PRIVATE_KEY", G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, deployment.creditGuard, SEL.pay, args(payee, amount), OP.pay, 500_000n);
  const r = await clients(A()).gc.requestAndApproveExecution(mt, bcast());
  return waitInner(A(), r.hash, `instant pay ${payee} ${amount}`);
}

/** Agent requests a held payment (CreditGuard.payApproved); returns the pending txId. */
export async function holdPay(payee: Address, amount: bigint) {
  const { gc } = clients(A(), "AGENT_PRIVATE_KEY");
  const r = await gc.executeWithTimeLock(deployment.creditGuard, 0n, SEL.payApproved, args(payee, amount), 500_000n, OP.payApproved, { from: acct("AGENT_PRIVATE_KEY").address, gas: 3_000_000n });
  const out = await waitInner(A(), r.hash, `hold request ${payee} ${amount}`);
  const pending = await clients(A()).gc.getPendingTransactions();
  return { ...out, txId: pending.length ? pending[pending.length - 1] : undefined };
}

/** Owner (or an approver role) signs approval of a held payment; broadcaster relays. No timelock wait. */
export async function approveHeld(txId: bigint, signerKey = "DEPLOYER_PRIVATE_KEY") {
  const mt = await signApprove(A(), signerKey, G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR, txId);
  const r = await clients(A()).gc.approveTimeLockExecutionWithMetaTx(mt, bcast());
  return waitInner(A(), r.hash, `approve held tx ${txId}`);
}

export async function pendingPayments() {
  const { gc } = clients(A());
  const ids = await gc.getPendingTransactions();
  return Promise.all(ids.map(async (id: bigint) => ({ id, tx: await gc.getTransaction(id) })));
}

/** One-time: let CreditGuard pull MockUSDC from the account (owner-signed). */
export async function setupAllowance() {
  const mt = await signNew(A(), "DEPLOYER_PRIVATE_KEY", G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, OFFICIAL.MockUSDC as Address, SEL.approve, args(deployment.creditGuard, maxUint256), OP.approve, 200_000n);
  const r = await clients(A()).gc.requestAndApproveExecution(mt, bcast());
  return waitInner(A(), r.hash, "approve CreditGuard allowance");
}

/** Human approver flow (MetaMask): server prepares EIP-712 typed data, the browser signs, server relays. */
export async function prepareApproval(txId: bigint, signer: Address) {
  const { gc } = clients(A());
  const { TxAction, MetaTransactionSigner } = await import("@bloxchain/sdk");
  const { MAX_GAS_PRICE } = await import("./bx.js");
  const { pub, chain } = await import("./chain.js");
  const mp = await gc.createMetaTxParams(A(), G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR, TxAction.SIGN_META_APPROVE, 3600n, MAX_GAS_PRICE, signer);
  const unsigned = await gc.generateUnsignedMetaTransactionForExisting(txId, mp);
  const typedData = await new MetaTransactionSigner(pub as any, undefined, A(), chain).buildTypedData(unsigned);
  return { unsigned, typedData };
}

export async function relayApproval(unsigned: any, signature: `0x${string}`) {
  const r = await clients(A()).gc.approveTimeLockExecutionWithMetaTx({ ...unsigned, signature }, bcast());
  return waitInner(A(), r.hash, `approve (human signer)`);
}

/** JSON helpers that keep bigints round-trippable between server and browser. */
export const toJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? { __big: x.toString() } : x)));
export const fromJson = (v: unknown): any => JSON.parse(JSON.stringify(v), (_, x) => (x && typeof x === "object" && "__big" in x ? BigInt(x.__big) : x));
export const plainJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

/** Close the loop: after a settled payment the paying agent leaves ERC-8004 feedback that cites the payment tx. */
export async function feedbackAfterPayment(agentId: bigint, paymentTx: `0x${string}`, value = 90) {
  const { wallet, pub, ERC8004 } = await import("./chain.js");
  const { default: ReputationAbi } = await import("./abi/ReputationRegistry.js");
  const h = await wallet("AGENT_PRIVATE_KEY").writeContract({ address: ERC8004.reputation, abi: ReputationAbi, functionName: "giveFeedback", args: [agentId, BigInt(value), 0, "quality", "paid", "", `eip155:11155111:tx/${paymentTx}`, ("0x" + "00".repeat(32)) as `0x${string}`] });
  await pub.waitForTransactionReceipt({ hash: h });
  return h;
}
