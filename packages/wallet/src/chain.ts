import { config as loadEnv } from "dotenv";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

loadEnv({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });
export const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
export const chain = sepolia;
export const pub = createPublicClient({ chain, transport: http(RPC) });
export const key = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`missing ${name} in .env`);
  return v as Hex;
};
export const acct = (name: string) => privateKeyToAccount(key(name));
export const wallet = (name: string) => createWalletClient({ account: acct(name), chain, transport: http(RPC) });
export const tx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;

/** Public deployment record (addresses + tx hashes only), committed to the repo. */
const DEPLOY = fileURLToPath(new URL("../../../deployments/sepolia.json", import.meta.url));
export const loadDeploy = (): Record<string, any> => (existsSync(DEPLOY) ? JSON.parse(readFileSync(DEPLOY, "utf8")) : {});
export const saveDeploy = (patch: Record<string, any>) => {
  const d = { ...loadDeploy(), ...patch };
  writeFileSync(DEPLOY, JSON.stringify(d, null, 2) + "\n");
  return d;
};

/** Verified official addresses on Sepolia (checked on-chain 2026-12-05). */
export const OFFICIAL = {
  BasicFactory: "0xd0b7fb73518a6f02a06213c909ecb9f410c48da8",
  GuardControllerDefinitions: "0xc3978841885f8c6f7b408b7264c63842d66d0b2c",
  RuntimeRBACDefinitions: "0xebf95ea80e5a5576f49b1458babbe5694e01c895",
  MockUSDC: "0x240b0316df57887dbbe58b586508b19e633a14aa",
} as const;
