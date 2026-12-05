// Adds fresh testnet keys to ../../.env if missing. Prints addresses only.
import { readFileSync, appendFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const path = new URL("../../../.env", import.meta.url);
const env = readFileSync(path, "utf8");
for (const k of process.argv.slice(2)) {
  if (new RegExp(`^${k}=`, "m").test(env)) continue;
  const pk = generatePrivateKey();
  appendFileSync(path, `\n${k}=${pk}`);
  console.log(k, privateKeyToAccount(pk).address);
}
