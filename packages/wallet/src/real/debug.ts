// Print the full breakdown for cached real agents:  tsx src/real/debug.ts <agentId>...
import { readFileSync } from "node:fs";
import { score, explain, config } from "@vouchpay/scoring";
const I = JSON.parse(readFileSync("../../data/ethereum-inputs.json", "utf8"));
for (const id of process.argv.slice(2)) {
  const x = I[id];
  if (!x) { console.log(id, "not cached"); continue; }
  const r = score(x.input, config);
  const e = explain(r);
  const b = r.breakdown;
  console.log(`\n#${id} ${x.extra.name} score ${r.score} ${e.headline}`, JSON.stringify(b.points));
  console.log(" payers:", b.payers.slice(0, 8).map((p) => `${p.payer.slice(0, 8)} $${p.total} rep${p.rep} decay${p.decay} [${p.flags}]`).join(" | "));
  console.log(" reviews:", b.rule6_reviews.note);
  console.log(" reasons:", e.reasons.join(" / "));
}
