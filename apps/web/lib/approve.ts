"use client";
// Human approval of a held payment with MetaMask: server prepares EIP-712 typed data, browser signs, server relays.
export async function prepareApproval(id: string) {
  const eth = (window as any).ethereum;
  if (!eth) { openInMetaMask(); throw new Error("Opening VouchPay in the MetaMask app… (on desktop, install the MetaMask extension)"); }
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

/** On phones without an injected wallet, reopen this page inside the MetaMask mobile app's browser. */
export function openInMetaMask() {
  if (typeof window === "undefined") return;
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) window.location.href = `https://metamask.app.link/dapp/${window.location.host}${window.location.pathname}`;
}
