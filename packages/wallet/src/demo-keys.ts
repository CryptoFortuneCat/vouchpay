// Deterministic demo wallets derived from one secret in .env (DEMO_SECRET), so the seed script is re-runnable
// without storing 100+ keys. Testnet only.
import { keccak256, concat, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { key } from "./chain.js";

export const demoKey = (label: string): Hex => keccak256(concat([key("DEMO_SECRET"), toHex(label)]));
export const demoAcct = (label: string) => privateKeyToAccount(demoKey(label));
export const CUSTOMERS = 6;
export const EXCHANGES = 3;
export const SYBILS = 100;
export const labels = {
  customer: (i: number) => `customer-${i}`,
  exchange: (i: number) => `exchange-${i}`,
  farm: "sybil-farm",
  sybil: (i: number) => `sybil-wallet-${i}`,
};
