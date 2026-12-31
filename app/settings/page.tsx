import { merchants } from "@/lib/domain";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import providerEvidence from "@/docs/provider-verification.json";
import remoteEvidence from "@/docs/remote-browser-verification.json";
import webmcpEvidence from "@/docs/webmcp-verification.json";
import mcpEvidence from "@/docs/mcp-client-verification.json";
import hostedEvidence from "@/docs/hosted-verification.json";
import nativeEvidence from "@/docs/native-webmcp-verification.json";
import reliabilityEvidence from "@/docs/hosted-reliability-verification.json";
export const dynamic = "force-dynamic";
export default async function Settings() {
  const capabilities = await db.select().from(s.merchantCapabilities);
  const cloudflare = Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
  const gemini = Boolean(process.env.GEMINI_API_KEY);
  const browser = Boolean(process.env.CLOUDFLARE_BROWSER_CDP_URL);
  const fixture = process.env.AI_MODE === "fixture" || (!cloudflare && !gemini);
  const verified = (name: string) => providerEvidence.results.find((result) => result.name === name);
  return <main className="content"><span className="eyebrow">Developer settings</span><h1 className="page-title">Integration readiness.</h1><p className="subtitle">Current configuration and dated verification records are shown separately. Credentials and access tokens are never displayed.</p>
    <div className="settings-status-note"><strong>What these labels mean</strong><span>Configured means an environment variable is present. Hosted verification records an earlier integration pass on {new Date(hostedEvidence.recordedAt).toLocaleString()}; it is not a continuous health check.</span></div>
    <div className="section-head"><h2>AI inference</h2><small>Authoritative commerce data stays in PostgreSQL</small></div><div className="panel status-list">
      <div><div><strong>Cloudflare Workers AI</strong><small>Primary intent extraction</small></div><div className="verification-tags"><span className={`tag ${cloudflare ? "success" : "amber"}`}>{cloudflare ? "Configured" : "Not configured"}</span><span className="tag teal">Hosted guided searches verified</span></div><p>All three guided searches used live inference. Desk lamp: {hostedEvidence.scenarios[2].search.serverMs} ms server duration. Earlier local provider check: {verified("Cloudflare only")?.durationMs} ms on {new Date(providerEvidence.recordedAt).toLocaleString()}</p></div>
      <div><div><strong>Gemini</strong><small>Fallback intent extraction</small></div><div className="verification-tags"><span className={`tag ${gemini ? "success" : "amber"}`}>{gemini ? "Configured" : "Not configured"}</span><span className="tag amber">Hosted fallback pending</span></div><p>Local provider execution and forced fallback succeeded. A bounded hosted fallback could not be isolated without changing public traffic; current hosted fallback remains unverified.</p></div>
      <div><div><strong>Deterministic fixture</strong><small>Does not perform LLM inference</small></div><span className={`tag ${fixture ? "amber" : "teal"}`}>{fixture ? "Active in this process" : "Explicit only"}</span><p>Active only with AI_MODE=fixture or when no inference provider is configured.</p></div>
    </div>
    <div className="section-head"><h2>Commerce execution</h2><small>Merchant capability registry</small></div><div className="panel status-list">{merchants.map((merchant) => <div key={merchant.id}><div><strong>{merchant.name}</strong><small>Available routes: {merchant.capabilities.filter((protocol) => capabilities.some((row) => row.merchantId === merchant.id && row.protocol === protocol && row.enabled)).map((protocol) => protocol === "webmcp" ? "WebMCP HTTP compatibility" : protocol === "ucp" ? "UCP subset" : protocol === "browser" ? "browser" : "direct API").join(", ") || "none"}</small></div><span className="tag teal">App adapter</span></div>)}</div>
    <div className="section-head"><h2>Browser and tools</h2></div><div className="panel status-list"><div><div><strong>Cloudflare Browser Run</strong><small>Remote Chromium CDP</small></div><div className="verification-tags"><span className={`tag ${browser ? "success" : "amber"}`}>{browser ? "Configured" : "Not configured"}</span><span className="tag teal">Hosted checkout verified</span></div><p>Stillform quote and approved sandbox order used remote browser execution. Immediate approval after a new quote now returns {reliabilityEvidence.remoteBrowserCooldown.immediateApprovalHttpStatus} with a {reliabilityEvidence.remoteBrowserCooldown.retryAfterSeconds} second Retry-After before purchase. Earlier local CDP connection: {remoteEvidence.result.durationMs} ms.</p></div><div><div><strong>Native WebMCP</strong><small>Fieldwork structured browser tools</small></div><span className="tag teal">Chrome 159 native verified</span><p>{nativeEvidence.afterFix.names.length} tools discovered and invoked through the real browser API. Search, inventory, cart and pending checkout succeeded; no payment was approved. The quote persisted as HTTP compatibility because the native tool calls the checkout API. Earlier local Chromium: {webmcpEvidence.reason}.</p></div><div><div><strong>MCP Streamable HTTP</strong><small>Endpoint: /api/mcp</small></div><span className="tag teal">SDK client verified on hosted app</span><p>{hostedEvidence.mcp.toolCount} tools discovered and {hostedEvidence.mcp.merchantCount} merchants found. An earlier local authorization check discovered {mcpEvidence.toolNames.length} tools. Purchase execution is not an MCP tool.</p></div></div>
  </main>;
}
