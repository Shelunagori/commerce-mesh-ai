"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";

type Node = { id: string; title: string; caption: string; role: string; input: string; output: string; evidence: string };
const nodes: Node[] = [
  { id: "client", title: "Buyer entry points", caption: "Workspace · external MCP client", role: "The shopping workspace accepts a request. An independent client can use seven tools at the Streamable HTTP MCP endpoint.", input: "Natural language request or MCP tool input", output: "A shopping request or scoped checkout operation", evidence: "Independent MCP SDK client discovered seven tools; its verification created a pending quote without payment." },
  { id: "intent", title: "Intent interpretation", caption: "Cloudflare Workers AI → Gemini fallback", role: "A model extracts structured shopping requirements. Fixture mode is an explicit test setting, never an automatic production fallback.", input: "Buyer text and bounded catalog context", output: "Validated requirements and preferences", evidence: "Cloudflare inference was verified on all three hosted guided requests; the forced fallback path was verified locally." },
  { id: "search", title: "Merchant discovery", caption: "Concurrent, merchant-scoped Mastra tools", role: "Catalog tools query each fictional merchant in parallel, scoped by merchant ID. Partial merchant results can still be returned.", input: "Validated intent and merchant catalog", output: "Catalog-backed candidate offers", evidence: "Live shopping returned five offers with provider fixture mode off." },
  { id: "offers", title: "Offer validation & ranking", caption: "Prices · stock · constraints · alternatives", role: "The backend normalizes offers, checks current catalog data, identifies exact matches and alternatives, then ranks deterministically.", input: "Merchant results and buyer constraints", output: "Comparable ranked offers", evidence: "Prices and inventory come from PostgreSQL rather than model output." },
  { id: "route", title: "Checkout gateway", caption: "Enabled capability → compatible adapter", role: "The router checks merchant capabilities and enabled registrations, preferring UCP, WebMCP HTTP compatibility, direct API, then browser where available.", input: "Chosen offer, merchant, enabled capability set", output: "Selected adapter and route decision", evidence: "Only pre-session initialization failure can try another enabled route; purchase execution does not switch adapters." },
  { id: "merchants", title: "Merchant integrations", caption: "Northline · Fieldwork · Stillform", role: "Three isolated fictional merchants expose different checkout surfaces: scoped UCP, WebMCP HTTP compatibility, direct API, or controlled storefront browser flow.", input: "Selected merchant and product variant", output: "Live quote data or browser cart interaction", evidence: "Hosted UCP, WebMCP HTTP, and remote browser sandbox orders were confirmed. Chrome 159 native Fieldwork tools were invoked; native checkout created only a pending quote." },
  { id: "approval", title: "Quote & authorization", caption: "15-minute quote · exact total approval", role: "A pending checkout stores the quote. Approval requires its token, exact total and idempotency key, then rechecks price and stock under a database lock.", input: "Scoped checkout token and explicit buyer approval", output: "Authorized sandbox payment attempt or a clear error", evidence: "Expired quotes, price changes, stock loss and mismatched approval stop the purchase." },
  { id: "order", title: "Execution & reconciliation", caption: "Sandbox payment · confirmed order", role: "One idempotent sandbox payment and order are recorded. An ambiguous outcome enters reconciliation on the same session.", input: "Authorized session", output: "Confirmed order, failed payment, or reconciliation required", evidence: "Payment and order uniqueness constraints protect duplicate requests." },
  { id: "data", title: "Persistence & observability", caption: "PostgreSQL · Drizzle · ordered trace", role: "Shopping requests, offers, checkout sessions, authorizations, payments, orders, execution events and evaluation results are persisted.", input: "Each search and checkout stage", output: "Visitor-scoped records and execution traces", evidence: "The inspector correlates request and checkout events with sequence values." },
];

