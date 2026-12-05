// TrustPay governed payments through the Bloxchain account + CreditGuard.
//   tsx src/pay.ts setup-allowance            owner lets CreditGuard pull MockUSDC from the account
//   tsx src/pay.ts instant <payee> <usdc>     agent-signed instant pay (allowed only if score >= 70, within limit)
//   tsx src/pay.ts hold <payee> <usdc>        agent requests a held payment (needs owner approval)
//   tsx src/pay.ts approve <txId>             owner approves a held payment (meta-tx, no timelock wait)
import { GUARD_CONTROLLER_FUNCTION_SELECTORS as G } from "@bloxchain/sdk";
import { encodeAbiParameters, keccak256, toBytes, toFunctionSelector, parseAbi, maxUint256, type Hex, type Address } from "viem";
import { pub, acct, wallet, OFFICIAL, loadDeploy, saveDeploy, tx } from "./chain.js";
import { clients, signNew, signApprove, waitInner } from "./bx.js";

const D = loadDeploy();
const A = D.account as Address;
const SEL = { pay: toFunctionSelector("pay(address,uint256)"), payApproved: toFunctionSelector("payApproved(address,uint256)"), approve: toFunctionSelector("approve(address,uint256)") };
const OP = { pay: keccak256(toBytes("TRUSTPAY_PAY")), payApproved: keccak256(toBytes("TRUSTPAY_PAY_APPROVED")), approve: keccak256(toBytes("TOKEN_APPROVE")) };
const U = (s: string) => BigInt(Math.round(Number(s) * 1e6));
const args = (payee: Address, amt: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [payee, amt]);
const BCAST = { from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 3_000_000n };

export async function instantPay(payee: Address, amount: bigint) {
  const mt = await signNew(A, "AGENT_PRIVATE_KEY", G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, D.creditGuard, SEL.pay, args(payee, amount), OP.pay, 500_000n);
  const { gc } = clients(A);
  const r = await gc.requestAndApproveExecution(mt, BCAST);
  return waitInner(A, r.hash, `instant pay ${payee} ${amount}`);
}

export async function holdPay(payee: Address, amount: bigint) {
  const { gc } = clients(A, "AGENT_PRIVATE_KEY");
  const r = await gc.executeWithTimeLock(D.creditGuard, 0n, SEL.payApproved, args(payee, amount), 500_000n, OP.payApproved, { from: acct("AGENT_PRIVATE_KEY").address, gas: 3_000_000n });
  return waitInner(A, r.hash, `hold request ${payee} ${amount}`);
}

export async function approveHeld(txId: bigint, signerKey = "DEPLOYER_PRIVATE_KEY") {
  const mt = await signApprove(A, signerKey, G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR, txId);
  const { gc } = clients(A);
  const r = await gc.approveTimeLockExecutionWithMetaTx(mt, BCAST);
  return waitInner(A, r.hash, `approve held tx ${txId}`);
}

async function setupAllowance() {
  const mt = await signNew(A, "DEPLOYER_PRIVATE_KEY", G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, OFFICIAL.MockUSDC as Address, SEL.approve, args(D.creditGuard, maxUint256), OP.approve, 200_000n);
  const { gc } = clients(A);
  const r = await gc.requestAndApproveExecution(mt, BCAST);
  const { receipt } = await waitInner(A, r.hash, "approve CreditGuard allowance");
  saveDeploy({ txAllowance: receipt.transactionHash });
}

const usdc = parseAbi(["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"]);
const bal = (a: Address) => pub.readContract({ address: OFFICIAL.MockUSDC as Address, abi: usdc, functionName: "balanceOf", args: [a] });

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a1, a2] = process.argv.slice(2);
  const payee = (D.payees?.[a1] ?? a1) as Address;
  if (cmd === "setup-allowance") await setupAllowance();
  else if (cmd === "instant") { console.log("payee before", await bal(payee)); await instantPay(payee, U(a2)); console.log("payee after", await bal(payee)); }
  else if (cmd === "hold") await holdPay(payee, U(a2));
  else if (cmd === "approve") { await approveHeld(BigInt(a1)); }
  else console.log("usage: setup-allowance | instant <payee|good|fresh|sybil> <usdc> | hold <payee> <usdc> | approve <txId>");
}
