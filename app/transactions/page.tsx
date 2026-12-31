"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatMoney, products, merchants } from "@/lib/domain";
type Session = { id: string; merchantId: string; productId: string; productName: string; variantId: string; quantity: number; shippingCents: number; totalCents: number; status: string; protocol: string; executionMode: string; routeReason: string; routeDecision: { availableAdapters?: string[]; rejectedAdapters?: { protocol: string; reason: string }[]; fallbackAttempts?: { protocol: string; reason: string }[]; adapterResponseDurationMs?: number } | null; requestId: string | null; expiresAt: string; paymentStatus: string; orderId: string | null; reconciliationRecorded: boolean; createdAt: string };
export default function Transactions() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const focus = new URLSearchParams(window.location.search).get("session");
    fetch("/api/transactions").then(async (response) => { const data = await response.json(); if (!response.ok) throw Error(data.error || "Could not load transactions"); return data; })
      .then((data) => { setSessions(data.sessions || []); if (focus) setSelected(focus); })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load transactions"))
      .finally(() => setLoading(false));
  }, []);
  const visible = sessions.filter((session) => filter === "all" || session.status === filter);
  const active = visible.find((session) => session.id === selected) || visible[0];
  const product = active ? products.find((item) => item.id === active.productId) : undefined;
  const variant = product?.variants.find((item) => item.id === active?.variantId);
  const merchant = active ? merchants.find((item) => item.id === active.merchantId) : undefined;
  return <main className="content"><span className="eyebrow">Transactions</span><h1 className="page-title">Orders and checkout activity.</h1><p className="subtitle">A clear view of persistent sandbox sessions, routing decisions, payment status, and confirmed orders.</p>
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="inspector-toolbar"><label>Status <select value={filter} onChange={(event) => { setFilter(event.target.value); setSelected(""); }}><option value="all">All checkouts</option><option value="confirmed">Confirmed</option><option value="pending_approval">Awaiting approval</option><option value="payment_failed">Payment failed</option><option value="reconciliation_required">Needs reconciliation</option></select></label><span>{visible.length} transactions</span></div>
    {loading ? <div className="panel empty" role="status">Loading transactions…</div> : !visible.length ? <div className="panel empty"><h3>No matching transactions</h3><p>Choose an offer in the shopping workspace to create a sandbox checkout.</p></div> : <div className="transaction-layout"><div className="panel transaction-list">{visible.map((session) => <button key={session.id} className={session.id === active.id ? "active" : ""} onClick={() => setSelected(session.id)}><span className="transaction-list-top"><strong>{session.productName}</strong><span>{formatMoney(session.totalCents)}</span></span><span className="transaction-list-meta">{merchants.find((item) => item.id === session.merchantId)?.name || session.merchantId} · {new Date(session.createdAt).toLocaleString()}</span><span className={`tag ${session.status === "confirmed" ? "success" : "amber"}`}>{session.status.replaceAll("_", " ")}</span></button>)}</div>
      <section className="panel transaction-detail"><span className="eyebrow">Checkout details</span><h2>{active.productName}</h2><p className="muted">{merchant?.name || active.merchantId} · Session {active.id.slice(0, 8)}</p>
        <div className="transaction-summary"><div><span>Variant</span><strong>{variant ? `${variant.color} / ${variant.size}` : active.variantId}</strong></div><div><span>Quantity</span><strong>{active.quantity}</strong></div><div><span>Item subtotal</span><strong>{formatMoney(active.totalCents - active.shippingCents)}</strong></div><div><span>Shipping</span><strong>{formatMoney(active.shippingCents)}</strong></div><div className="transaction-total"><span>Final total</span><strong>{formatMoney(active.totalCents)}</strong></div></div>
        <div className="transaction-summary"><div><span>Checkout status</span><strong>{active.status.replaceAll("_", " ")}</strong></div><div><span>Payment</span><strong>{active.paymentStatus}</strong></div><div><span>Route</span><strong>{active.protocol === "webmcp" ? "WebMCP HTTP compatibility" : active.protocol === "ucp" ? "UCP subset" : active.protocol === "browser" ? "Browser checkout" : "Direct API"}</strong></div><div><span>Execution mode</span><strong>{active.executionMode.replaceAll("_", " ")}</strong></div><div><span>Adapter response</span><strong>{active.routeDecision?.adapterResponseDurationMs === undefined ? "Not recorded" : `${active.routeDecision.adapterResponseDurationMs} ms`}</strong></div><div><span>Order reference</span><strong>{active.orderId || "Not created"}</strong></div><div><span>Reconciliation recorded</span><strong>{active.reconciliationRecorded ? "Yes" : "No"}</strong></div><div><span>Created</span><strong>{new Date(active.createdAt).toLocaleString()}</strong></div></div><div className="route-note"><strong>Routing decision</strong><p>{active.routeReason}</p>{active.routeDecision && <details><summary>Adapter availability and fallback</summary><p>Available: {active.routeDecision.availableAdapters?.join(", ") || "not recorded"}</p>{active.routeDecision.rejectedAdapters?.map((item) => <p key={item.protocol}>{item.protocol}: {item.reason}</p>)}{active.routeDecision.fallbackAttempts?.map((item) => <p key={item.protocol}>Fallback from {item.protocol}: {item.reason}</p>)}</details>}</div><div className="transaction-links"><Link className="btn" href={`/inspector?session=${active.id}`}>View execution timeline</Link>{active.requestId && <Link className="btn" href={`/inspector?request=${active.requestId}`}>View parent shopping request</Link>}</div>
      </section></div>}
  </main>;
}
