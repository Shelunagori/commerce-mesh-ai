"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ShoppingBag, ListChecks, Network, ReceiptText, Activity, FlaskConical, Settings2, Workflow } from "lucide-react";
const links = [
  ["/", "Overview", LayoutDashboard],
  ["/architecture", "Architecture", Workflow],
  ["/workspace", "Shopping workspace", ShoppingBag],
  ["/missions", "Purchase Missions", ListChecks],
  ["/marketplace", "Merchant network", Network],
  ["/transactions", "Transactions", ReceiptText],
  ["/inspector", "Execution inspector", Activity],
  ["/evaluation", "Evaluation", FlaskConical],
  ["/settings", "Developer settings", Settings2],
] as const;
export default function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  return <>{links.map(([href, label, Icon]) => <Link key={href} href={href} className={path === href || href !== "/" && path.startsWith(`${href}/`) ? "active" : ""} aria-current={path === href ? "page" : undefined}>{mobile ? null : <Icon aria-hidden="true" />}{label}</Link>)}</>;
}
