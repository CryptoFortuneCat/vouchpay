import Nav from "../nav";
import Sandbox from "./sandbox";
export default function Page() {
  return (
    <main className="wrap">
      <Nav active="demo" />
      <h1>Demo sandbox</h1>
      <p className="sub">
        For judges and first-time visitors. In real use <b>your agent</b> (e.g. Claude or Cursor with the VouchPay MCP server) decides
        what to buy and calls <code>compare_agents</code> → <code>pay</code> with its written reasoning. These buttons send exactly that
        call, so you can see all three outcomes on Sepolia, then go back to <a href="/">your wallet</a> to approve the held one.
      </p>
      <Sandbox />
    </main>
  );
}
