import { fileURLToPath } from "node:url";
/** @type {import('next').NextConfig} */
export default {
  transpilePackages: ["@trustpay/scoring", "@trustpay/wallet"],
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  webpack: (config) => {
    // workspace packages use NodeNext-style ".js" specifiers for ".ts" sources
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};
