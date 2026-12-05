// CLI-only: load ../../.env (scripts run with cwd = packages/wallet). Never imported by the web app.
import { config } from "dotenv";
import { resolve } from "node:path";
config({ path: resolve(process.cwd(), "../../.env"), quiet: true });
