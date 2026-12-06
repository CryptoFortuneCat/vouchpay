// Score ERC-8004 agents from chain data and (optionally) publish the score to CreditGuard.
//   tsx src/score-agent.ts good fresh sybil [--write]
import "./env.js";
import { score, decide, config } from "@vouchpay/scoring";
import type { Address } from "viem";
import { wallet, tx, pub } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { buildScoreInput } from "./indexer.js";
import { call } from "./ens.js";
import PR from "./abi/PermissionedResolver.js";

const D = loadDeploy();
export const scoringConfig = { ...config, SEED_TRUSTED: (D.seedTrusted ?? []).map((a: string) => a.toLowerCase()), ...(process.env.SIM_NO_LOCKSTEP ? { LOCKSTEP_MIN: 1e9 } : {}) };
const GUARD_ABI = [{ type: "function", name: "setScores", stateMutability: "nonpayable", inputs: [{ name: "payees", type: "address[]" }, { name: "s", type: "uint8[]" }], outputs: [] }] as const;

export async function scoreAgent(agentId: bigint) {
  const input = await buildScoreInput(agentId);
  return { input, result: score(input, scoringConfig) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const write = process.argv.includes("--write");
  const out: Record<string, any> = {};
  const toWrite: [Address, number][] = [];
  for (const n of names) {
    const id = BigInt(D.agents?.[n]?.agentId ?? n);
    const { input, result } = await scoreAgent(id);
    const b = result.breakdown;
    console.log(`\n== ${n} (agentId ${id}) payee ${input.payee}`);
    console.log(`score ${result.score} → ${decide(result.score, 1, 10, input.registered)} | raw feedback ${b.rawFeedback?.count} reviews avg ${b.rawFeedback?.avg}`);
    console.log(" points", JSON.stringify(b.points));
    for (const k of ["rule1_amount", "rule2_distinctPayers", "rule3_payerRep", "rule4_funding", "rule5_decay"] as const) console.log(` ${k}: ${(b as any)[k].note}`);
    console.log(" customers", JSON.stringify(b.customers));
    out[n] = { agentId: id.toString(), payee: input.payee, score: result.score, breakdown: b, at: input.now };
    if (input.registered) toWrite.push([input.payee as Address, result.score]);
  }
  if (write && toWrite.length) {
    const h = await wallet("SCORER_PRIVATE_KEY").writeContract({ address: D.creditGuard, abi: GUARD_ABI, functionName: "setScores", args: [toWrite.map((x) => x[0]), toWrite.map((x) => x[1])] });
    await pub.waitForTransactionReceipt({ hash: h });
    console.log("\nCreditGuard.setScores", tx(h));
    saveDeploy({ txScoresFromChain: h });
    // ENS writeback: the scorer holds ROLE_SET_TEXT only for these two keys (Enhanced Access Control)
    if (D.ens?.resolver) {
      const calls = names.filter((n) => D.ens.subnames?.[n] && out[n]).flatMap((n) => [
        call.text(D.ens.subnames[n], "vouchpay.score", String(out[n].score)),
        call.text(D.ens.subnames[n], "vouchpay.decision", out[n].score >= 70 ? "allow" : out[n].score >= 40 ? "pending" : "reject"),
      ]);
      if (calls.length) {
        const h2 = await wallet("SCORER_PRIVATE_KEY").writeContract({ address: D.ens.resolver, abi: PR, functionName: "multicall", args: [calls] });
        await pub.waitForTransactionReceipt({ hash: h2 });
        console.log("ENS vouchpay.score writeback", tx(h2));
        saveDeploy({ txEnsScores: h2 });
      }
    }
  }
  const { writeFileSync } = await import("node:fs");
  writeFileSync(new URL("../../../deployments/scores.json", import.meta.url), JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}
