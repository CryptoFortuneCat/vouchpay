// Static view of the public deployment record (bundled by the web app; scripts use deploy-fs.ts to write it).
import d from "../../../deployments/sepolia.json" with { type: "json" };
export const deployment = d as Record<string, any> & { account: `0x${string}`; creditGuard: `0x${string}` };
