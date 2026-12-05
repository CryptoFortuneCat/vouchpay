// Slice 1 / step 3: wire the governed account so the agent can ONLY pay through CreditGuard.
//  guard batch: register pay / payApproved / approve schemas; whitelist CreditGuard and MockUSDC as targets
//  role batch:  AGENT role (agent wallet) + grants on OWNER / BROADCASTER for the new selectors
import "./env.js";
import {
  TxAction, GuardConfigActionType, RoleConfigActionType, GUARD_CONTROLLER_FUNCTION_SELECTORS as G, GUARD_CONTROLLER_OPERATION_TYPES as GO,
  RUNTIME_RBAC_FUNCTION_SELECTORS as R, RUNTIME_RBAC_OPERATION_TYPES as RO,
  guardConfigBatchExecutionParams, roleConfigBatchExecutionParams, encodeRegisterFunction, encodeAddTargetToWhitelist,
  encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole, resolveHandlerForSelectors,
} from "@bloxchain/sdk";
import { keccak256, toBytes, toFunctionSelector, type Hex } from "viem";
import { pub, acct, OFFICIAL } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { clients, signNew, waitInner } from "./bx.js";

const D = loadDeploy();
const A = D.account as Hex;
const { gc, rbac } = clients(A);
const P = pub as any;
const SEL = { pay: toFunctionSelector("pay(address,uint256)"), payApproved: toFunctionSelector("payApproved(address,uint256)"), approve: toFunctionSelector("approve(address,uint256)") };
const bm = (...a: number[]) => a.reduce((s, x) => s | (1 << x), 0);
const step = process.argv[2] ?? "all";

if (step === "guard" || step === "all") {
  const supported = (await gc.getSupportedFunctions()).map((s: string) => s.toLowerCase());
  const actions: any[] = [];
  const reg = (sig: string, op: string, acts: TxAction[]) => {
    if (!supported.includes(toFunctionSelector(sig))) actions.push({ actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(P, OFFICIAL.GuardControllerDefinitions, sig, op, acts) });
  };
  reg("pay(address,uint256)", "TRUSTPAY_PAY", [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE]);
  reg("payApproved(address,uint256)", "TRUSTPAY_PAY_APPROVED", [TxAction.EXECUTE_TIME_DELAY_REQUEST, TxAction.SIGN_META_APPROVE, TxAction.EXECUTE_META_APPROVE]);
  reg("approve(address,uint256)", "TOKEN_APPROVE", [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE]);
  const wl = async (sel: Hex, target: Hex) => {
    const cur = supported.includes(sel) ? (await gc.getFunctionWhitelistTargets(sel)).map((x: string) => x.toLowerCase()) : [];
    if (!cur.includes(target.toLowerCase())) actions.push({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(P, OFFICIAL.GuardControllerDefinitions, sel, target) });
  };
  await wl(SEL.pay, D.creditGuard); await wl(SEL.payApproved, D.creditGuard); await wl(SEL.approve, OFFICIAL.MockUSDC as Hex);
  console.log("guard actions:", actions.length);
  if (actions.length) {
    const params = guardConfigBatchExecutionParams(P, OFFICIAL.GuardControllerDefinitions, actions);
    const mt = await signNew(A, "DEPLOYER_PRIVATE_KEY", G.GUARD_CONFIG_BATCH_META_SELECTOR, A, G.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, params, GO.CONTROLLER_CONFIG_BATCH, 0n);
    const r = await gc.guardConfigBatchRequestAndApprove(mt, { from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 40_000_000n });
    const { receipt } = await waitInner(A, r.hash, "guard batch");
    saveDeploy({ txGuardConfig: receipt.transactionHash });
  }
}

if (step === "roles" || step === "all") {
  const AGENT_ROLE = keccak256(toBytes("TRUSTPAY_AGENT"));
  const OWNER_ROLE = keccak256(toBytes("OWNER_ROLE"));
  const BROADCASTER_ROLE = keccak256(toBytes("BROADCASTER_ROLE"));
  const roles = (await rbac.getSupportedRoles()).map((x: string) => x.toLowerCase());
  console.log("system roles present:", roles.includes(OWNER_ROLE), roles.includes(BROADCASTER_ROLE), "agent role:", roles.includes(AGENT_ROLE));
  const self = (s: Hex) => [s];
  const h = async (s: Hex) => resolveHandlerForSelectors(gc as any, s);
  const grant = (role: Hex, s: Hex, acts: number[], handlers: Hex[]) => ({ actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(P, OFFICIAL.RuntimeRBACDefinitions, role, { functionSelector: s, grantedActionsBitmap: bm(...acts), handlerForSelectors: handlers }) });
  const actions: any[] = [];
  if (!roles.includes(AGENT_ROLE)) {
    actions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(P, OFFICIAL.RuntimeRBACDefinitions, "TRUSTPAY_AGENT", 3n) });
    actions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(P, OFFICIAL.RuntimeRBACDefinitions, AGENT_ROLE, acct("AGENT_PRIVATE_KEY").address) });
    // agent: sign instant pay; request held payApproved. Handler grants for the two entry points.
    actions.push(grant(AGENT_ROLE, SEL.pay, [TxAction.SIGN_META_REQUEST_AND_APPROVE], self(SEL.pay)));
    actions.push(grant(AGENT_ROLE, G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, [TxAction.SIGN_META_REQUEST_AND_APPROVE], await h(G.REQUEST_AND_APPROVE_EXECUTION_SELECTOR)));
    actions.push(grant(AGENT_ROLE, SEL.payApproved, [TxAction.EXECUTE_TIME_DELAY_REQUEST], self(SEL.payApproved)));
    actions.push(grant(AGENT_ROLE, G.EXECUTE_WITH_TIMELOCK_SELECTOR, [TxAction.EXECUTE_TIME_DELAY_REQUEST], await h(G.EXECUTE_WITH_TIMELOCK_SELECTOR)));
    // owner: sign approval of held payments; sign token approve
    actions.push(grant(OWNER_ROLE, SEL.payApproved, [TxAction.SIGN_META_APPROVE], self(SEL.payApproved)));
    actions.push(grant(OWNER_ROLE, SEL.approve, [TxAction.SIGN_META_REQUEST_AND_APPROVE], self(SEL.approve)));
    // broadcaster: relay the signed meta-txs
    actions.push(grant(BROADCASTER_ROLE, SEL.pay, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE], self(SEL.pay)));
    actions.push(grant(BROADCASTER_ROLE, SEL.payApproved, [TxAction.EXECUTE_META_APPROVE], self(SEL.payApproved)));
    actions.push(grant(BROADCASTER_ROLE, SEL.approve, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE], self(SEL.approve)));
  }
  console.log("role actions:", actions.length);
  if (actions.length) {
    const params = roleConfigBatchExecutionParams(P, OFFICIAL.RuntimeRBACDefinitions, actions);
    const mt = await signNew(A, "DEPLOYER_PRIVATE_KEY", R.ROLE_CONFIG_BATCH_META_SELECTOR, A, R.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, params, RO.ROLE_CONFIG_BATCH, 0n);
    const r = await rbac.roleConfigBatchRequestAndApprove(mt, { from: acct("BROADCASTER_PRIVATE_KEY").address, gas: 40_000_000n });
    const { receipt } = await waitInner(A, r.hash, "role batch");
    saveDeploy({ txRoleConfig: receipt.transactionHash, agentRole: AGENT_ROLE });
  }
}