const steps = [
  ["Buyer request", "A buyer describes the product, size, budget and delivery window.", '{"request":"Find comfortable black running shoes in size 9, under $120, delivered within three days."}'],
  ["Structured intent", "Cloudflare Workers AI interprets the request; Gemini is a configured fallback. Output is validated before search.", '{"color":"black","size":"9","maxBudgetCents":12000,"deliveryDays":3}'],
  ["Concurrent catalogs", "Merchant-scoped Mastra tools search all available fictional catalogs in parallel.", '{"merchants":["northline","fieldwork","stillform"],"mode":"parallel"}'],
  ["Normalize & validate", "The backend reads authoritative prices and stock, then checks product and delivery constraints.", '{"source":"PostgreSQL catalog","checks":["price","stock","variant","delivery"]}'],
  ["Match or alternative", "Exact matches remain distinct from offers that need the buyer to accept revised constraints.", '{"groups":["exact matches","alternatives"]}'],
  ["Rank offers", "Deterministic scoring orders valid offers for comparison; the model does not set prices or decide payment.", '{"ranking":"deterministic","priceSource":"catalog"}'],
  ["Select checkout route", "The gateway selects an enabled merchant capability and records why that adapter was chosen.", '{"priority":["ucp","webmcp_http","direct","browser"]}'],
  ["Create a quote", "The adapter initializes a checkout and stores a pending approval session with a 15-minute expiry.", '{"sessionStatus":"pending_approval","quoteExpiryMinutes":15}'],
  ["Explicit approval", "The buyer approves the exact total. The server locks the session and checks price, stock and authorization again.", '{"approval":["scoped token","exact total","idempotency key"]}'],
  ["Sandbox execution", "A simulated payment and one order are recorded; an uncertain result pauses for reconciliation.", '{"possibleStates":["confirmed","payment_failed","reconciliation_required"]}'],
  ["Persist the trace", "The inspector can show ordered search and checkout events for the same visitor.", '{"records":["shopping request","checkout session","execution events","order"]}'],
] as const;

type Route = { name: string; status: string; when: string; how: string; benefit: string; limit: string };
const routes: Route[] = [
  { name: "UCP subset", status: "Supported · locally and hosted verified", when: "Northline advertises enabled UCP capability.", how: "Local quote and checkout session subset; approval uses the separate demo API.", benefit: "Structured session and quote data.", limit: "No full UCP conformance, update, complete, cancel or external merchant test." },
  { name: "WebMCP HTTP", status: "Supported · locally and hosted verified", when: "Fieldwork has an enabled WebMCP capability in the gateway.", how: "Server-side HTTP compatibility tools initialize against current catalog data.", benefit: "Structured merchant data without browser startup.", limit: "This execution mode is not native WebMCP." },
  { name: "Native WebMCP", status: "Chrome 159 native verified", when: "A browser exposes document.modelContext on Fieldwork's storefront.", how: "The storefront registers search, inventory, cart and checkout tools with signal-based cleanup.", benefit: "Browser-hosted merchant tools where supported.", limit: "Native checkout creates a pending quote via HTTP; persisted http_compatibility alone does not prove native invocation. No native purchase approval was run." },
  { name: "Direct API", status: "Supported · locally verified", when: "An enabled direct merchant API capability is available.", how: "The adapter reads current product and inventory records for a quote.", benefit: "Small, predictable structured path.", limit: "It is a fictional local merchant integration." },
  { name: "Local browser", status: "Supported · locally verified", when: "Stillform requires browser checkout and local Chromium is available.", how: "Playwright uses the controlled storefront, cart, quote and confirmation UI.", benefit: "Covers a merchant without a structured checkout path.", limit: "Single item; slower and limited to the approved app origin." },
  { name: "Remote browser", status: "Hosted checkout verified", when: "The app has a public origin and Cloudflare Browser Run CDP is configured.", how: "The same browser adapter connects to an approved Cloudflare CDP endpoint.", benefit: "Browser execution without local Chromium on the server.", limit: "Separate serverless requests use separate browser sessions. Remote approval enforces a 20 second cooldown after quote creation; account-wide capacity can still vary." },
];

