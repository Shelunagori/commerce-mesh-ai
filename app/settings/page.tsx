import { merchants } from "@/lib/domain";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import providerEvidence from "@/docs/provider-verification.json";
import remoteEvidence from "@/docs/remote-browser-verification.json";
import webmcpEvidence from "@/docs/webmcp-verification.json";
import mcpEvidence from "@/docs/mcp-client-verification.json";
export const dynamic = "force-dynamic";
export default async function Settings() {
  const capabilities = await db.select().from(s.merchantCapabilities);
  const cloudflare = Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
  const gemini = Boolean(process.env.GEMINI_API_KEY);
  const browser = Boolean(process.env.CLOUDFLARE_BROWSER_CDP_URL);
  const fixture = process.env.AI_MODE === "fixture" || (!cloudflare && !gemini);
  const verified = (name: string) => providerEvidence.results.find((result) => result.name === name);
  return <main className="content"><span className="eyebrow">Developer settings</span><h1 className="page-title">Integration readiness.</h1><p className="subtitle">Current configuration is shown separately from recorded local verification. Credentials and access tokens are never displayed.</p>
    <div className="settings-status-note"><strong>What these labels mean</strong><span>Configured means an environment variable is present. Recorded verification describes an earlier local test and does not prove the current deployment connection.</span></div>
    <div className="section-head"><h2>AI inference</h2><small>Authoritative commerce data stays in PostgreSQL</small></div><div className="panel status-list">
      <div><div><strong>Cloudflare Workers AI</strong><small>Primary intent extraction</small></div><div className="verification-tags"><span className={`tag ${cloudflare ? "success" : "amber"}`}>{cloudflare ? "Configured" : "Not configured"}</span><span className="tag teal">Execution verified locally</span></div><p>Recorded execution · {verified("Cloudflare only")?.durationMs} ms · {verified("Cloudflare only")?.tokens} tokens · {new Date(providerEvidence.recordedAt).toLocaleString()}</p></div>
      <div><div><strong>Gemini</strong><small>Fallback intent extraction</small></div><div className="verification-tags"><span className={`tag ${gemini ? "success" : "amber"}`}>{gemini ? "Configured" : "Not configured"}</span><span className="tag teal">Execution verified locally</span></div><p>Recorded independent execution · {verified("Gemini only")?.durationMs} ms · {verified("Gemini only")?.tokens} tokens. Forced fallback also returned Gemini in {verified("Cloudflare failure to Gemini fallback")?.durationMs} ms.</p></div>
      <div><div><strong>Deterministic fixture</strong><small>Does not perform LLM inference</small></div><span className={`tag ${fixture ? "amber" : "teal"}`}>{fixture ? "Active in this process" : "Explicit only"}</span><p>Active only with AI_MODE=fixture or when no inference provider is configured.</p></div>
    </div>
    <div className="section-head"><h2>Commerce execution</h2><small>Merchant capability registry</small></div><div className="panel status-list">{merchants.map((merchant) => <div key={merchant.id}><div><strong>{merchant.name}</strong><small>Available routes: {merchant.capabilities.filter((protocol) => capabilities.some((row) => row.merchantId === merchant.id && row.protocol === protocol && row.enabled)).map((protocol) => protocol === "webmcp" ? "WebMCP HTTP compatibility" : protocol === "ucp" ? "UCP subset" : protocol === "browser" ? "browser" : "direct API").join(", ") || "none"}</small></div><span className="tag teal">Local adapter</span></div>)}</div>
    <div className="section-head"><h2>Browser and tools</h2></div><div className="panel status-list"><div><div><strong>Cloudflare Browser Run</strong><small>Remote Chromium CDP</small></div><div className="verification-tags"><span className={`tag ${browser ? "success" : "amber"}`}>{browser ? "Configured" : "Not configured"}</span><span className="tag teal">Connection verified locally</span></div><p>Recorded authenticated connection in {remoteEvidence.result.durationMs} ms on {new Date(remoteEvidence.recordedAt).toLocaleString()}. Remote checkout against the app requires a deployed approved origin.</p></div><div><div><strong>Native WebMCP</strong><small>Fieldwork structured browser tools</small></div><span className="tag amber">Unsupported locally</span><p>{webmcpEvidence.reason}. HTTP compatibility remains available and is labeled separately.</p></div><div><div><strong>MCP Streamable HTTP</strong><small>Endpoint: /api/mcp</small></div><span className="tag teal">SDK client verified locally</span><p>{mcpEvidence.toolNames.length} tools discovered, {mcpEvidence.merchantCount} merchants found, and an authorization-required checkout created on {new Date(mcpEvidence.recordedAt).toLocaleString()}. Purchase execution is not an MCP tool.</p></div></div>
  </main>;
}
