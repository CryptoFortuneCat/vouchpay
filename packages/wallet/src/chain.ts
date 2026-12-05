import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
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

/** Verified official addresses on Sepolia (checked on-chain 2026-12-05). */
export const OFFICIAL = {
  BasicFactory: "0xd0b7fb73518a6f02a06213c909ecb9f410c48da8",
  GuardControllerDefinitions: "0xc3978841885f8c6f7b408b7264c63842d66d0b2c",
  RuntimeRBACDefinitions: "0xebf95ea80e5a5576f49b1458babbe5694e01c895",
  MockUSDC: "0x240b0316df57887dbbe58b586508b19e633a14aa",
} as const;

/** ERC-8004 registries on Sepolia (proxies; ABIs from the Sourcify-verified implementations). */
export const ERC8004 = {
  identity: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  reputation: "0x8004B663056A597Dffe9eCcC1965A193B7388713",
} as const;

/** ENSv2 on Sepolia (docs.ens.domains/learn/deployments; ABIs from Sourcify). */
export const ENS = {
  ETHRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  ETHRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  PermissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
  VerifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
  UniversalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
} as const;
