"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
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
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!mobile || !activeRef.current) return;
    const link = activeRef.current;
    const frame = requestAnimationFrame(() => link.scrollIntoView({ block: "nearest", inline: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [mobile, path]);
  return <>{links.map(([href, label, Icon]) => {
    const active = path === href || href !== "/" && path.startsWith(`${href}/`);
    return <Link key={href} ref={mobile && active ? activeRef : undefined} href={href} className={active ? "active" : ""} aria-current={path === href ? "page" : undefined}>{mobile ? null : <Icon aria-hidden="true" />}{label}</Link>;
  })}</>;
}
