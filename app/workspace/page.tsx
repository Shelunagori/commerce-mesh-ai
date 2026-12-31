"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, LoaderCircle, ShieldCheck, X } from "lucide-react";
import type { Offer, Requirements } from "@/lib/domain";
import { formatMoney } from "@/lib/domain";

type MerchantEvent = { merchantId: string; durationMs: number; offerCount: number; status: string };
type SearchResult = {
  requestId: string;
  requirements: Requirements;
  offers: Offer[];
  provider: string;
  durationMs: number;
  execution: { intentMs: number; merchantMs: number; rankingMs?: number; merchantExecutions: MerchantEvent[]; mode: string; tokens?: number; fallbackReasons?: string[] };
};
type Checkout = { id: string; accessToken: string; totalCents: number; protocol: string; routeReason: string; executionMode: string; status: string; expiresAt: string; timings?: Record<string, number>; routeDecision?: { merchantCapabilities: string[]; availableAdapters: string[]; rejectedAdapters: { protocol: string; reason: string }[]; fallbackAttempts: { protocol: string; reason: string; durationMs: number }[]; adapterResponseDurationMs: number } };
type Order = { id: string; status: string };
const scenarios = [
  { label: "UCP checkout subset", merchant: "Northline Supply", query: "Comfortable black running shoes in size 9, under $120, within 3 days" },
  { label: "WebMCP HTTP compatibility", merchant: "Fieldwork Goods", query: "Black backpack under $100, within 3 days" },
  { label: "Browser checkout", merchant: "Stillform Studio", query: "Black desk lamp under $100, within 4 days" },
];
const browserRouteLabel = process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://") ? "Remote browser" : "Local browser";
function unmet(offer: Offer, req: Requirements): string[] {
  const issues: string[] = [];
  if (req.color && offer.color.toLowerCase() !== req.color.toLowerCase()) issues.push(`Color: requested ${req.color}, offered ${offer.color}`);
  if (req.size && offer.size !== req.size) issues.push(`Size: requested ${req.size}, offered ${offer.size}`);
  if (req.maxDeliveryDays && offer.deliveryDays > req.maxDeliveryDays) issues.push(`Delivery: requested within ${req.maxDeliveryDays} days, offered ${offer.deliveryDays} days`);
  if (req.maxBudgetCents && offer.totalCents > req.maxBudgetCents) issues.push(`Budget: requested ${formatMoney(req.maxBudgetCents)}, offered ${formatMoney(offer.totalCents)}`);
  return issues;
}
export default function Workspace() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [sort, setSort] = useState("match");
  const [guided, setGuided] = useState<(typeof scenarios)[number] | null>(null);
  const [selected, setSelected] = useState<Offer | null>(null);
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerStatus, setDrawerStatus] = useState<"review" | "initializing" | "ready" | "approving" | "success" | "error">("review");
  const [drawerError, setDrawerError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const lock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const approvalKey = useRef("");
  const closeButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const searchEpoch = useRef(0);
  async function search(value = query) {
    if (lock.current || value.trim().length < 3) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    const epoch = ++searchEpoch.current;
    searchRequest.current = controller;
    closeDrawer();
    setSearching(true);
    setSearchError("");
    setResult(null);
    try {
      const response = await fetch("/api/search", { method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal, body: JSON.stringify({ query: value }) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Search failed");
      if (epoch === searchEpoch.current) setResult(data);
    } catch (error) { if (epoch === searchEpoch.current && !controller.signal.aborted) setSearchError(error instanceof Error ? error.message : "Search failed"); }
    finally { if (epoch === searchEpoch.current) { setSearching(false); searchRequest.current = null; } }
  }
  function cancelSearch() {
    searchEpoch.current++;
    searchRequest.current?.abort();
    searchRequest.current = null;
    setSearching(false);
    setSearchError("Search canceled. You can submit another request.");
  }
  function closeDrawer() {
    if (drawerStatus === "approving") return;
    request.current?.abort();
    request.current = null;
    lock.current = false;
    setDrawerOpen(false);
    setSelected(null);
    setSelectedOfferId(null);
    setCheckout(null);
    setOrder(null);
    setDrawerError("");
    setAccepted(false);
    setNeedsReconciliation(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }
  useEffect(() => {
    if (!drawerOpen) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !lock.current) closeButton.current?.click();
      if (event.key !== "Tab" || !drawerRef.current) return;
      const items = [...drawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])')];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  async function initialize(offer: Offer, acceptedRevision: boolean) {
    if (lock.current) return;
    lock.current = true;
    const controller = new AbortController();
    request.current = controller;
    setSelectedOfferId(offer.id);
    setDrawerStatus("initializing");
    setDrawerError("");
    try {
      const budget = result?.requirements.maxBudgetCents;
      const response = await fetch("/api/checkout", {
        method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ productId: offer.productId, variantId: offer.variantId, quantity: offer.quantity,
          requestId: result?.requestId,
          maxBudgetCents: budget && acceptedRevision && offer.totalCents > budget ? offer.totalCents : budget }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Checkout initialization failed");
      if (data.totalCents !== offer.totalCents) throw Error("The final quote changed. Search again to review the new price.");
      setCheckout(data);
      approvalKey.current = crypto.randomUUID();
      setDrawerStatus("ready");
    } catch (error) {
      if (!controller.signal.aborted) { setDrawerError(error instanceof Error ? error.message : "Checkout initialization failed"); setDrawerStatus("error"); }
    } finally { if (request.current === controller) { lock.current = false; request.current = null; } }
  }
  function select(offer: Offer) {
    if (lock.current || searching) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected(offer);
    setSelectedOfferId(offer.id);
    setCheckout(null);
    setOrder(null);
    setNeedsReconciliation(false);
    setAccepted(false);
    setDrawerError("");
    setDrawerOpen(true);
    if (result && unmet(offer, result.requirements).length) setDrawerStatus("review");
    else void initialize(offer, false);
  }
  async function approve() {
    if (!checkout || lock.current) return;
    lock.current = true;
    setDrawerStatus("approving");
    setDrawerError("");
    try {
      const response = await fetch(`/api/checkout/${checkout.id}/approve`, {
        method: "POST", headers: { "content-type": "application/json", "x-checkout-token": checkout.accessToken },
        body: JSON.stringify({ approvedTotalCents: checkout.totalCents, idempotencyKey: approvalKey.current }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Sandbox purchase failed");
      if (data.status !== "confirmed" || !data.order?.id) { setNeedsReconciliation(true); throw Error("Payment state needs reconciliation. Check the transaction before retrying."); }
      setOrder(data.order);
      setDrawerStatus("success");
    } catch (error) { const message = error instanceof Error ? error.message : "Sandbox purchase failed"; if (/expired|Price changed/.test(message)) setCheckout(null); setDrawerError(message); setDrawerStatus("error"); }
    finally { lock.current = false; }
  }
  const sorted = [...(result?.offers || [])].sort((a, b) => sort === "price" ? a.totalCents - b.totalCents : sort === "delivery" ? a.deliveryDays - b.deliveryDays : b.score - a.score);
  const exact = result ? sorted.filter((offer) => !unmet(offer, result.requirements).length) : [];
  const alternatives = result ? sorted.filter((offer) => unmet(offer, result.requirements).length) : [];
  const issues = selected && result ? unmet(selected, result.requirements) : [];
  function renderOffers(items: Offer[]) {
    return items.map((offer) => {
      const gaps = result ? unmet(offer, result.requirements) : [];
      const busy = selectedOfferId === offer.id && drawerStatus === "initializing";
      return <article className={`offer ${selectedOfferId === offer.id ? "offer-selected" : ""}`} key={offer.id}>
        <div className="offer-image"><Image src={offer.image} alt={`${offer.productName} representative product image`} width={140} height={120} /></div>
        <div className="offer-body">
          <div className="offer-title"><h3>{offer.productName}</h3><span className={`tag ${gaps.length ? "amber" : "success"}`}>{gaps.length ? "Alternative" : "Exact requirements"}</span></div>
          <p>{offer.merchantName} · {offer.color} / {offer.size} · {offer.deliveryDays} day delivery</p>
          <div className="offer-tags"><span className="tag teal">{offer.protocol === "webmcp" ? "WebMCP HTTP compatibility" : offer.protocol === "ucp" ? "UCP subset" : offer.protocol === "browser" ? browserRouteLabel : "Direct API"}</span>{guided?.merchant === offer.merchantName && <span className="tag success">Guided route</span>}<span className="tag">{offer.returnDays} day returns</span></div>
          {gaps.length > 0 && <ul className="offer-gaps">{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>}
          <small className="muted">Representative product image; variant color may differ.</small>
        </div>
        <div className="offer-price"><strong>{formatMoney(offer.totalCents)}</strong><small>Includes {formatMoney(offer.shippingCents)} shipping</small>
          <button className="btn offer-select" disabled={Boolean(selectedOfferId && drawerStatus === "initializing") || drawerStatus === "approving"} onClick={() => select(offer)} aria-label={`Select offer for ${offer.productName}, ${offer.color}, size ${offer.size}`}>
            {busy ? <><LoaderCircle className="spin" size={16} /> Preparing quote…</> : selectedOfferId === offer.id ? "Selected offer" : "Select offer"}
          </button>
        </div>
      </article>;
    });
  }
  return <main className="content workspace-page">
    <span className="eyebrow">Shopping workspace</span><h1 className="page-title">Shop with a clear view of every decision.</h1>
    <p className="subtitle">Describe what you need. Compare catalog-backed offers, then approve the exact sandbox quote you choose.</p>
    <div className="workspace-grid"><div>
      <div className="panel prompt-box"><textarea aria-label="Shopping request" placeholder="What are you looking for? Include size, budget and delivery preferences…" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="prompt-actions"><span className="muted">Searches three independent demo merchants</span>{searching ? <button className="btn" onClick={cancelSearch}>Cancel search</button> : <button className="btn primary" disabled={query.trim().length < 3} onClick={() => { setGuided(null); void search(); }}>Find offers <ArrowRight size={16} /></button>}</div></div>
      <div className="guided-scenarios" aria-label="Guided shopping scenarios">{scenarios.map((scenario) => <button key={scenario.label} className="scenario" disabled={searching} onClick={() => { setGuided(scenario); setQuery(scenario.query); void search(scenario.query); }}><span>{scenario.label}</span><strong>{scenario.merchant}</strong><small>{scenario.query}</small></button>)}</div>
      {searchError && <div className="alert" role="alert">{searchError}</div>}
      {searching && <div className="panel panel-pad search-progress" role="status"><LoaderCircle className="spin" size={18} /><div><strong>Interpreting request and querying merchants</strong><p>Recorded timings and responses will appear when the operation finishes.</p></div></div>}
      {result && <><div className="section-head"><div><h2>{result.offers.length} catalog-backed offers</h2><small>Request {result.requestId.slice(0, 8)} · {result.provider} · {result.durationMs} ms</small></div><label className="sort-control">Sort <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort offers"><option value="match">Best match</option><option value="price">Lowest total</option><option value="delivery">Fastest delivery</option></select></label></div>
        {result.execution.merchantExecutions.some((event) => event.status !== "completed") && <div className="alert" role="status">Some merchant catalog requests did not complete. Offers shown come only from responding merchants.</div>}
        {exact.length === 0 && alternatives.length > 0 && <div className="alert" role="status">No offer meets every requirement. Review the differences before preparing a checkout.</div>}
        {guided && <p className="guided-hint">Guided route: choose a <strong>{guided.merchant}</strong> offer below to try <strong>{guided.label}</strong>. Other offers remain ranked by match.</p>}
        {exact.length > 0 && <section aria-label="Exact matches"><div className="offer-section-head"><h3>Meets your requirements</h3><span>{exact.length} offers</span></div><div className="panel offer-list">{renderOffers(exact)}</div></section>}
        {alternatives.length > 0 && <section aria-label="Alternative offers"><div className="offer-section-head"><h3>Alternatives to consider</h3><span>{alternatives.length} offers · revised constraints require approval</span></div><div className="panel offer-list">{renderOffers(alternatives)}</div></section>}
        {!sorted.length && <div className="panel empty"><h3>No available products found</h3><p>Try a broader category or another guided scenario.</p></div>}
      </>}
    </div><aside className="workspace-aside"><div className="panel panel-pad"><span className="eyebrow">Extracted requirements</span>{result ? <>{([ ["Category", result.requirements.category], ["Color", result.requirements.color || "Any"], ["Size", result.requirements.size || "Any"], ["Budget", result.requirements.maxBudgetCents ? formatMoney(result.requirements.maxBudgetCents) : "Open"], ["Delivery", result.requirements.maxDeliveryDays ? `Within ${result.requirements.maxDeliveryDays} days` : "Flexible"], ["Quantity", String(result.requirements.quantity)] ] as [string,string][]).map(([label,value]) => <div className="requirement-row" key={label}><span>{label}</span><strong>{value}</strong></div>)}</> : <p className="muted">Your structured shopping requirements appear after a search.</p>}</div>
      <div className="panel panel-pad execution-card"><span className="eyebrow">Agent activity · actual events</span>{result ? <><div className="activity-event"><span>01</span><div><strong>Buyer intent extracted</strong><small>{result.provider} · {result.execution.intentMs} ms · {result.execution.mode === "inference" ? "LLM inference" : "deterministic fixture"}{result.execution.tokens ? ` · ${result.execution.tokens} tokens` : ""}</small>{result.execution.fallbackReasons?.length ? <small>Fallback: {result.execution.fallbackReasons.join(", ")}</small> : null}</div></div><div className="activity-event"><span>02</span><div><strong>Merchant catalog tools ran concurrently</strong><small>{result.execution.merchantMs} ms wall time</small>{result.execution.merchantExecutions.map((event) => <div className="merchant-event" key={event.merchantId}><b>{event.merchantId}</b><span>{event.offerCount} offers · {event.status} · {event.durationMs} ms</span></div>)}</div></div><div className="activity-event"><span>03</span><div><strong>Offers validated and ranked</strong><small>{result.offers.length} in-stock variants · deterministic ranking · {result.execution.rankingMs ?? "unmeasured"} ms sort</small></div></div>{checkout && <div className="activity-event"><span>04</span><div><strong>Checkout route selected</strong><small>{checkout.protocol} · {checkout.executionMode.replaceAll("_", " ")} · {checkout.routeDecision?.adapterResponseDurationMs ?? "unmeasured"} ms adapter</small></div></div>}{order && <div className="activity-event"><span>05</span><div><strong>Sandbox order confirmed</strong><small>{order.id.slice(0, 8)}</small></div></div>}<Link className="text-link" href={`/inspector?request=${result.requestId}`}>Open full execution trace <ArrowRight size={14} /></Link></> : <p className="muted">Merchant responses and measured durations appear here after a search.</p>}</div></aside></div>
    {drawerOpen && selected && <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !lock.current) closeDrawer(); }}><aside ref={drawerRef} className="checkout-drawer" role="dialog" aria-modal="true" aria-labelledby="checkout-title"><div className="drawer-header"><div><span className="eyebrow">Secure sandbox checkout</span><h2 id="checkout-title">{drawerStatus === "success" ? "Order confirmed" : "Review your purchase"}</h2></div><button ref={closeButton} className="icon-button" aria-label="Close checkout" disabled={drawerStatus === "approving"} onClick={closeDrawer}><X size={20} /></button></div>
      <div className="drawer-content"><div className="drawer-product"><Image src={selected.image} alt={`${selected.productName} representative product image`} width={84} height={84} /><div><strong>{selected.productName}</strong><span>{selected.merchantName}</span><small>{selected.color} / {selected.size} · Qty {selected.quantity}</small></div></div><p className="image-note">Representative product image; variant color may differ.</p>
        {drawerStatus === "success" && order && <div className="confirmation" role="status"><span className="confirmation-icon"><Check size={22} /></span><h3>Sandbox order placed</h3><p>Your {selected.productName} order is confirmed. No real payment was collected.</p><div><span>Order reference</span><strong>{order.id}</strong></div><div><span>Transaction status</span><strong>Confirmed</strong></div><div className="confirmation-links"><Link href={`/transactions?session=${checkout?.id}`}>View transaction</Link><Link href={`/inspector?session=${checkout?.id}`}>View execution trace</Link></div></div>}
        {issues.length > 0 && <div className="constraint-panel"><strong>Review changed requirements</strong><ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul><label><input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} /> I accept these revised constraints for this sandbox purchase.</label></div>}
        <div className="drawer-breakdown"><div><span>Item price × {selected.quantity}</span><strong>{formatMoney(selected.unitPriceCents * selected.quantity)}</strong></div><div><span>Shipping</span><strong>{formatMoney(selected.shippingCents)}</strong></div><div className="drawer-total"><span>Final total · USD</span><strong>{formatMoney(checkout?.totalCents ?? selected.totalCents)}</strong></div></div>
        <div className="drawer-facts"><div><span>Estimated delivery</span><strong>{selected.deliveryDays} days</strong></div><div><span>Checkout route</span><strong>{checkout ? checkout.protocol === "webmcp" ? "WebMCP HTTP compatibility" : checkout.protocol === "ucp" ? "UCP subset" : checkout.protocol === "browser" ? browserRouteLabel : "Direct API" : "Selecting route…"}</strong></div>{checkout && <><div><span>Execution</span><strong>{checkout.executionMode.replaceAll("_", " ")}</strong></div><div><span>Quote expires</span><strong>{new Date(checkout.expiresAt).toLocaleTimeString()}</strong></div></>}</div>
        {checkout && <div className="route-note"><strong>Routing decision</strong><p>{checkout.routeReason}</p>{checkout.routeDecision && <details><summary>Inspect adapter selection</summary><p>Merchant capabilities: {checkout.routeDecision.merchantCapabilities.join(", ")}. Available: {checkout.routeDecision.availableAdapters.join(", ")}. Adapter response: {checkout.routeDecision.adapterResponseDurationMs} ms.</p>{checkout.routeDecision.rejectedAdapters.map((item) => <p key={item.protocol}>{item.protocol}: {item.reason}</p>)}{checkout.routeDecision.fallbackAttempts.map((item) => <p key={item.protocol}>Fallback from {item.protocol}: {item.reason} ({item.durationMs} ms)</p>)}</details>}</div>}
        {drawerStatus === "initializing" && <div className="drawer-state" role="status"><LoaderCircle className="spin" size={20} /><div><strong>Preparing verified checkout</strong><p>Confirming inventory, price, and available route.</p></div></div>}
        {drawerStatus === "approving" && <div className="drawer-state" role="status"><LoaderCircle className="spin" size={20} /><div><strong>Executing sandbox purchase</strong><p>Waiting for payment simulation and order confirmation.</p></div></div>}
        {drawerError && <div className="alert" role="alert">{drawerError}</div>}
      </div><div className="drawer-footer">{drawerStatus === "review" && <button className="btn primary" disabled={!accepted} onClick={() => void initialize(selected, true)}>Accept changes and prepare checkout <ArrowRight size={16} /></button>}{drawerStatus === "ready" && <button className="btn primary" disabled={issues.length > 0 && !accepted} onClick={approve}><ShieldCheck size={17} /> Explicitly approve sandbox purchase</button>}{drawerStatus === "error" && !order && !needsReconciliation && <button className="btn primary" onClick={() => { if (checkout) void approve(); else if (!issues.length || accepted) void initialize(selected, accepted); }}>Retry {checkout ? "sandbox purchase" : "checkout"}</button>}{needsReconciliation && checkout && <Link className="btn primary" href={`/transactions?session=${checkout.id}`}>Review transaction state</Link>}{drawerStatus === "success" && <button className="btn" onClick={closeDrawer}>Close confirmation</button>}<button className="btn quiet" disabled={drawerStatus === "approving"} onClick={closeDrawer}>{drawerStatus === "success" ? "Done" : "Cancel"}</button></div>
    </aside></div>}
  </main>;
}
