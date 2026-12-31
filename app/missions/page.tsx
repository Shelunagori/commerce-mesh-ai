"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Clock3, LoaderCircle, RotateCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatMoney, type Offer, type Requirements } from "@/lib/domain";
import styles from "./missions.module.css";

type Selection = { itemId: string; offer: Offer };
type Plan = { id: string; revision: number; selections: Selection[]; totalCents: number; status: string; expiresAt: string };
type Item = { id: string; status: string; sessionId: string | null; requirements: Requirements };
type Attempt = { id: string; itemId: string; planId: string; status: string; detail: string | null; sessionId: string | null };
type Event = { id: string; itemId: string | null; stage: string; createdAt: string; details: unknown; durationMs: number | null };
type Detail = {
  mission: { id: string; status: string; budgetCents: number | null; query: string; requirements: { strategy?: "cost" | "fastest" | "match" } };
  items: Item[]; plans: Plan[]; events: Event[]; attempts: Attempt[];
  confirmedCents: number; remainingCents: number | null;
};
type History = { id: string; query: string; status: string };
const scenarios = [
  { title: "Multi-merchant purchasing", description: "Shoes, a backpack, and a lamp within a shared delivery window.", query: "I need comfortable black running shoes in size 9, a black backpack, and a black desk lamp. My budget is $300 and everything must arrive within 4 days." },
  { title: "Budget constraint challenge", description: "See the lowest complete plan when the requested budget is too low.", query: "I need black running shoes in size 10 and a black backpack. My budget is $100 and both must arrive within 3 days." },
];
const strategyNames = { cost: "Lowest total cost", fastest: "Fastest complete delivery", match: "Best constraint match" };
const storageKey = "commerce-mission-active";
const maxCooldownRetries = 3;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const eventInfo = (event: Event) => event.details as { message?: string; intentionallyInjected?: boolean; order?: { order?: { id?: string } }; retryAfterSeconds?: number } | null;
const titleCase = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());

function Stepper({ status }: { status: string }) {
  const active = status === "planning" ? 1 : status === "awaiting_approval" ? 2 : status === "executing" ? 3 : 4;
  return <ol className={styles.stepper} aria-label="Mission progress">
    {["Request", "Planning", "Approval", "Execution", "Outcome"].map((label, index) => {
      const state = index < active ? "complete" : index === active ? "current" : "upcoming";
      return <li key={label} className={styles[state]} aria-current={state === "current" ? "step" : undefined}>
        <span className={styles.stepLine} />
        <span>{label}</span>
      </li>;
    })}
  </ol>;
}

function Requirement({ item }: { item: Item }) {
  const req = item.requirements;
  const parts = [req.color, req.size ? `size ${req.size}` : null, req.quantity > 1 ? `qty ${req.quantity}` : null, req.maxDeliveryDays ? `within ${req.maxDeliveryDays} days` : null].filter(Boolean);
  return <span>{req.category}{parts.length ? ` · ${parts.join(" · ")}` : ""}</span>;
}

