// Chains VouchPay can score agents on. The algorithm is the same everywhere; only this config changes.
// To add a chain or a payment token, add an entry here.
export interface ChainCfg {
  key: string;
  name: string;
  chainId: number;
  rpc: string;
  /** Blockscout API v2 base (no key). Used when there is no Alchemy key, or Alchemy doesn't cover the chain. */
  blockscout?: string;
  /** Alchemy network slug (needs ALCHEMY_API_KEY). Preferred when set. */
  alchemy?: string;
  /** Infura network slug (needs INFURA_API_KEY): plain RPC, no wallet history ("lighter data"). */
  infura?: string;
  /** Block the ERC-8004 registries were deployed at: log scans start here, and payments before it can't be for an agent's service. */
  deployBlock?: number;
  explorer: string;
  identity: `0x${string}`;
  reputation: `0x${string}`;
  /** Stablecoins counted 1:1 as USD. */
  stables: Record<string, `0x${string}`>;
  /** Native coin counted at the live price (ETH). */
  native: string;
}

const MAINNET_8004 = { identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63" } as const;

export const CHAINS: Record<string, ChainCfg> = {
  ethereum: {
    key: "ethereum", name: "Ethereum", chainId: 1, rpc: "https://ethereum-rpc.publicnode.com",
    blockscout: "https://eth.blockscout.com/api/v2", alchemy: "eth-mainnet", deployBlock: 24339873, explorer: "https://etherscan.io", ...MAINNET_8004,
    stables: {
      USDC: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      USDT: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      DAI: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    },
    native: "ETH",
  },
  base: {
    key: "base", name: "Base", chainId: 8453, rpc: "https://mainnet.base.org",
    alchemy: "base-mainnet", infura: "base-mainnet", deployBlock: 41663784, explorer: "https://basescan.org", ...MAINNET_8004,
    stables: {
      USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      USDT: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
      DAI: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
    },
    native: "ETH",
  },
  sepolia: {
    key: "sepolia", name: "Sepolia (testnet)", chainId: 11155111, rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    blockscout: "https://eth-sepolia.blockscout.com/api/v2", alchemy: "eth-sepolia", explorer: "https://sepolia.etherscan.io",
    identity: "0x8004A818BFB912233c491871b3d84c89A494BD9e", reputation: "0x8004B663056A597Dffe9eCcC1965A193B7388713",
    stables: {
      USDC: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", // Circle test USDC
      mUSDC: "0x240b0316df57887dbbe58b586508b19e633a14aa", // VouchPay demo token
    },
    native: "ETH",
  },
};
