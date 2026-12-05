// ENS lookups through the ENSv2 Universal Resolver on Sepolia.
import { normalize } from "viem/ens";
import type { Address } from "viem";
import { pub, ENS, ERC8004 } from "./chain.js";
import { erc7930 } from "./ens.js";

const ur = { universalResolverAddress: ENS.UniversalResolver as Address };
export async function ensAddress(name: string) {
  return (await pub.getEnsAddress({ name: normalize(name), ...ur })) ?? undefined;
}
export async function ensText(name: string, key: string) {
  try { return (await pub.getEnsText({ name: normalize(name), key, ...ur })) ?? ""; } catch { return ""; }
}
/** ENSIP-25: does `name` claim ERC-8004 agent `agentId` on Sepolia? */
export async function ensip25Verified(name: string, agentId: string | bigint) {
  return (await ensText(name, `agent-registration[${erc7930(11155111, ERC8004.identity)}][${agentId}]`)) !== "";
}
export async function ensProfile(name: string) {
  const [address, context, web, score, decision] = await Promise.all([
    ensAddress(name), ensText(name, "agent-context"), ensText(name, "agent-endpoint[web]"), ensText(name, "vouchgate.score"), ensText(name, "vouchgate.decision"),
  ]);
  return { name, address, context, web, score: score === "" ? undefined : Number(score), decision: decision || undefined };
}