export default function MissionsPage() {
  const [query, setQuery] = useState(scenarios[0].query);
  const [strategy, setStrategy] = useState<"cost" | "fastest" | "match">("cost");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [explanation, setExplanation] = useState("");
  const [history, setHistory] = useState<History[]>([]);
  const [driver, setDriver] = useState<"idle" | "running" | "paused">("idle");
  const [driverNote, setDriverNote] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [runVersion, setRunVersion] = useState(0);
  const busyRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  const planRef = useRef<HTMLDivElement>(null);

  const loadMission = useCallback(async (id: string) => {
    const response = await fetch(`/api/missions/${id}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Mission could not be loaded for this visitor.");
    const value = await response.json() as Detail;
    if (selectedIdRef.current === id) setDetail(value);
    return value;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      try {
        const response = await fetch("/api/missions", { cache: "no-store" });
        if (!response.ok) return;
        const value = await response.json() as { missions: History[] };
        if (cancelled) return;
        setHistory(value.missions || []);
        const saved = localStorage.getItem(storageKey);
        if (saved && value.missions.some(mission => mission.id === saved)) { selectedIdRef.current = saved; await loadMission(saved); }
      } catch { /* The creation form stays usable when history is unavailable. */ }
    }
    void restore();
    return () => { cancelled = true; };
  }, [loadMission]);

  const secondsLeft = cooldownUntil ? Math.max(0, Math.ceil((cooldownUntil - clock) / 1000)) : 0;
  useEffect(() => {
    if (!cooldownUntil) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const missionId = detail?.mission.id;
  const missionStatus = detail?.mission.status;
  useEffect(() => {
    if (!missionId || missionStatus !== "executing") return;
    const id = missionId;
    let cancelled = false;
    async function drive() {
      setDriver("running");
      setDriverNote("");
      let cooldownRetries = 0;
      let completedSteps = 0;
      while (!cancelled && completedSteps <= 10) {
        let current: Detail;
        try { current = await loadMission(id); }
        catch { setDriverNote("Connection interrupted. Resume when the mission is reachable."); break; }
        if (cancelled || current.mission.status !== "executing") break;
        const stepRequest = fetch(`/api/missions/${id}/action`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "step", planId: current.plans[0]?.id }),
          signal: AbortSignal.timeout(60_000),
        }).catch(() => null);
        let settled = false;
        void stepRequest.then(() => { settled = true; });
        while (!settled && !cancelled) {
          await wait(900);
          if (!settled && !cancelled) await loadMission(id).catch(() => null);
        }
        const response = await stepRequest;
        if (cancelled) break;
        if (!response) { setDriverNote("Connection interrupted. No new checkout will be attempted until you resume."); break; }
        const result = await response.json().catch(() => ({})) as { status?: string; error?: string; message?: string; retryAfterSeconds?: number };
        if (response.ok && (result.status === "confirmed" || result.status === "completed")) {
          completedSteps++;
          cooldownRetries = 0;
          setCooldownUntil(null);
          const updated = await loadMission(id);
          if (updated.mission.status !== "executing") break;
          continue;
        }
        if (response.status === 429 && result.status === "cooldown") {
          if (++cooldownRetries > maxCooldownRetries) { setDriverNote("Browser capacity is still unavailable. Resume after the provider cooldown."); break; }
          const retryAfter = Math.max(1, Math.min(60, Number(result.retryAfterSeconds || response.headers.get("Retry-After") || 20)));
          setClock(Date.now());
          setCooldownUntil(Date.now() + retryAfter * 1000);
          setDriverNote(result.message || "Waiting for remote browser capacity. No purchase is in progress.");
          await wait(retryAfter * 1000);
          if (cancelled) break;
          setCooldownUntil(null);
          continue;
        }
        if (response.status === 202 && result.status === "executing") {
          let moved = false;
          const confirmedBefore = current.items.filter(item => item.status === "confirmed").length;
          for (let poll = 0; poll < 45 && !cancelled; poll++) {
            await wait(2000);
            if (cancelled) break;
            const updated = await loadMission(id).catch(() => null);
            if (!updated) continue;
            if (updated.mission.status !== "executing" || updated.items.filter(item => item.status === "confirmed").length > confirmedBefore) { moved = true; break; }
          }
          if (moved && !cancelled) continue;
          setDriverNote("The checkout has not reported a final outcome. Check its existing order before any retry.");
          break;
        }
        await loadMission(id).catch(() => null);
        setDriverNote(result.error || result.message || "Execution stopped. Review the recorded outcome before continuing.");
        break;
      }
      if (!cancelled) { setCooldownUntil(null); setDriver(previous => previous === "running" ? "paused" : previous); }
    }
    void drive();
    return () => { cancelled = true; };
  }, [missionId, missionStatus, runVersion, loadMission]);

  async function create() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy("planning"); setError(""); setDetail(null); setExplanation(""); selectedIdRef.current = null;
    try {
      const response = await fetch("/api/missions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, strategy }) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Planning failed");
      setExplanation(value.explanation || "");
      localStorage.setItem(storageKey, value.missionId);
      selectedIdRef.current = value.missionId;
      await loadMission(value.missionId);
      setHistory(previous => [{ id: value.missionId, query, status: value.feasible ? "awaiting_approval" : "planning" }, ...previous]);
      requestAnimationFrame(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Planning failed"); }
    finally { busyRef.current = false; setBusy(""); }
  }

  async function act(action: "approve" | "replan" | "reconcile", revision?: { query?: string; budgetCents?: number; strategy?: typeof strategy }) {
    if (!detail || busyRef.current) return;
    busyRef.current = true;
    setBusy(action); setError("");
    try {
      const response = await fetch(`/api/missions/${detail.mission.id}/action`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, planId: detail.plans[0]?.id, ...revision }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || value.detail || "Mission action failed");
      if (value.explanation) setExplanation(value.explanation);
      await loadMission(detail.mission.id);
      if (action === "replan") {
        setEditing(false);
        if (revision?.query) setHistory(previous => previous.map(mission => mission.id === detail.mission.id ? { ...mission, query: revision.query! } : mission));
        requestAnimationFrame(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      }
      if (action === "approve") requestAnimationFrame(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mission action failed");
      await loadMission(detail.mission.id).catch(() => null);
    } finally { busyRef.current = false; setBusy(""); }
  }

  function selectMission(id: string) {
    setError(""); setExplanation(""); setDriverNote(""); setEditing(false);
    localStorage.setItem(storageKey, id);
    selectedIdRef.current = id;
    void loadMission(id).then(() => requestAnimationFrame(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))).catch(cause => setError(cause.message));
  }

  function beginEdit() {
    if (!detail) return;
    setQuery(detail.mission.query);
    setStrategy(detail.mission.requirements.strategy || "cost");
    setEditing(true);
    setError("");
  }

  function withBudget(objective: string, cents: number) {
    const amount = formatMoney(cents);
    return /(?:budget\s*(?:is|of)?|under|below|maximum)\s*\$\s*\d+(?:\.\d{1,2})?/i.test(objective)
      ? objective.replace(/((?:budget\s*(?:is|of)?|under|below|maximum)\s*)\$\s*\d+(?:\.\d{1,2})?/i, (_, prefix: string) => `${prefix}${amount}`)
      : `${objective.trim()} My budget is ${amount}.`;
  }

  const plan = detail?.plans[0]?.status === "superseded" && detail.events.at(-1)?.stage === "replan_unavailable" ? undefined : detail?.plans[0];
  const budget = detail?.mission.budgetCents;
  const currentConfirmed = detail?.attempts.filter(attempt => attempt.planId === plan?.id && attempt.status === "confirmed").reduce((total, attempt) => total + (plan?.selections.find(selection => selection.itemId === attempt.itemId)?.offer.totalCents || 0), 0) || 0;
  const priorSpend = (detail?.confirmedCents || 0) - currentConfirmed;
  const projectedRemaining = budget == null || !plan ? null : budget - priorSpend - plan.totalCents;
  const planEvent = detail?.events.toReversed().find(event => ["plan_optimized", "replanned"].includes(event.stage) && (event.details as { planId?: string } | null)?.planId === plan?.id);
  const minimumBudget = (planEvent?.details as { minimumBudgetCents?: number } | null)?.minimumBudgetCents ?? (plan ? priorSpend + plan.totalCents : null);
  const canEdit = !!detail && ["planning", "awaiting_approval", "partially_completed"].includes(detail.mission.status) && !detail.attempts.some(attempt => ["executing", "cooldown", "reconciliation_required"].includes(attempt.status));
  const authorizedOutstanding = detail && plan && ["executing", "reconciliation_required"].includes(detail.mission.status)
    ? plan.selections.filter(selection => detail.items.find(item => item.id === selection.itemId)?.status !== "confirmed").reduce((total, selection) => total + selection.offer.totalCents, 0) : 0;
  const approvedPlan = detail?.events.some(event => event.stage === "plan_authorized" && (event.details as { planId?: string } | null)?.planId === plan?.id);
  const active = detail && ["executing", "completed", "partially_completed", "reconciliation_required"].includes(detail.mission.status) && approvedPlan;
  const strategyLabel = detail ? strategyNames[detail.mission.requirements.strategy || "cost"] : strategyNames[strategy];
  const selectedMerchants = new Set(plan?.selections.map(selection => selection.offer.merchantId));
  const completedCount = detail?.items.filter(item => item.status === "confirmed").length || 0;
  const selectedItem = detail?.items.find(item => item.status === "executing" || item.status === "cooldown");
  const isReview = !!detail && !active;

  return <main className={`content ${styles.page}`}>
    <header className={styles.pageHeader}>
      <span className="eyebrow">CommerceMesh / Purchase Missions</span>
      <h1 className="page-title">One objective. A coordinated purchase.</h1>
      <p className="subtitle">Plan across merchants, approve the exact total once, and follow every sandbox order as it happens.</p>
    </header>

    {!detail ? <section className={styles.creation} aria-labelledby="new-mission-title">
      <div className={styles.sectionTitle}><div><span className="eyebrow">New mission</span><h2 id="new-mission-title">Describe what you need</h2></div><span className={styles.sandboxNote}><ShieldCheck size={16} /> Sandbox purchases only</span></div>
      <label className={styles.fieldLabel} htmlFor="mission-query">Products, preferences, shared budget and delivery deadline</label>
      <textarea id="mission-query" className={styles.editor} value={query} onChange={event => setQuery(event.target.value)} rows={4} />
      <div className={styles.scenarios} aria-label="Example missions">{scenarios.map(scenario => <button type="button" key={scenario.title} className={styles.scenario} onClick={() => setQuery(scenario.query)}><strong>{scenario.title}</strong><span>{scenario.description}</span><ArrowRight size={16} aria-hidden="true" /></button>)}</div>
      <div className={styles.createActions}><label htmlFor="mission-strategy">Optimize for</label><select id="mission-strategy" value={strategy} onChange={event => setStrategy(event.target.value as typeof strategy)}>{Object.entries(strategyNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="button" className="btn primary" disabled={!!busy || query.trim().length < 12} onClick={create}>{busy === "planning" ? <LoaderCircle className={styles.spin} /> : <ArrowRight />} {busy === "planning" ? "Planning mission…" : "Build purchasing plan"}</button></div>
    </section> : editing ? <section className={styles.creation} aria-label="Edit mission"><div className={styles.sectionTitle}><div><span className="eyebrow">Mission {detail.mission.id.slice(0, 8)}</span><h2>Edit mission</h2></div></div><p className={styles.editHint}>Keep the same items and update their preferences, delivery constraints or shared budget. Confirmed items cannot change. Saving creates a new plan revision and requires fresh approval.</p><label className={styles.fieldLabel} htmlFor="mission-edit-query">Buyer objective and constraints</label><textarea id="mission-edit-query" className={styles.editor} value={query} onChange={event => setQuery(event.target.value)} rows={4} /><div className={styles.createActions}><label htmlFor="mission-edit-strategy">Optimize for</label><select id="mission-edit-strategy" value={strategy} onChange={event => setStrategy(event.target.value as typeof strategy)}>{Object.entries(strategyNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button type="button" className="btn" onClick={() => setEditing(false)} disabled={!!busy}>Cancel</button><button type="button" className="btn primary" onClick={() => act("replan", { query, strategy })} disabled={!!busy || query.trim().length < 12}>{busy === "replan" ? <LoaderCircle className={styles.spin} /> : <RotateCw />} {busy === "replan" ? "Re-optimizing mission…" : "Save and re-optimize"}</button></div></section> : <section className={styles.requestSummary} aria-label="Current request"><div><span className="eyebrow">Buyer objective</span><p>{detail.mission.query}</p></div><div className={styles.summaryActions}>{canEdit && <button type="button" className="btn" onClick={beginEdit}>Edit mission</button>}<button type="button" className="btn" onClick={() => { localStorage.removeItem(storageKey); selectedIdRef.current = null; setDetail(null); setError(""); setDriverNote(""); setEditing(false); }}>New mission</button></div></section>}

    {error && <div className={styles.alert} role="alert">{error}</div>}
    {detail && <div ref={planRef} className={styles.missionArea}>
      <section className={styles.missionCard} aria-label="Purchase mission">
        <div className={styles.missionHeading}><div><span className="eyebrow">Mission {detail.mission.id.slice(0, 8)}</span><h2>{active ? detail.mission.status === "completed" ? "Mission outcome" : "Mission execution" : "Purchase mission"}</h2><p>{detail.items.length} {detail.items.length === 1 ? "product" : "products"} · {selectedMerchants.size} {selectedMerchants.size === 1 ? "merchant" : "merchants"}{plan ? ` · Revision ${plan.revision}` : ""}</p></div><span className={`${styles.statusPill} ${styles[detail.mission.status] || ""}`}>{titleCase(detail.mission.status)}</span></div>
        <Stepper status={detail.mission.status} />

        {isReview ? <div className={styles.review}>
          {plan ? <>
            <div className={styles.budgetGrid}><div><span>Global budget</span><strong>{budget == null ? "No cap" : formatMoney(budget)}</strong></div><div><span>{plan.revision > 1 ? "Revised plan" : "Optimized total"}</span><strong>{formatMoney(plan.totalCents)}</strong></div><div><span>Projected remaining</span><strong className={projectedRemaining != null && projectedRemaining < 0 ? styles.negative : styles.positive}>{projectedRemaining == null ? "—" : formatMoney(projectedRemaining)}</strong></div></div>
            {budget != null && <div className={`${styles.budgetTrack} ${projectedRemaining != null && projectedRemaining < 0 ? styles.overBudget : ""}`} role="meter" aria-label="Projected budget usage" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(budget, priorSpend + plan.totalCents)} aria-valuetext={`${formatMoney(priorSpend + plan.totalCents)} planned against ${formatMoney(budget)}`}><span style={{ width: `${Math.min(100, (priorSpend + plan.totalCents) / budget * 100)}%` }} /></div>}
            {detail.mission.status === "awaiting_approval" && (budget == null || projectedRemaining! >= 0) && <div className={styles.approvalBar}><button type="button" className={styles.approvalButton} onClick={() => act("approve")} disabled={!!busy}>{busy === "approve" ? <LoaderCircle className={styles.spin} /> : <ShieldCheck size={19} />} {busy === "approve" ? "Authorizing exact plan…" : `Approve & execute mission — ${formatMoney(plan.totalCents)}`}</button><span>One exact-plan authorization · Sandbox purchases only</span></div>}
            <div className={styles.planIntro}><div><h3>Optimized purchasing plan</h3><p>{strategyLabel} · {explanation || (detail.events.find(event => event.stage === "plan_optimized")?.details as { explanation?: string } | null)?.explanation || "Catalog-backed offers selected under the stated constraints."}</p></div><span>{plan.selections.length} selected</span></div>
            <div className={styles.offerList}>{plan.selections.map(selection => { const item = detail.items.find(candidate => candidate.id === selection.itemId); const offer = selection.offer; return <div key={selection.itemId} className={styles.offerRow}><Image src={offer.image} alt="" width={76} height={76} loading="eager" className={styles.productImage} /><div className={styles.offerInfo}><strong>{offer.productName}</strong><p>{offer.merchantName} · {offer.color} · size {offer.size} · {offer.deliveryDays} {offer.deliveryDays === 1 ? "day" : "days"} · <span className={styles.route}>{offer.protocol === "webmcp" ? "WebMCP HTTP" : offer.protocol.toUpperCase()}</span></p><p className={styles.requirement}>Requested: {item && <Requirement item={item} />}</p><p className={styles.priceBreakdown}>{offer.quantity} × {formatMoney(offer.unitPriceCents)} + {formatMoney(offer.shippingCents)} shipping</p></div><strong className={styles.offerTotal}>{formatMoney(offer.totalCents)}</strong></div>; })}</div>
            <div className={styles.planTotal}><span>Total including shipping</span><strong>{formatMoney(plan.totalCents)}</strong></div>
            {priorSpend > 0 && <p className={styles.priorSpend}>{formatMoney(priorSpend)} from earlier confirmed orders remains preserved. The revised total covers unfinished items only.</p>}
            <div className={`${styles.validation} ${projectedRemaining != null && projectedRemaining < 0 ? styles.invalid : ""}`}><Check size={18} aria-hidden="true" />{projectedRemaining != null && projectedRemaining < 0 ? `This plan is ${formatMoney(-projectedRemaining)} over the shared budget. ${priorSpend > 0 ? `${formatMoney(priorSpend)} is already confirmed. ` : ""}The lowest-cost complete plan needs a total budget of ${formatMoney(minimumBudget ?? priorSpend + plan.totalCents)}. Edit requirements or raise the budget before approval.` : "Selected catalog offers meet the stated item, inventory snapshot, delivery and budget constraints. Quotes are checked again before purchase."}</div>
            {projectedRemaining != null && projectedRemaining < 0 && canEdit && <div className={styles.budgetActions}><button type="button" className="btn" onClick={beginEdit} disabled={!!busy}>Edit requirements</button>{minimumBudget != null && <button type="button" className="btn primary" onClick={() => { const revisedQuery = withBudget(detail.mission.query, minimumBudget); setQuery(revisedQuery); setStrategy("cost"); void act("replan", { query: revisedQuery, budgetCents: minimumBudget, strategy: "cost" }); }} disabled={!!busy}>{busy === "replan" ? <LoaderCircle className={styles.spin} /> : <RotateCw />} {busy === "replan" ? "Re-optimizing mission…" : `Use ${formatMoney(minimumBudget)} budget${detail.mission.requirements.strategy !== "cost" ? " · lowest cost" : ""}`}</button>}</div>}
          </> : <div className={styles.emptyPlan}><h3>No complete purchasing plan</h3><p>{explanation || "No catalog-backed combination meets the requested constraints."}</p>{canEdit && <button type="button" className="btn" onClick={beginEdit}>Edit mission</button>}</div>}
        </div> : <div className={styles.execution}>
          <div className={styles.executionTop}><div><span className="eyebrow">Recorded progress</span><h3>{detail.mission.status === "completed" ? "All requested orders confirmed" : `${completedCount} of ${detail.items.length} orders confirmed`}</h3><p>{selectedItem ? `${selectedItem.status === "cooldown" ? "Waiting to resume" : "Executing"}: ${plan?.selections.find(selection => selection.itemId === selectedItem.id)?.offer.productName || selectedItem.requirements.category}` : detail.mission.status === "completed" ? "The mission has reached its recorded final outcome." : detail.mission.status === "reconciliation_required" ? "A checkout outcome needs reconciliation before further purchases." : detail.mission.status === "partially_completed" ? "Confirmed orders are preserved. Review the unfinished item before replanning." : "Continuing approved items from persisted state."}</p></div><div className={styles.progressCount}>{completedCount}/{detail.items.length}</div></div>
          <div className={styles.executionTrack} role="progressbar" aria-label="Confirmed orders" aria-valuenow={completedCount} aria-valuemin={0} aria-valuemax={detail.items.length}><span style={{ width: `${detail.items.length ? completedCount / detail.items.length * 100 : 0}%` }} /></div>
          {secondsLeft > 0 && <div className={styles.cooldown} role="status"><Clock3 size={18} /> Remote browser capacity cooldown: {secondsLeft}s remaining. The current checkout has not been purchased.</div>}
          {driverNote && detail.mission.status === "executing" && <p className={styles.driverNote} role="status">{driverNote}</p>}
          <div className={styles.executionItems}>{detail.items.map(item => { const selection = plan?.selections.find(candidate => candidate.itemId === item.id) || detail.plans.flatMap(revision => revision.selections).find(candidate => candidate.itemId === item.id); const offer = selection?.offer; const attempt = detail.attempts.find(candidate => candidate.itemId === item.id && candidate.planId === plan?.id) || detail.attempts.find(candidate => candidate.itemId === item.id); const order = detail.events.find(event => event.itemId === item.id && (event.stage === "order_confirmed" || event.stage === "order_reconciled")); const orderId = (order ? eventInfo(order)?.order?.order?.id : undefined) || (order?.details as { orderId?: string } | null)?.orderId; return <div key={item.id} className={styles.executionRow}><span className={`${styles.itemIcon} ${styles[item.status] || ""}`}>{item.status === "confirmed" ? <Check size={16} /> : ["executing", "cooldown"].includes(item.status) ? <LoaderCircle size={17} className={styles.spin} /> : <span>·</span>}</span><div><strong>{offer?.productName || item.requirements.category}</strong><p>{offer?.merchantName || "Catalog offer"} · {offer?.protocol === "webmcp" ? "WebMCP HTTP" : offer?.protocol?.toUpperCase() || "Route pending"}</p>{orderId && <small>Order {orderId.slice(0, 8)} · <Link href="/transactions">View transactions</Link></small>}{attempt?.detail && ["failed", "reconciliation_required"].includes(attempt.status) && <small className={styles.errorText}>{attempt.detail}</small>}</div><span className={`${styles.itemPill} ${styles[item.status] || ""}`}>{titleCase(item.status)}</span></div>; })}</div>
          <div className={styles.spendGrid}><div><span>Confirmed spend</span><strong>{formatMoney(detail.confirmedCents)}</strong></div><div><span>Authorized outstanding</span><strong>{formatMoney(authorizedOutstanding)}</strong></div><div><span>Unallocated budget</span><strong>{budget == null ? "—" : formatMoney(budget - detail.confirmedCents - authorizedOutstanding)}</strong></div></div>
          {detail.mission.status === "executing" && <div className={styles.executionNote}><p>{driver === "running" ? "Approved items continue automatically while this page is open. Closing the tab pauses client-driven steps; completed orders remain saved." : "Execution is paused in this tab. Confirmed orders remain saved."}</p>{driver === "paused" && <button type="button" className="btn primary" onClick={() => { setDriver("idle"); setRunVersion(version => version + 1); }}><RotateCw /> Resume approved mission</button>}</div>}
          {detail.mission.status === "partially_completed" && <div className={styles.recovery}><strong>Recovery decision required</strong><p>Confirmed orders remain in place. Replanning searches unfinished items only and requires approval of the new revision.</p><div className={styles.budgetActions}><button type="button" className="btn" onClick={beginEdit} disabled={!!busy}>Edit mission</button><button type="button" className="btn primary" onClick={() => act("replan")} disabled={!!busy}>{busy === "replan" ? <LoaderCircle className={styles.spin} /> : <RotateCw />} {busy === "replan" ? "Searching alternatives…" : "Replan unfinished items"}</button></div></div>}
          {detail.mission.status === "reconciliation_required" && <div className={styles.recovery}><strong>Payment outcome unresolved</strong><p>No item will be retried until its existing checkout is reconciled. A confirmed order is preserved if found.</p><button type="button" className="btn" onClick={() => act("reconcile")} disabled={!!busy}>{busy === "reconcile" ? "Checking existing order…" : "Check existing order outcome"}</button></div>}
          {detail.mission.status === "completed" && <div className={styles.outcome}><Check size={19} /><div><strong>Mission completed</strong><p>{completedCount} confirmed sandbox {completedCount === 1 ? "order" : "orders"} · {formatMoney(detail.confirmedCents)} spent{detail.remainingCents != null ? ` · ${formatMoney(detail.remainingCents)} remaining` : ""}</p></div></div>}
        </div>}
      </section>
      {detail.plans.length > 1 && <section className={styles.revisions}><h3>Plan revisions</h3><div>{detail.plans.map(revision => <span key={revision.id}>Revision {revision.revision} · {formatMoney(revision.totalCents)} · {titleCase(revision.status)}</span>)}</div></section>}
      <section className={styles.timeline}><div className={styles.timelineHead}><div><span className="eyebrow">Auditable activity</span><h2>Execution timeline</h2></div><Link href="/inspector" className="btn">Detailed traces <ArrowRight /></Link></div><ol>{detail.events.map(event => <li key={event.id}><span className={styles.eventDot} /><div><strong>{titleCase(event.stage)}{eventInfo(event)?.intentionallyInjected ? " · intentionally injected sandbox failure" : ""}</strong><p>{eventInfo(event)?.message || (event.durationMs != null ? `${event.durationMs} ms recorded` : "Persisted mission event")}</p></div><time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleTimeString()}</time></li>)}</ol></section>
    </div>}
    {history.length > 0 && <section className={styles.history}><h2>Recent missions</h2><div>{history.map(mission => <button type="button" key={mission.id} onClick={() => selectMission(mission.id)} aria-current={detail?.mission.id === mission.id ? "true" : undefined}><span>{titleCase(mission.id === detail?.mission.id ? detail.mission.status : mission.status)}</span><strong>{mission.query}</strong><ArrowRight size={16} /></button>)}</div></section>}
  </main>;
}
