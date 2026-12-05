// ENSv2 helpers (PermissionedResolver with Enhanced Access Control).
import { concat, toHex, stringToBytes, encodeFunctionData, type Hex } from "viem";
import PR from "./abi/PermissionedResolver.js";

/** DNS wire-format encoding of a name (what ENSv2 resolvers take instead of a namehash). */
export function dnsEncode(name: string): Hex {
  const parts = name.split(".").filter(Boolean).map((l) => { const b = stringToBytes(l); return concat([toHex(b.length, { size: 1 }), toHex(b)]); });
  return concat([...parts, "0x00"]);
}
/** ERC-7930 interoperable address for an EVM address on chain `chainId`. */
export function erc7930(chainId: number, address: string): Hex {
  let ref = chainId.toString(16); if (ref.length % 2) ref = "0" + ref;
  const refLen = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${refLen}${ref}14${address.slice(2).toLowerCase()}` as Hex;
}
export const ROLES = {
  SET_ADDRESS: 1n << 0n, SET_TEXT: 1n << 4n, SET_CONTENTHASH: 1n << 8n, SET_ABI: 1n << 12n, SET_INTERFACE: 1n << 16n,
  SET_NAME: 1n << 20n, SET_DATA: 1n << 24n, LINK: 1n << 28n, CAN_NAME: 1n << 120n, UPGRADE: 1n << 124n,
};
export const ALL_ROOT = Object.values(ROLES).reduce((a, b) => a | b, 0n);
export const ALL_ROOT_WITH_ADMIN = ALL_ROOT | (ALL_ROOT << 128n);

export const call = {
  text: (name: string, key: string, value: string) => encodeFunctionData({ abi: PR, functionName: "setText", args: [dnsEncode(name), key, value] }),
  addr: (name: string, address: Hex) => encodeFunctionData({ abi: PR, functionName: "setAddress", args: [dnsEncode(name), 60n, address] }),
  data: (name: string, key: string, value: Hex) => encodeFunctionData({ abi: PR, functionName: "setData", args: [dnsEncode(name), key, value] }),
};
