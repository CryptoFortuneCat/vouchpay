// Adds a human approver (MetaMask) to VOUCHPAY_APPROVER: may sign approvals of held payments (payApproved) — nothing else.
// Also removes the legacy TRUSTPAY_APPROVER role (pre-rename) if it still exists.
//   tsx src/04-add-approver.ts 0xApproverAddress
import "./env.js";
import { TxAction, RoleConfigActionType, GUARD_CONTROLLER_FUNCTION_SELECTORS as G, RUNTIME_RBAC_FUNCTION_SELECTORS as R, RUNTIME_RBAC_OPERATION_TYPES as RO, roleConfigBatchExecutionParams, encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole, encodeRemoveRole, resolveHandlerForSelectors } from "@bloxchain/sdk";
import { keccak256, toBytes, getAddress, type Hex } from "viem";
import { pub, acct, OFFICIAL } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { clients, signNew, waitInner } from "./bx.js";
import { SEL } from "./payments.js";

const who = getAddress(process.argv[2]);
const D = loadDeploy();
const A = D.account as Hex;
const P = pub as any;
const { gc, rbac } = clients(A);
const ROLE = keccak256(toBytes("VOUCHPAY_APPROVER"));
const LEGACY = keccak256(toBytes("TRUSTPAY_APPROVER"));
const roles = (await rbac.getSupportedRoles()).map((x: string) => x.toLowerCase());
const grant = (s: Hex, acts: number[], handlers: Hex[]) => ({
  actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
  data: encodeAddFunctionToRole(P, OFFICIAL.RuntimeRBACDefinitions, ROLE, { functionSelector: s, grantedActionsBitmap: acts.reduce((m, a) => m | (1 << a), 0), handlerForSelectors: handlers }),
});
const actions: any[] = [];
if (!roles.includes(ROLE)) {
  actions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(P, OFFICIAL.RuntimeRBACDefinitions, "VOUCHPAY_APPROVER", 3n) });
  actions.push(grant(SEL.payApproved, [TxAction.SIGN_META_APPROVE], [SEL.payApproved]));
  actions.push(grant(G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR, [TxAction.SIGN_META_APPROVE], await resolveHandlerForSelectors(gc as any, G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR)));
}
actions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(P, OFFICIAL.RuntimeRBACDefinitions, ROLE, who) });
if (roles.includes(LEGACY)) actions.push({ actionType: RoleConfigActionType.REMOVE_ROLE, data: encodeRemoveRole(P, OFFICIAL.RuntimeRBACDefinitions, LEGACY) });
const params = roleConfigBatchExecutionParams(P, OFFICIAL.RuntimeRBACDefinitions, actions);
const mt = await signNew(A, "DEPLOYER_PRIVATE_KEY", R.ROLE_CONFIG_BATCH_META_SELECTOR, A, R.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, params, RO.ROLE_CONFIG_BATCH, 0n);
const r = await rbac.roleConfigBatchRequestAndApprove(mt, { from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 40_000_000n });
const { receipt } = await waitInner(A, r.hash, "approver role");
saveDeploy({ approver: who, approverRole: ROLE, txApproverRole: receipt.transactionHash });
