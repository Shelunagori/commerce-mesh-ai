import { writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const origin = "https://commerce-mesh-ai.vercel.app";
const scenarios = [
  { name: "UCP", query: "Comfortable black running shoes in size 9, under $120, within 3 days", category: "running shoes", merchant: "northline", productId: "stride-01", variantId: "s1-b-9" },
  { name: "WebMCP HTTP", query: "Black backpack under $100, within 3 days", category: "backpack", merchant: "fieldwork", productId: "pack-01", variantId: "p1-b-os" },
  { name: "Remote browser", query: "Black desk lamp under $100, within 4 days", category: "desk lamp", merchant: "stillform", productId: "desk-01", variantId: "d1-b-os" },
] as const;
function safeError(value: unknown) {
  if (typeof value !== "string") return null;
  if (/\b429\b|capacity|quota|rate limit/i.test(value)) return "remote_browser_quota";
  if (/Shopping request not found/.test(value)) return "visitor_session_mismatch";
  if (/Configured AI providers failed/.test(value)) return "ai_providers_unavailable";
  return "request_failed";
}

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const started = performance.now();
  const response = await fetch(`${origin}${path}`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
  });
  const data = await response.json();
  return { status: response.status, data, wallMs: Math.round(performance.now() - started), cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

async function main() {
  const evidence: Record<string, unknown> = { recordedAt: new Date().toISOString(), origin, scenarios: [] };
  const rows: Record<string, unknown>[] = [];
  for (const scenario of scenarios) {
    const row: Record<string, unknown> = { name: scenario.name };
    try {
      const search = await post("/api/search", { query: scenario.query });
      row.search = {
        status: search.status, wallMs: search.wallMs, serverMs: search.data.durationMs ?? null,
        provider: search.data.provider ?? null, mode: search.data.execution?.mode ?? null,
        category: search.data.requirements?.category ?? null,
        size: search.data.requirements?.size ?? null,
        offerCount: search.data.offers?.length ?? 0,
        selectedMerchantFound: Boolean(search.data.offers?.some((offer: { merchantId: string }) => offer.merchantId === scenario.merchant)),
        failureCategories: search.data.execution?.fallbackReasons ?? (search.data.error ? [safeError(search.data.error)] : []),
      };
      if (search.status !== 200 || search.data.execution?.mode !== "inference" || search.data.requirements?.category !== scenario.category || !search.data.offers?.some((offer: { merchantId: string }) => offer.merchantId === scenario.merchant)) throw Error("Guided search failed");
      const quote = scenario.name === "UCP"
        ? await post("/api/ucp/checkout-sessions", { line_items: [{ item: { id: scenario.variantId }, quantity: 1 }] })
        : await post("/api/checkout", { productId: scenario.productId, variantId: scenario.variantId, quantity: 1, requestId: search.data.requestId }, { cookie: search.cookie });
      const token = scenario.name === "UCP" ? quote.data.metadata?.demo_access_token : quote.data.accessToken;
      const total = scenario.name === "UCP" ? quote.data.totals?.find((item: { type: string }) => item.type === "total")?.amount : quote.data.totalCents;
      row.checkout = { status: quote.status, wallMs: quote.wallMs, protocol: scenario.name === "UCP" ? "ucp" : quote.data.protocol ?? null, executionMode: quote.data.executionMode ?? (scenario.name === "UCP" ? "ucp_quote_subset" : null), quoteCreated: Boolean(quote.data.id && token && total), error: quote.status >= 400 ? safeError(quote.data.error) : null };
      if (quote.status >= 400 || !quote.data.id || !token || !total) throw Error("Checkout quote failed");
      if (scenario.name === "Remote browser" && quote.data.executionMode !== "remote_browser_verified") throw Error("Remote browser execution was not verified");
      if (scenario.name === "WebMCP HTTP" && quote.data.executionMode !== "http_compatibility") throw Error("WebMCP HTTP route was not used");
      if (scenario.name === "Remote browser") await pause(21000);
      const approval = await post(`/api/checkout/${quote.data.id}/approve`, { approvedTotalCents: total, idempotencyKey: crypto.randomUUID() }, { "x-checkout-token": token });
      row.approval = { status: approval.status, wallMs: approval.wallMs, orderCreated: Boolean(approval.data.order?.id || approval.data.orderId), outcome: approval.data.status ?? approval.data.order?.status ?? null, error: approval.status >= 400 ? safeError(approval.data.error) : null };
      if (approval.status >= 400) throw Error("Sandbox approval failed");
      row.success = true;
    } catch (error) {
      row.success = false;
      row.failure = error instanceof Error ? error.message : "unknown";
    }
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  evidence.scenarios = rows;
  const client = new Client({ name: "commercemesh-hosted-verifier", version: "1.0.0" }, { capabilities: {} });
  try {
    const started = performance.now();
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`)));
    const tools = await client.listTools();
    const merchants = await client.callTool({ name: "discover_merchants", arguments: {} });
    const text = (merchants.content as { type: string; text?: string }[]).find((item) => item.type === "text");
    const parsed = text?.text ? JSON.parse(text.text) : [];
    evidence.mcp = { connected: true, wallMs: Math.round(performance.now() - started), toolCount: tools.tools.length, merchantCount: parsed.length };
  } catch (error) {
    evidence.mcp = { connected: false, category: error instanceof Error ? error.name : "unknown" };
  } finally {
    await client.close().catch(() => {});
  }
  await writeFile("docs/hosted-verification.json", JSON.stringify(evidence, null, 2) + "\n");
  if (rows.some((row) => !row.success) || !(evidence.mcp as { connected?: boolean }).connected) process.exitCode = 1;
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Hosted verification failed"); process.exitCode = 1; });
