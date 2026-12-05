"use client";
// Human approval of a held payment with MetaMask: server prepares EIP-712 typed data, browser signs, server relays.
export async function prepareApproval(id: string) {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("MetaMask not found — install it and switch to Sepolia");
  const [from] = await eth.request({ method: "eth_requestAccounts" });
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); } catch {}
  const prep = await fetch("/api/approve/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txId: id, signer: from }) }).then((r) => r.json());
  if (prep.error) throw new Error(prep.error);
  return { from, prep };
}

export async function signAndRelay(from: string, prep: any) {
  const eth = (window as any).ethereum;
  const td = prep.typedData;
  const types = { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...td.types };
  const signature = await eth.request({ method: "eth_signTypedData_v4", params: [from, JSON.stringify({ ...td, types })] });
  return fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unsigned: prep.unsigned, signature }) }).then((r) => r.json());
}
