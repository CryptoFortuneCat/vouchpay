// Score ERC-8004 agents from chain data and (optionally) publish the score to CreditGuard.
//   tsx src/score-agent.ts good fresh sybil [--write]
import "./env.js";
import { score, decide, config } from "@trustpay/scoring";
import type { Address } from "viem";
import { wallet, tx, pub } from "./chain.js";
import { loadDeploy, saveDeploy } from "./deploy-fs.js";
import { buildScoreInput } from "./indexer.js";

const D = loadDeploy();
export const scoringConfig = { ...config, SEED_TRUSTED: (D.seedTrusted ?? []).map((a: string) => a.toLowerCase()) };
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
    out[n] = { agentId: id.toString(), payee: input.payee, score: result.score, breakdown: b, at: input.now };
    if (input.registered) toWrite.push([input.payee as Address, result.score]);
  }
  if (write && toWrite.length) {
    const h = await wallet("SCORER_PRIVATE_KEY").writeContract({ address: D.creditGuard, abi: GUARD_ABI, functionName: "setScores", args: [toWrite.map((x) => x[0]), toWrite.map((x) => x[1])] });
    await pub.waitForTransactionReceipt({ hash: h });
    console.log("\nCreditGuard.setScores", tx(h));
    saveDeploy({ txScoresFromChain: h });
  }
  const { writeFileSync } = await import("node:fs");
  writeFileSync(new URL("../../../deployments/scores.json", import.meta.url), JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}
