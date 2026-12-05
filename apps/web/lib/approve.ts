"use client";
// Human approval of a held payment with MetaMask: server prepares EIP-712 typed data, browser signs, server relays.
export async function approveWithMetaMask(row: { id: string; amount: number; payee: string; payeeEns?: string; memo?: any }, onStatus: (s: string) => void) {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("MetaMask not found");
  onStatus("Connect MetaMask (Sepolia)…");
  const [from] = await eth.request({ method: "eth_requestAccounts" });
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); } catch {}
  const prep = await fetch("/api/approve/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txId: row.id, signer: from }) }).then((r) => r.json());
  if (prep.error) throw new Error(prep.error);
  const td = prep.typedData;
  const m: any = td.message;
  const pr = m?.txRecord?.params ?? {};
  const summary = [
    `You are approving held payment #${row.id}:`,
    `  pay ${row.amount} USDC to ${row.payeeEns ?? row.payee}`,
    row.memo?.service ? `  for: ${row.memo.service}` : "",
    ``,
    `What MetaMask will show you (EIP-712 "MetaTransaction"):`,
    `  verifyingContract = ${td.domain.verifyingContract}  (your Bloxchain wallet)`,
    `  txId = ${m?.txRecord?.txId}  (this held payment)`,
    `  target = ${pr.target}  (CreditGuard)`,
    `  executionSelector = ${pr.executionSelector}  (payApproved)`,
    `  executionParams = payee ${row.payee.slice(2, 10).toLowerCase()}… and ${row.amount} USDC`,
    ``,
    `This only lets your Bloxchain wallet execute this one payment from ITS balance.`,
    `It cannot move anything from your MetaMask wallet, and you pay no gas.`,
    `MetaMask may flag it as unusual because it cannot decode Bloxchain's data. Continue?`,
  ].filter((x) => x !== "").join("\n");
  if (!window.confirm(summary)) { onStatus("Cancelled — nothing was signed."); return null; }
  const types = { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...td.types };
  onStatus("Sign the approval in MetaMask (no gas)…");
  const signature = await eth.request({ method: "eth_signTypedData_v4", params: [from, JSON.stringify({ ...td, types })] });
  onStatus("Relaying your signed approval to the Bloxchain wallet…");
  return fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unsigned: prep.unsigned, signature }) }).then((r) => r.json());
}
