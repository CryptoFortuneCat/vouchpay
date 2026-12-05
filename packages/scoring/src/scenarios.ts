/** Synthetic versions of the three demo scenarios (spec §5). Used by tests and as the offline fixture;
 *  the on-chain seed script builds the same shapes on Sepolia. Addresses here are placeholders, not real wallets. */
import type { ScoreInput, WalletInfo, Payment } from "./types.js";

const DAY = 86400;
const addr = (tag: string, i: number) => "0x" + tag.padEnd(4, "0") + i.toString(16).padStart(36, "0");

export function scenarios(now: number) {
  // 1. good agent: 6 established customers, independent funding, normal amounts, recent
  const good = addr("aa", 0);
  const goodWallets: Record<string, WalletInfo> = {};
  const goodPays: Payment[] = [];
  for (let i = 0; i < 6; i++) {
    const a = addr("c1", i);
    goodWallets[a] = { address: a, firstSeen: now - 200 * DAY, txCount: 80, counterparties: 30, fundingSource: addr("ex", i), paidHighScore: i % 2 === 0, identitySince: now - 120 * DAY };
    goodPays.push({ from: a, to: good, amount: 5 + i, ts: now - (i + 1) * DAY });
    goodPays.push({ from: a, to: good, amount: 3, ts: now - (i + 10) * DAY });
  }
  const goodInput: ScoreInput = { payee: good, registered: true, payeeFundingSource: addr("ex", 99), payments: goodPays, wallets: goodWallets, sources: {}, rawFeedback: { count: 12, avg: 92 }, now };

  // 2. new agent: registered, no history
  const fresh = addr("bb", 0);
  const newInput: ScoreInput = { payee: fresh, registered: true, payeeFundingSource: addr("ex", 98), payments: [], wallets: {}, sources: {}, rawFeedback: { count: 0, avg: 0 }, now };

  // 3. sybil agent: one source fans out to 100 fresh wallets in an hour; each pays dust back + 5-star review
  const sybil = addr("cc", 0);
  const farm = addr("ff", 0);
  const sw: Record<string, WalletInfo> = {};
  const sp: Payment[] = [];
  const fundedAt: number[] = [];
  for (let i = 0; i < 100; i++) {
    const a = addr("5b", i);
    const t = now - 2 * DAY + i * 30;
    fundedAt.push(t);
    sw[a] = { address: a, firstSeen: t, txCount: 2, counterparties: 2, fundingSource: farm };
    sp.push({ from: a, to: sybil, amount: 0.01, ts: t + 600 });
  }
  const sybilInput: ScoreInput = { payee: sybil, registered: true, payeeFundingSource: addr("ex", 97), payments: sp, wallets: sw, sources: { [farm]: { address: farm, fundedFreshAt: fundedAt } }, rawFeedback: { count: 100, avg: 100 }, now };

  return { good: goodInput, fresh: newInput, sybil: sybilInput };
}
