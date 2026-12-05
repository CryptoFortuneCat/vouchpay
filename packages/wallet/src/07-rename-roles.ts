// Rename Bloxchain roles to the VouchPay brand: create VOUCHPAY_AGENT (same grants, agent wallet) and
// VOUCHPAY_APPROVER (same grants, no wallet yet — the human adds their own via 04-add-approver.ts),
// then remove TRUSTPAY_AGENT. TRUSTPAY_APPROVER is removed by 04-add-approver.ts once the human has moved over.
import "./env.js";
import { TxAction, RoleConfigActionType, GUARD_CONTROLLER_FUNCTION_SELECTORS as G, RUNTIME_RBAC_FUNCTION_SELECTORS as R, RUNTIME_RBAC_OPERATION_TYPES as RO, roleConfigBatchExecutionParams, encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole, encodeRemoveRole, resolveHandlerForSelectors } from "@bloxchain/sdk";
import { keccak256, toBytes, type Hex } from "viem";
import { pub, acct, OFFICIAL } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { clients, signNew, waitInner } from "./bx.js";
import { SEL } from "./payments.js";

const D = loadDeploy(); const A = D.account as Hex; const P = pub as any;
const { gc, rbac } = clients(A);
const H = (n: string) => keccak256(toBytes(n));
const roles = (await rbac.getSupportedRoles()).map((x: string) => x.toLowerCase());
const has = (n: string) => roles.includes(H(n));
const grant = (role: Hex, s: Hex, acts: number[], handlers: Hex[]) => ({ actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(P, OFFICIAL.RuntimeRBACDefinitions, role, { functionSelector: s, grantedActionsBitmap: acts.reduce((m, a) => m | (1 << a), 0), handlerForSelectors: handlers }) });
const h = (s: Hex) => resolveHandlerForSelectors(gc as any, s);
const actions: any[] = [];
if (!has("VOUCHPAY_AGENT")) {
  const AG = H("VOUCHPAY_AGENT");
  actions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(P, OFFICIAL.RuntimeRBACDefinitions, "VOUCHPAY_AGENT", 3n) });
  actions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(P, OFFICIAL.RuntimeRBACDefinitions, AG, acct("AGENT_PRIVATE_KEY").address) });
  actions.push(grant(AG, SEL.pay, [TxAction.SIGN_META_REQUEST_AND_APPROVE], [SEL.pay]));
  actions.push(grant(AG, G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, [TxAction.SIGN_META_REQUEST_AND_APPROVE], await h(G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR)));
  actions.push(grant(AG, SEL.payApproved, [TxAction.EXECUTE_TIME_DELAY_REQUEST], [SEL.payApproved]));
  actions.push(grant(AG, G.EXECUTE_WITH_TIMELOCK_SELECTOR, [TxAction.EXECUTE_TIME_DELAY_REQUEST], await h(G.EXECUTE_WITH_TIMELOCK_SELECTOR)));
}
if (!has("VOUCHPAY_APPROVER")) {
  const AP = H("VOUCHPAY_APPROVER");
  actions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(P, OFFICIAL.RuntimeRBACDefinitions, "VOUCHPAY_APPROVER", 3n) });
  actions.push(grant(AP, SEL.payApproved, [TxAction.SIGN_META_APPROVE], [SEL.payApproved]));
  actions.push(grant(AP, G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR, [TxAction.SIGN_META_APPROVE], await h(G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR)));
}
if (has("TRUSTPAY_AGENT")) actions.push({ actionType: RoleConfigActionType.REMOVE_ROLE, data: encodeRemoveRole(P, OFFICIAL.RuntimeRBACDefinitions, H("TRUSTPAY_AGENT")) });
console.log("actions", actions.length);
if (actions.length) {
  const params = roleConfigBatchExecutionParams(P, OFFICIAL.RuntimeRBACDefinitions, actions);
  const mt = await signNew(A, "DEPLOYER_PRIVATE_KEY", R.ROLE_CONFIG_BATCH_META_SELECTOR, A, R.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, params, RO.ROLE_CONFIG_BATCH, 0n);
  const r = await rbac.roleConfigBatchRequestAndApprove(mt, { from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 40_000_000n });
  const { receipt, inner } = await waitInner(A, r.hash, "rename roles");
  if (inner?.[0]?.statusName !== "COMPLETED") throw new Error("role batch did not complete");
  saveDeploy({ agentRole: H("VOUCHPAY_AGENT"), approverRole: H("VOUCHPAY_APPROVER"), txRenameRoles: receipt.transactionHash });
}
