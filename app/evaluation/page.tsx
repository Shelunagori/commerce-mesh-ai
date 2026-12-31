"use client";
import { useEffect, useState } from "react";
import benchmark from "@/docs/benchmark-second-pass.json";
type Run = {
  id: string;
  scenario: string;
  protocol: string;
  success: boolean;
  durationMs: number;
  details: { mode: string; tokens: number; executionMode?: string };
  createdAt: string;
};
export default function Evaluation() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [shown, setShown] = useState(8);
  const [operatorAvailable, setOperatorAvailable] = useState(false);
  const [adminToken, setAdminToken] = useState("");
  async function load() {
    const r = await fetch("/api/evaluate");
    const d = await r.json();
    setRuns(d.runs || []);
    setOperatorAvailable(Boolean(d.operatorAvailable));
  }
  useEffect(() => {
    fetch("/api/evaluate")
      .then((r) => r.json())
      .then((d) => { setRuns(d.runs || []); setOperatorAvailable(Boolean(d.operatorAvailable)); })
      .catch(() => setError("Could not load recent evaluation runs"))
      .finally(() => setLoading(false));
  }, []);
  async function execute() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/evaluate", { method: "POST", headers: { "x-demo-admin-token": adminToken } });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Evaluation failed");
    } finally {
      setBusy(false);
    }
  }
  const success = runs.length
    ? Math.round((runs.filter((r) => r.success).length / runs.length) * 100)
    : 0;
  const measured = benchmark.routes as Record<
    string,
    {
      iterations: number;
      successes: number;
      failures: number;
      total: { averageMs: number; p50Ms: number; p95Ms: number };
      checkoutInitialization: { averageMs: number };
      checkoutExecution: { averageMs: number };
      paymentSimulation: { averageMs: number };
    }
  >;
  return (
    <main className="content">
      <span className="eyebrow">Evaluation workspace</span>
      <h1 className="page-title">Measure every checkout path.</h1>
      <p className="subtitle">
        Measured sandbox checkout runs against local PostgreSQL. The recorded
        30-run comparison uses local Chromium and excludes external inference
        and remote browsers.
      </p>
      <div className="evaluation-live-head"><div><span className="eyebrow">Operator spot checks</span><p>Runs checkout initialization now. These results are separate from the historical full purchase benchmark.</p>{!loading && !operatorAvailable && <p>Disabled until DEMO_ADMIN_TOKEN is configured on the server.</p>}</div>{operatorAvailable && <div className="operator-controls"><input type="password" aria-label="Demo operator token" autoComplete="off" placeholder="Operator token" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} /><button className="btn primary" onClick={execute} disabled={busy || !adminToken}>
        {busy ? "Running…" : "Run three spot checks"}
      </button></div>}</div>
      {error && <div className="alert">{error}</div>}
      <div className="grid-3" style={{ marginTop: 24 }}>
        <div className="panel stat">
          <span className="label">Recorded runs</span>
          <strong>{runs.length}</strong>
          <small>recent recorded spot checks</small>
        </div>
        <div className="panel stat">
          <span className="label">Success rate</span>
          <strong>{runs.length ? `${success}%` : "—"}</strong>
          <small>checkout initialization</small>
        </div>
        <div className="panel stat">
          <span className="label">Median duration</span>
          <strong>
            {runs.length
              ? `${[...runs].sort((a, b) => a.durationMs - b.durationMs)[Math.floor(runs.length / 2)].durationMs} ms`
              : "—"}
          </strong>
          <small>measured wall time</small>
        </div>
      </div>
      <div className="section-head">
        <h2>Historical full checkout benchmark</h2>
        <small>
          {new Date(benchmark.recordedAt).toLocaleString()} · isolated local
          database
        </small>
      </div>
      <div className="panel benchmark-visual" role="img" aria-label="Average full checkout latency comparison from recorded local benchmark">
        {Object.entries(measured).map(([route, sample]) => {
          const label = route === "webmcp" ? "WebMCP HTTP compatibility" : route === "ucp" ? "UCP subset" : route === "browser" ? "Local browser" : "Direct API";
          const maximum = Math.max(...Object.values(measured).map((item) => item.total.averageMs));
          return <div className="benchmark-row" key={route}><div><strong>{label}</strong><span>{sample.successes}/{sample.iterations} succeeded · {sample.failures} failed</span><span>p50 {sample.total.p50Ms} ms · p95 {sample.total.p95Ms} ms</span></div><div className="benchmark-track"><i style={{ width: `${sample.total.averageMs / maximum * 100}%` }} /></div><strong>{sample.total.averageMs.toFixed(1)} ms avg</strong></div>;
        })}
        <p>Bars use a shared linear scale. Browser timing includes actual local Chromium interactions.</p>
      </div>
      <p className="benchmark-finding">Measured finding: local structured routes averaged {Math.min(measured.ucp.total.averageMs, measured.webmcp.total.averageMs, measured.direct.total.averageMs).toFixed(1)}–{Math.max(measured.ucp.total.averageMs, measured.webmcp.total.averageMs, measured.direct.total.averageMs).toFixed(1)} ms, while the local browser route averaged {measured.browser.total.averageMs.toFixed(1)} ms. These isolated sandbox results do not predict hosted payment throughput or remote browser latency.</p>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Route</th>
              <th>Success</th>
              <th>Average</th>
              <th>p50</th>
              <th>p95</th>
              <th>Initialization avg</th>
              <th>Checkout avg</th>
              <th>Payment simulation avg</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(measured).map(([route, m]) => (
              <tr key={route}>
                <td>{route === "webmcp" ? "WebMCP HTTP compatibility" : route === "ucp" ? "UCP subset" : route === "browser" ? "Local browser" : "Direct API"}</td>
                <td>
                  {m.successes}/{m.iterations} · {m.failures} failed
                </td>
                <td>{m.total.averageMs} ms</td>
                <td>{m.total.p50Ms} ms</td>
                <td>{m.total.p95Ms} ms</td>
                <td>{m.checkoutInitialization.averageMs} ms</td>
                <td>{m.checkoutExecution.averageMs} ms</td>
                <td>{m.paymentSimulation.averageMs} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        Payment simulation timing is the sandbox transaction stage; full
        checkout timing includes database work and, for the browser route, the
        visible storefront flow. See the detailed evaluation record for phase
        definitions.
      </p>
      <div className="section-head">
        <h2>Recent spot checks</h2>
      </div>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Selected route</th>
              <th>Execution mode</th>
              <th>Tokens</th>
              <th>Duration</th>
              <th>Result</th>
              <th>Mode</th>
            </tr>
          </thead>
          <tbody>
            {runs.slice(0, shown).map((r) => (
              <tr key={r.id}>
                <td>{r.scenario}</td>
                <td>
                  <span className="tag teal">{r.protocol}</span>
                </td>
                <td>
                  {r.details.executionMode?.replaceAll("_", " ") ||
                    "legacy run"}
                </td>
                <td>{r.details.tokens}</td>
                <td>{r.durationMs} ms</td>
                <td>
                  <span className={`tag ${r.success ? "success" : "amber"}`}>
                    {r.success ? "Pass" : "Fail"}
                  </span>
                </td>
                <td>{r.details.mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <div className="empty">Loading evaluation runs…</div>}
        {!loading && !runs.length && (
          <div className="empty">
            <h3>No measurements yet</h3>
            <p>Run the controlled scenarios to collect actual timings.</p>
          </div>
        )}
      </div>
      {runs.length > shown && (
        <button className="btn more-button" onClick={() => setShown(shown + 8)}>
          Show 8 more runs
        </button>
      )}
    </main>
  );
}
