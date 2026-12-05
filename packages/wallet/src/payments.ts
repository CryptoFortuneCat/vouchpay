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
