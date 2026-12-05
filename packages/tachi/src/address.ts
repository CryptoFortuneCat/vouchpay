// Generates (once) a signet mnemonic in ../../.env as TACHI_MNEMONIC and prints the p2wpkh funding address.
import { config } from "dotenv";
import { resolve } from "node:path";
import { appendFileSync } from "node:fs";
import { WalletAggregator, BitcoinCoreRpcClient, generateMnemonic } from "@tachibtc/taurus-wallet-aggregator";
const ENV = resolve(process.cwd(), "../../.env");
config({ path: ENV, quiet: true });
if (!process.env.TACHI_MNEMONIC) {
  const m = generateMnemonic();
  appendFileSync(ENV, `\nTACHI_MNEMONIC="${m}"`);
  process.env.TACHI_MNEMONIC = m;
}
const rpc = new BitcoinCoreRpcClient({ url: "https://rpc-signet.tachibtc.com" });
const agg = WalletAggregator.fromMnemonic(process.env.TACHI_MNEMONIC!, { network: "signet", rpc });
const w = agg.addAccount({ addressType: "p2wpkh" });
const a: any = w;
console.log("signet p2wpkh address:", (w as any).receiveAddress);
