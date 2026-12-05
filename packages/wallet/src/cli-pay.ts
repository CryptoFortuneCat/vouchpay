// tsx src/cli-pay.ts instant|hold <payee|good|fresh|sybil> <usdc>  |  approve <txId>  |  pending
import "./env.js";
import type { Address } from "viem";
import { loadDeploy } from "./deploy-fs.js";
import { instantPay, holdPay, approveHeld, pendingPayments } from "./payments.js";

const D = loadDeploy();
const [cmd, a1, a2] = process.argv.slice(2);
const payee = (D.payees?.[a1] ?? D.agents?.[a1]?.wallet ?? a1) as Address;
const U = (s: string) => BigInt(Math.round(Number(s) * 1e6));
if (cmd === "instant") await instantPay(payee, U(a2));
else if (cmd === "hold") console.log("txId", (await holdPay(payee, U(a2))).txId);
else if (cmd === "approve") await approveHeld(BigInt(a1));
else if (cmd === "pending") console.log(await pendingPayments());
else console.log("usage: instant|hold <payee> <usdc> | approve <txId> | pending");
