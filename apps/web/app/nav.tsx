import Link from "next/link";
export default function Nav({ active }: { active: "console" | "agents" | "real" | "demo" }) {
  return (
    <nav className="row between" style={{ marginBottom: 18 }}>
      <Link href="/" style={{ fontWeight: 800, fontSize: 20, color: "var(--text)" }}>VouchPay</Link>
      <div className="row" style={{ gap: 16 }}>
        <Link href="/" style={{ color: active === "console" ? "var(--text)" : undefined }}>Wallet</Link>
        <Link href="/agents" style={{ color: active === "agents" ? "var(--text)" : undefined }}>Credit lookup</Link>
        <Link href="/real" style={{ color: active === "real" ? "var(--text)" : undefined }}>Real agents</Link>
        <Link href="/demo" style={{ color: active === "demo" ? "var(--text)" : undefined }}>Demo</Link>
        <a href="https://github.com/CryptoFortuneCat/vouchpay" target="_blank">GitHub</a>
      </div>
    </nav>
  );
}
