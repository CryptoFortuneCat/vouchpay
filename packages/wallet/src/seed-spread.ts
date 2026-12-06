// Make the good agent's demo history look like real customers: each customer pays once more, ~11 minutes apart.
// (The original seed paid in one 2-minute batch, which VouchPay's lockstep rule now treats as one operator.) Testnet only.
//   tsx src/seed-spread.ts
import { createWalletClient, http, parseAbi, parseEther, type Hex, type PrivateKeyAccount } from "viem";
import { privateKeyToAccount, nonceManager } from "viem/accounts";
import { pub, chain, RPC, key, OFFICIAL } from "./chain.js";
import { demoKey, CUSTOMERS, labels } from "./demo-keys.js";

const usdc = parseAbi(["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const U = (n: number) => BigInt(Math.round(n * 1e6));
const acctOf = (pk: Hex) => privateKeyToAccount(pk, { nonceManager });
const W = (a: PrivateKeyAccount) => createWalletClient({ account: a, chain, transport: http(RPC) });
const deployer = acctOf(key("DEPLOYER_PRIVATE_KEY"));
const good = acctOf(key("PAYEE_GOOD_PRIVATE_KEY")).address;
const customers = Array.from({ length: CUSTOMERS }, (_, i) => acctOf(demoKey(labels.customer(i))));
const GAP_MS = 11 * 60_000;

for (let i = 0; i < CUSTOMERS; i++) {
  const c = customers[i];
  const amount = 6 + i;
  if ((await pub.getBalance({ address: c.address })) < parseEther("0.00003")) {
    await pub.waitForTransactionReceipt({ hash: await W(deployer).sendTransaction({ to: c.address, value: parseEther("0.0001") }) });
  }
  if ((await pub.readContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "balanceOf", args: [c.address] })) < U(amount)) {
    await pub.waitForTransactionReceipt({ hash: await W(deployer).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "mint", args: [c.address, U(amount)] }) });
  }
  const h = await W(c).writeContract({ address: OFFICIAL.MockUSDC, abi: usdc, functionName: "transfer", args: [good, U(amount)] });
  const r = await pub.waitForTransactionReceipt({ hash: h });
  console.log(new Date().toISOString(), `customer-${i} paid ${amount} USDC`, r.status, h);
  if (i < CUSTOMERS - 1) await new Promise((res) => setTimeout(res, GAP_MS));
}
console.log("done");