const lifecycle = [
  ["pending_approval", "Persisted after quote creation. Exact buyer approval is required within 15 minutes."],
  ["confirmed", "Persisted after a successful sandbox payment and one order insertion."],
  ["payment_failed", "Persisted after a simulated failure. Stock is restored; the checkout cannot be approved again."],
  ["reconciliation_required", "Persisted when payment outcome is unknown. An operator reconciles the existing payment, never routes a second purchase."],
] as const;

export default function ArchitectureClient() {
  const [node, setNode] = useState(nodes[0].id);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [route, setRoute] = useState(0);
  const [state, setState] = useState(0);
  useEffect(() => {
    if (!playing) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      queueMicrotask(() => setPlaying(false));
      return;
    }
    const timer = window.setInterval(() => setStep((current) => {
      if (current === steps.length - 1) { setPlaying(false); return current; }
      return current + 1;
    }), 2400);
    return () => window.clearInterval(timer);
  }, [playing]);
  const selected = nodes.find((item) => item.id === node)!;
  return <>
    <section className="arch-section" id="system"><div className="arch-section-head"><div><span className="eyebrow">01 / System map</span><h2>Connected layers, clear boundaries.</h2></div><p>Choose a component to inspect its inputs, outputs and verified behavior.</p></div>
      <div className="arch-system panel"><div className="arch-system-map" aria-label="Interactive architecture diagram">
        <div className="arch-lane"><span className="arch-lane-label">Client</span><NodeButton item={nodes[0]} selected={node} onSelect={setNode} /></div><Connector />
        <div className="arch-lane"><span className="arch-lane-label">Intelligence</span><NodeButton item={nodes[1]} selected={node} onSelect={setNode} /></div><Connector />
        <div className="arch-lane"><span className="arch-lane-label">Commerce orchestration</span><div className="arch-lane-grid"><NodeButton item={nodes[2]} selected={node} onSelect={setNode} /><NodeButton item={nodes[3]} selected={node} onSelect={setNode} /><NodeButton item={nodes[4]} selected={node} onSelect={setNode} /></div></div><Connector />
        <div className="arch-lane arch-branch"><span className="arch-lane-label">Merchant integration ↔ transaction</span><div className="arch-lane-grid"><NodeButton item={nodes[5]} selected={node} onSelect={setNode} /><NodeButton item={nodes[6]} selected={node} onSelect={setNode} /><NodeButton item={nodes[7]} selected={node} onSelect={setNode} /></div></div><Connector />
        <div className="arch-lane arch-storage"><span className="arch-lane-label">Persistence & observability · records every stage</span><NodeButton item={nodes[8]} selected={node} onSelect={setNode} /></div>
      </div><div className="arch-node-detail" aria-live="polite"><div><span className="eyebrow">Selected component</span><h3>{selected.title}</h3><p>{selected.role}</p></div><dl><div><dt>Input</dt><dd>{selected.input}</dd></div><div><dt>Output</dt><dd>{selected.output}</dd></div><div><dt>Verified behavior</dt><dd>{selected.evidence}</dd></div></dl></div></div>
    </section>
    <section className="arch-section" id="walkthrough"><div className="arch-section-head"><div><span className="eyebrow">02 / Architectural illustration</span><h2>Follow a single buyer request.</h2></div><p>Illustrative sequence only. Playing it makes no network calls or orders.</p></div>
      <div className="arch-walkthrough panel"><div className="arch-prompt">“Find comfortable black running shoes in size 9, under $120, delivered within three days.”</div><div className="arch-progress" role="group" aria-label="Walkthrough steps">{steps.map(([title], index) => <button key={title} type="button" className={index === step ? "active" : index < step ? "complete" : ""} aria-label={`Step ${index + 1}: ${title}`} aria-current={index === step ? "step" : undefined} onClick={() => { setStep(index); setPlaying(false); }} />)}</div><div className="arch-step" aria-live="polite"><span className="arch-step-number">{String(step + 1).padStart(2, "0")} / {steps.length}</span><div><h3>{steps[step][0]}</h3><p>{steps[step][1]}</p><details><summary>Representative data</summary><pre>{steps[step][2]}</pre></details></div></div><div className="arch-controls"><button className="btn" type="button" onClick={() => { setStep(Math.max(0, step - 1)); setPlaying(false); }} disabled={step === 0}><ChevronLeft /> Previous</button><button className="btn primary" type="button" onClick={() => { if (playing) { setPlaying(false); return; } if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setStep((current) => (current + 1) % steps.length); return; } if (step === steps.length - 1) setStep(0); setPlaying(true); }}>{playing ? <Pause /> : <Play />}{playing ? "Pause" : "Play"}</button><button className="btn" type="button" onClick={() => { setStep(Math.min(steps.length - 1, step + 1)); setPlaying(false); }} disabled={step === steps.length - 1}>Next <ChevronRight /></button><button className="btn" type="button" onClick={() => { setStep(0); setPlaying(false); }}><RotateCcw /> Replay</button></div></div>
    </section>
    <section className="arch-section" id="routing"><div className="arch-section-head"><div><span className="eyebrow">03 / Checkout routing</span><h2>Capability decides the path.</h2></div><p>Enabled registry + merchant capability → adapter initialization → quote.</p></div><div className="arch-routing panel"><div className="arch-route-tabs" role="group" aria-label="Checkout routes">{routes.map((item, index) => <button key={item.name} type="button" className={route === index ? "active" : ""} onClick={() => setRoute(index)} aria-pressed={route === index}>{item.name}</button>)}</div><div className="arch-route-detail" aria-live="polite"><div className="arch-route-top"><h3>{routes[route].name}</h3><span className="tag teal">{routes[route].status}</span></div><div className="arch-facts"><div><b>Applicable</b><p>{routes[route].when}</p></div><div><b>Execution</b><p>{routes[route].how}</p></div><div><b>Advantage</b><p>{routes[route].benefit}</p></div><div><b>Limit</b><p>{routes[route].limit}</p></div></div><p className="arch-callout">Priority among enabled capabilities: UCP → WebMCP HTTP → direct API → browser. A failed initialization may fall back before a checkout session exists. After purchase commitment, the gateway stops instead of trying another adapter.</p></div></div></section>
    <section className="arch-section" id="lifecycle"><div className="arch-section-head"><div><span className="eyebrow">04 / Transaction lifecycle</span><h2>A quote is not a purchase.</h2></div><p>Persisted states and error conditions from the checkout service.</p></div><div className="arch-life panel"><div className="arch-life-path">{lifecycle.map(([label], index) => <button key={label} type="button" className={state === index ? "active" : ""} onClick={() => setState(index)} aria-pressed={state === index}>{label}</button>)}</div><div className="arch-life-detail"><h3>{lifecycle[state][0]}</h3><p>{lifecycle[state][1]}</p><p>Quote expiry, rejected totals, changed prices, insufficient stock and reused keys across sessions are approval errors, not extra persisted checkout states. Concurrent approval locks the checkout row; payment and order uniqueness prevents duplicate purchases.</p></div></div></section>
  </>;
}
function NodeButton({ item, selected, onSelect }: { item: Node; selected: string; onSelect: (value: string) => void }) { return <button type="button" className={`arch-node-button ${selected === item.id ? "active" : ""}`} onClick={() => onSelect(item.id)} aria-pressed={selected === item.id}><strong>{item.title}</strong><small>{item.caption}</small><ArrowRight aria-hidden="true" size={15} /></button>; }
function Connector() { return <div className="arch-flow-line" aria-hidden="true"><ArrowDown size={15} /></div>; }
