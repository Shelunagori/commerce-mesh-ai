import type { Metadata } from "next";
import Link from "next/link";
import NavLinks from "./nav-links";
import ThemeToggle from "./theme-toggle";
import "./globals.css";
export const metadata: Metadata = {
  title: "CommerceMesh AI",
  description: "Agent to merchant commerce workspace",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <Link href="/" className="brand">
              <span className="brand-mark">✳</span> CommerceMesh
            </Link>
            <div>
              <p className="nav-section">Workspace</p>
              <nav className="nav"><NavLinks /></nav>
            </div>
            <div className="sidebar-foot">
              <span className="live-dot" />
              {process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://") ? "Hosted demo environment" : "Local demo environment"}
              <br />
              Sandbox purchases only
            </div>
          </aside>
          <div className="main">
            <header className="topbar">
              <span className="crumb">
                CommerceMesh AI{" "}
                <span className="muted"> / Agent commerce platform</span>
              </span>
              <div className="top-right">
                <span className="live-dot" /> Sandbox demo
                <ThemeToggle />
              </div>
            </header>
            <nav className="mobile-nav" aria-label="Mobile navigation"><NavLinks mobile /></nav>
            {children}
          </div>
        </div>
      </body>
    </html>
  );
}
