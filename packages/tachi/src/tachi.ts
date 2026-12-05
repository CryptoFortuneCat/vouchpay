// VouchPay on Tachi (Bitcoin Signet EVM): onboard sats, deploy CreditGuard + a mock token, then one allowed and
// one refused payment. Stages are idempotent; state (public data only) in ../../deployments/tachi.json.
//   tsx src/tachi.ts status | vault | onboard | deploy | demo
import { config } from "dotenv";
import { resolve } from "node:path";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { WalletAggregator, BitcoinCoreRpcClient, Keystore, getNetwork } from "@tachibtc/taurus-wallet-aggregator";
import { createVault, depositToVault, buildTachiTxDeposit, signTachiTx, broadcastTachiTx, vtxoIdFromDeposit, waitForVtxoCommit, getAccountNonce } from "@tachibtc/taurus-vault-core";
import { TachiClient, buildDeployTx, buildCallTx, signEVMTx, evmTxHash, evmAddressFromPubKey, contractAddress, maxGasFeeSats } from "@tachibtc/tachi-sdk-ts";
import { encodeDeployData, encodeFunctionData, type Abi, type Hex } from "viem";

config({ path: resolve(process.cwd(), "../../.env"), quiet: true });
const URL_ = "https://rpc-signet.tachibtc.com";
const EXPLORER = "https://signet.tachibtcscan.com";
const STATE = resolve(process.cwd(), "../../deployments/tachi.json");
const st: Record<string, any> = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(st, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");

const mnemonic = process.env.TACHI_MNEMONIC!;
const rpc = new BitcoinCoreRpcClient({ url: URL_ + "/" });
const agg = WalletAggregator.fromMnemonic(mnemonic, { network: "signet", rpc, scanRetry: { attempts: 12, baseDelayMs: 3_000, maxDelayMs: 20_000 } } as any);
const userWallet = agg.addAccount({ addressType: "p2wpkh" });
const ks: any = Keystore.fromMnemonic(mnemonic, "", getNetwork("signet") as any, "p2wpkh" as any, 0);
const node = ks.signerFor(false, 0); // receive index 0: the key the vault commits to
const xonly = Buffer.from(node.publicKey).subarray(1); // 33-byte compressed → 32-byte x-only
const userSigner: any = { publicKey: Buffer.from(node.publicKey), sign: (h: Buffer) => Buffer.from(node.sign(h)), signSchnorr: (h: Buffer) => Buffer.from(node.signSchnorr(h)) };
const pubKeyHex = xonly.toString("hex");
const me = evmAddressFromPubKey(pubKeyHex) as Hex;
const client = new TachiClient({ baseUrl: URL_, timeoutMs: 30_000 });
const evmSigner = (digest: Uint8Array) => Buffer.from(node.signSchnorr(Buffer.from(digest)));

const art = (p: string) => JSON.parse(readFileSync(resolve(process.cwd(), "../../contracts/artifacts/contracts", p), "utf8"));
const Guard = art("CreditGuard.sol/CreditGuard.json");
const Token = art("test/MockERC20.sol/MockERC20.json");

async function coins() {
  const { vtxos } = await (client as any).getAddressVtxos(pubKeyHex);
  const free = (vtxos ?? []).filter((v: any) => !v.spent && !v.locked);
  return { ids: free.map((v: any) => v.id ?? v.vtxo_id), total: free.reduce((s: bigint, v: any) => s + BigInt(v.amount ?? v.amount_sat ?? 0), 0n) };
}

async function evmTx(kind: "deploy" | "call", p: { initCode?: Hex; to?: Hex; data?: Hex; gasLimit: bigint }) {
  const c = await coins();
  const fee = maxGasFeeSats({ gasLimit: p.gasLimit, gasPrice: 1n } as any);
  if (c.total <= fee) throw new Error(`not enough sats: have ${c.total}, need > ${fee}`);
  const nonce = await (client as any).getEvmNonce(pubKeyHex);
  const base = { inputs: c.ids, outputs: [{ owner: pubKeyHex, amount: c.total - fee }], pubKey: pubKeyHex, nonce, gasLimit: p.gasLimit, gasPrice: 1n };
  const tx = kind === "deploy" ? buildDeployTx({ ...base, initCode: p.initCode } as any) : buildCallTx({ ...base, to: p.to, data: p.data } as any);
  const signed = await signEVMTx(tx as any, evmSigner as any);
  const res = await (client as any).sendEvmTx(signed);
  const hash = await evmTxHash(signed as any);
  for (let i = 0; i < 60; i++) {
    try { const r = await (client as any).getEvmReceipt(hash); return { hash, receipt: r, url: `${EXPLORER}/tx/${hash}`, nonce, res }; }
    catch { await new Promise((s) => setTimeout(s, 3000)); }
  }
  throw new Error("receipt timeout " + hash);
}

const cmd = process.argv[2] ?? "status";
if (cmd === "status") {
  await userWallet.sync().catch(() => {});
  console.log({ l1Address: (userWallet as any).receiveAddress, l1Balance: (userWallet as any).balance, evmAddress: me, pubKey: pubKeyHex, vtxos: await coins().catch((e) => e.message), state: st });
}
if (cmd === "vault") {
  if (!st.l1DepositTxid) {
    const vault = await createVault({ network: "signet", userWallet, validators: { endpoint: `${URL_}/tachi_validators` } } as any);
    if (st.vaultAddress && st.vaultAddress !== vault.p2tr.address) console.log("note: vault address changed", st.vaultAddress, "→", vault.p2tr.address);
    st.vaultAddress = vault.p2tr.address; save();
    await userWallet.sync();
    console.log("L1 balance", (userWallet as any).balance);
    const dep = await depositToVault({ vault, userWallet, rpc, amountSats: 40_000n, feeRateSatVb: 2 } as any);
    st.l1DepositTxid = dep.txid; save();
  }
  console.log(st);
}
if (cmd === "onboard") {
  const nonce = await getAccountNonce(xonly as any, { baseUrl: URL_ } as any).catch(() => 0n);
  const draft = buildTachiTxDeposit({ userXOnly: xonly, amountSats: 30_000n, nonce: BigInt(nonce as any), feeSats: BigInt(process.env.ONBOARD_FEE ?? "2") });
  const signed = await signTachiTx(draft, userSigner);
  const b = await broadcastTachiTx(signed, { url: `${URL_}/tachi_txBroadcastSync` } as any);
  const vtxoId = vtxoIdFromDeposit(signed, 0);
  console.log("broadcast", b);
  await waitForVtxoCommit(vtxoId, { baseUrl: URL_, overallTimeoutMs: 120_000, pollIntervalMs: 3_000 } as any);
  st.onboardVtxo = vtxoId.toString("hex"); save();
  console.log("onboarded", st.onboardVtxo, await coins());
}
if (cmd === "deploy") {
  if (!st.token) {
    const r = await evmTx("deploy", { initCode: Token.bytecode, gasLimit: 900_000n });
    st.token = r.receipt.contract_address; st.txToken = r.url; save(); console.log("token", r.receipt.status, r.url);
  }
  if (!st.creditGuard) {
    // On Tachi the "governed wallet" is the agent's own EVM address; the gate logic is identical.
    const initCode = encodeDeployData({ abi: Guard.abi as Abi, bytecode: Guard.bytecode, args: [me, st.token, me, 10_000_000n] });
    const r = await evmTx("deploy", { initCode, gasLimit: 1_000_000n });
    st.creditGuard = r.receipt.contract_address; st.txCreditGuard = r.url; save(); console.log("guard", r.receipt.status, r.receipt.error ?? "", r.url);
  }
}
if (cmd === "demo") {
  const D = JSON.parse(readFileSync(resolve(process.cwd(), "../../deployments/sepolia.json"), "utf8"));
  const good = D.agents.good.wallet as Hex, sybil = D.agents.sybil.wallet as Hex;
  const steps: [string, Hex, Hex, bigint][] = [
    ["mint", st.token, encodeFunctionData({ abi: Token.abi, functionName: "mint", args: [me, 1_000_000_000n] }), 200_000n],
    ["approve", st.token, encodeFunctionData({ abi: Token.abi, functionName: "approve", args: [st.creditGuard, 1_000_000_000n] }), 200_000n],
    ["setScores (same scores as Sepolia)", st.creditGuard, encodeFunctionData({ abi: Guard.abi, functionName: "setScores", args: [[good, sybil], [87, 0]] }), 300_000n],
    ["pay good 2 USDC → allow", st.creditGuard, encodeFunctionData({ abi: Guard.abi, functionName: "pay", args: [good, 2_000_000n] }), 300_000n],
    ["pay sybil 2 USDC → refuse", st.creditGuard, encodeFunctionData({ abi: Guard.abi, functionName: "pay", args: [sybil, 2_000_000n] }), 300_000n],
  ];
  st.demo ??= {};
  for (const [label, to, data, gas] of steps) {
    if (st.demo[label]) continue;
    const r = await evmTx("call", { to, data, gasLimit: gas });
    st.demo[label] = { url: r.url, status: r.receipt.status, error: r.receipt.error }; save();
    console.log(label, r.receipt.status, r.receipt.error ?? "", r.url);
  }
}
