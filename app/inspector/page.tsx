"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
type Log = { id: string; requestId: string | null; sessionId: string | null; sequence: number | null; stage: string; durationMs: number; provider: string | null; details: Record<string, unknown> | null; createdAt: string };
const title = (stage: string) => stage.replaceAll("_", " ");
const legacyOrder: Record<string, number> = { provider_fallback: 1, intent_extracted: 2, merchant_search_started: 3, merchant_catalog_tool: 4, merchant_offers_ranked: 5, shopping_search_completed: 6, checkout_initialized: 10, purchase_authorized: 20, payment_ambiguous: 30, payment_failed: 30, payment_succeeded: 30, order_confirmed: 40, payment_reconciled: 40, browser_checkout_completed: 50 };
function eventOrder(a: Log, b: Log) {
  if (a.sequence !== null && b.sequence !== null) return a.sequence - b.sequence;
  const time = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  return time || (legacyOrder[a.stage] || 99) - (legacyOrder[b.stage] || 99);
}
export default function Inspector() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [selected, setSelected] = useState("");
  const [kind, setKind] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const focus = params.get("request") ? `request:${params.get("request")}` : params.get("session") ? `session:${params.get("session")}` : "";
    const url = focus ? `/api/traces?${params.get("request") ? "request" : "session"}=${encodeURIComponent(focus.split(":")[1])}` : "/api/traces";
    fetch(url).then(async (response) => { const data = await response.json(); if (!response.ok) throw Error(data.error || "Could not load traces"); return data; })
      .then((data) => { setLogs(data.logs || []); if (focus) setSelected(focus); })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load traces"))
      .finally(() => setLoading(false));
  }, []);
  const groups = new Map<string, Log[]>();
  for (const log of logs) {
    const key = log.sessionId ? `session:${log.sessionId}` : `request:${log.requestId}`;
    groups.set(key, [...(groups.get(key) || []), log]);
  }
  const sessions = [...groups.entries()].filter(([key]) => kind === "all" || key.startsWith(`${kind}:`)).sort((a, b) => new Date(b[1][0].createdAt).getTime() - new Date(a[1][0].createdAt).getTime());
  const active = selected && groups.has(selected) ? selected : sessions[0]?.[0];
  const events = [...(groups.get(active) || [])].sort(eventOrder);
  const summedMs = events.filter((event) => event.stage !== "shopping_search_completed").reduce((sum, event) => sum + event.durationMs, 0);
  const wallMs = events.find((event) => event.stage === "shopping_search_completed")?.durationMs;
  const observedSpanMs = events.length > 1 ? new Date(events.at(-1)!.createdAt).getTime() - new Date(events[0].createdAt).getTime() : null;
  const parentRequest = events.find((event) => event.requestId)?.requestId;
  const orderId = events.find((event) => event.stage === "order_confirmed" || event.stage === "payment_reconciled")?.details?.orderId;
  const outcome = events.some((event) => event.stage === "order_confirmed" || event.stage === "payment_reconciled") ? "Order confirmed" : events.some((event) => /failed|error|ambiguous/.test(event.stage)) ? "Needs attention" : events.some((event) => event.stage === "merchant_offers_ranked") ? "Offers ranked" : "In progress";
  const merchantEvents = events.filter((event) => event.stage === "merchant_catalog_tool");
  const maximumOffset = Math.max(1, ...merchantEvents.map((event) => Number(event.details?.endOffsetMs) || 0));
  return <main className="content"><span className="eyebrow">Execution inspector</span><h1 className="page-title">Follow a shopping session.</h1><p className="subtitle">Recorded causal order, parallel merchant work, checkout decisions, and sandbox outcomes. Technical details are sanitized.</p>
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="inspector-toolbar"><label>Show <select value={kind} onChange={(event) => { setKind(event.target.value); setSelected(""); }}><option value="all">All sessions</option><option value="request">Shopping requests</option><option value="session">Checkouts</option></select></label><span>{sessions.length} sessions shown</span></div>
    {loading ? <div className="panel empty" role="status">Loading recorded sessions…</div> : !sessions.length ? <div className="panel empty"><h3>No execution events yet</h3><p>Search for a product or start a sandbox checkout to create a trace.</p></div> : <div className="inspector-layout"><nav className="panel session-list" aria-label="Recorded shopping sessions">{sessions.map(([key, group]) => <button key={key} className={key === active ? "active" : ""} onClick={() => setSelected(key)}><span>{key.startsWith("request:") ? "Shopping request" : "Checkout session"}</span><strong>{key.split(":")[1].slice(0, 8)}</strong><small>{group.length} events · {new Date(group[0].createdAt).toLocaleString()}</small></button>)}</nav>
      <section className="panel session-detail"><div className="session-summary"><span className="eyebrow">{active.startsWith("request:") ? "Buyer and merchant agents" : "Checkout execution"}</span><h2>Session {active.split(":")[1].slice(0, 8)}</h2><p><span className={`tag ${outcome === "Needs attention" ? "amber" : "success"}`}>{outcome}</span><span>{events.length} recorded events</span></p><div className="trace-measures">{wallMs !== undefined && <span><strong>{wallMs} ms</strong> measured search wall time</span>}{wallMs === undefined && observedSpanMs !== null && <span><strong>{observedSpanMs} ms</strong> observed event span</span>}<span><strong>{summedMs} ms</strong> summed stage durations</span></div>{parentRequest && active.startsWith("session:") && <Link className="text-link" href={`/inspector?request=${parentRequest}`}>Parent shopping request {parentRequest.slice(0, 8)} →</Link>}{typeof orderId === "string" && <p>Order reference: <strong>{orderId}</strong></p>}</div>
      {merchantEvents.length > 0 && merchantEvents.every((event) => typeof event.details?.startOffsetMs === "number") && <div className="parallel-work"><strong>Concurrent merchant catalog calls</strong><small>Bars share a local search wall-time scale; they are not added to calculate wall time.</small>{merchantEvents.map((event) => { const start = Number(event.details?.startOffsetMs); const end = Number(event.details?.endOffsetMs); return <div className="parallel-row" key={event.id}><span>{String(event.details?.merchantId)}</span><div><i style={{ marginLeft: `${start / maximumOffset * 100}%`, width: `${Math.max(0, end - start) / maximumOffset * 100}%` }} /></div><b>{event.durationMs} ms</b></div>; })}</div>}
      <ol className="event-timeline">{events.map((event) => <li key={event.id}><span className="event-marker" /><div className="event-card"><div className="event-heading"><strong>{title(event.stage)}</strong><span>{event.durationMs} ms</span></div><p>{event.provider || "Deterministic operation"} · {new Date(event.createdAt).toLocaleTimeString()}{event.sequence === null ? " · legacy order inferred" : ""}</p>{event.details && <details className="trace-details"><summary>Technical details</summary><pre>{JSON.stringify(event.details, null, 2)}</pre></details>}</div></li>)}</ol></section></div>}
  </main>;
}
