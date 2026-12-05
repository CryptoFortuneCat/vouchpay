// Owner view of the governed wallet: balances, spend, held + recent payments (with the agent's memos).
import { decodeAbiParameters, parseAbi, type Address, type Hex } from "viem";
import { pub, OFFICIAL } from "./chain.js";
import { clients } from "./bx.js";
import { deployment } from "./deployment.js";
import { readMemos, readDecisions } from "./memo.js";
import { SEL } from "./payments.js";

const d = deployment as any;
const TIMELOCK = BigInt(d.timeLockPeriodSec ?? 172800);
const usdc = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const guardAbi = parseAbi(["function perPaymentLimit() view returns (uint256)", "function scores(address) view returns (uint8 score, uint64 updatedAt, bool registered)"]);
const STATUS: Record<number, string> = { 1: "pending", 5: "paid", 6: "refused", 3: "cancelled", 4: "executing" };
export const ensOf = (a?: string) => {
  if (!a) return undefined;
  if (a.toLowerCase() === d.account?.toLowerCase()) return d.ens?.subnames?.buyer;
  const k = Object.keys(d.agents ?? {}).find((k) => d.agents[k].wallet.toLowerCase() === a.toLowerCase());
  return k ? d.ens?.subnames?.[k] : undefined;
};

export async function overview() {
  const A = d.account as Address;
  const { gc } = clients(A);
  const [hist, bal, limit, relayEth, agentEth, memos] = await Promise.all([
    gc.getTransactionHistory(1n, 100000n) as Promise<any[]>,
    pub.readContract({ address: OFFICIAL.MockUSDC as Address, abi: usdc, functionName: "balanceOf", args: [A] }),
    pub.readContract({ address: d.creditGuard, abi: guardAbi, functionName: "perPaymentLimit" }),
    pub.getBalance({ address: d.broadcaster }),
    pub.getBalance({ address: d.agent }),
    readMemos(d.agent).catch(() => new Map()),
  ]);
  const decisions = await readDecisions(d.agent).catch(() => new Map());
  const pays = hist.filter((t) => [SEL.pay, SEL.payApproved].includes(t.params.executionSelector?.toLowerCase()));
  const scoreCache = new Map<string, number>();
  const rows = await Promise.all(pays.map(async (t) => {
    let payee = "", amount = 0;
    try { const [p, v] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], t.params.executionParams as Hex); payee = p; amount = Number(v) / 1e6; } catch {}
    const id = t.txId.toString();
    const memo = memos.get(id);
    const decision = decisions.get(id);
    if (!scoreCache.has(payee)) { try { const s = await pub.readContract({ address: d.creditGuard, abi: guardAbi, functionName: "scores", args: [payee as Address] }); scoreCache.set(payee, Number(s[0])); } catch { scoreCache.set(payee, 0); } }
    return {
      id, payee, payeeEns: ensOf(payee), amount,
      path: t.params.executionSelector?.toLowerCase() === SEL.pay ? "instant" : "held",
      status: Number(t.status) === 1 && decision ? "rejected" : STATUS[Number(t.status)] ?? String(t.status),
      decision,
      at: Number(BigInt(t.releaseTime) - TIMELOCK),
      score: memo?.score ?? scoreCache.get(payee),
      memo,
    };
  }));
  rows.sort((a, b) => Number(b.id) - Number(a.id));
  const now = Math.floor(Date.now() / 1000);
  const spent = (since: number) => rows.filter((r) => r.status === "paid" && r.at >= since).reduce((s, r) => s + r.amount, 0);
  const paid = rows.filter((r) => r.status === "paid");
  const avg = paid.length ? paid.reduce((s, r) => s + r.amount, 0) / paid.length : 0;
  const balance = Number(bal) / 1e6;
  const LOW = Number(process.env.LOW_BALANCE_USDC ?? 50);
  return {
    account: A, buyerEns: d.ens?.subnames?.buyer, balance, lowBalanceThreshold: LOW, low: balance < LOW,
    runwayPayments: avg ? Math.floor(balance / avg) : null,
    spentToday: spent(now - 86400), spent7d: spent(now - 7 * 86400),
    perPaymentLimit: Number(limit) / 1e6,
    gas: { relayerEth: Number(relayEth) / 1e18, agentEth: Number(agentEth) / 1e18, low: Number(relayEth) < 5e14 || Number(agentEth) < 2e14 },
    pending: rows.filter((r) => r.status === "pending"),
    recent: rows.filter((r) => r.status !== "pending").slice(0, 30),
  };
}
