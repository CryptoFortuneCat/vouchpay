// CLI-only: read/merge the public deployment record (addresses + tx hashes).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
export const DEPLOY_PATH = resolve(process.cwd(), "../../deployments/sepolia.json");
export const loadDeploy = (): Record<string, any> => (existsSync(DEPLOY_PATH) ? JSON.parse(readFileSync(DEPLOY_PATH, "utf8")) : {});
export const saveDeploy = (patch: Record<string, any>) => {
  const d = { ...loadDeploy(), ...patch };
  writeFileSync(DEPLOY_PATH, JSON.stringify(d, null, 2) + "\n");
  return d;
};
