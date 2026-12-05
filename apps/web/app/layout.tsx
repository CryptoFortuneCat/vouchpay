import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "TrustPay", description: "Credit scores for AI agents, enforced by a governed wallet" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
