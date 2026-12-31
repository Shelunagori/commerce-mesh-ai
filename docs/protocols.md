# Commerce protocol notes

## UCP

Northline advertises a local 2026-01-11 checkout subset at `/.well-known/ucp`. Its REST base endpoint is `/api/ucp`, with `POST /checkout-sessions` and `GET /checkout-sessions/{id}` relative to that base. Requests accept one variant and quantity. Responses use current database prices and shipping, include an incomplete quote, and require the demo access token for status reads. The implementation does not support UCP update, complete, cancel, payment handler negotiation, required policy links, or external conformance. Sandbox payment approval through `/api/checkout/{id}/approve` is a separate demo API, not UCP Complete Checkout. Local HTTP is a development exception to the specification's HTTPS requirement. The `metadata.demo_access_token` field is demo-specific.

## WebMCP

The Fieldwork storefront checks `document.modelContext` and registers product search, live merchant-scoped inventory, cart, and checkout creation tools when available. Registration passes an `AbortSignal`; React effect cleanup aborts it on route change or remount. Chrome no longer supports `unregisterTool()`. The status badge reads `getTools()` so a duplicate registration error cannot incorrectly imply that discovered tools are absent. Chrome 159 does not have `waitForToolsUntil()`; the optional call applies to Chrome 160 and later. Inventory and checkout requests forward the execution cancellation signal.

The native `fieldwork_create_checkout` tool creates a pending sandbox quote through `/api/checkout`; it does not approve payment. Its browser invocation is distinct from the gateway's WebMCP HTTP compatibility route, whose persisted `executionMode` is `http_compatibility`. A persisted checkout row and `checkout_initialized` event prove quote creation, but do not independently attest which browser API invoked the HTTP request. The direct Chrome `getTools()` and `executeTool()` results are needed for native execution evidence. A controlled registration shim tests lifecycle behavior only.

To repeat the native check in Chrome 159, enable `chrome://flags/#enable-webmcp-testing`, relaunch, open `https://commerce-mesh-ai.vercel.app/store/fieldwork`, and run this in DevTools Console. It creates one pending sandbox quote and does not approve it:

```js
const context = document.modelContext;
const tools = await context.getTools();
const run = async (name, input) => JSON.parse(await context.executeTool(
  tools.find((tool) => tool.name === name), input
));
console.log(tools.map((tool) => tool.name));
console.log((await run("fieldwork_search_products", { query: "backpack" })).map((product) => product.name));
console.log(await run("fieldwork_check_inventory", { variantId: "p1-b-os" }));
console.log(await run("fieldwork_add_to_cart", { variantId: "p1-b-os" }));
const quote = await run("fieldwork_create_checkout", { variantId: "p1-b-os" });
console.log({ id: quote.id, status: quote.status, protocol: quote.protocol,
  executionMode: quote.executionMode, totalCents: quote.totalCents });
```

Keep the checkout access token private. Navigate to Workspace with the storefront link and check that `await document.modelContext.getTools()` returns an empty array. Navigate back, then reload; each time the four names should reappear and the badge should read “Native WebMCP tools registered.” With the flag disabled in a fresh Chrome profile, the badge should show the HTTP compatibility fallback.

## Browser checkout

The Stillform adapter uses Playwright to open only the configured application origin, discover the selected product, choose its variant, and add it to the visible cart before creating a checkout session. After a user explicitly approves that session, the adapter opens the storefront again, finds the product, selects its variant, adds it to the cart, navigates to the checkout quote, verifies the persisted total, clicks the visible sandbox purchase action, and observes order confirmation. A private per-session browser proof prevents a direct HTTP request from claiming browser execution. Browser failures before session creation fail closed. The order is persisted by the sandbox payment endpoint called from the browser page. No arbitrary merchant URL is accepted.

Local development uses Playwright Chromium. The hosted deployment uses Cloudflare Browser Run through `CLOUDFLARE_BROWSER_CDP_URL` and a Bearer token. The adapter allows only the official Cloudflare CDP WebSocket origin and blocks browser requests outside the application origin. Hosted quote and explicitly approved purchase were verified. Separate serverless requests cannot safely hold the quote browser open until human approval; remote quotes therefore have a 20 second approval cooldown matching the current Workers Free new-instance limit. The server returns `429` with `Retry-After` before attempting a purchase during that cooldown. A later approval remains explicit, and a provider quota failure never triggers an automatic duplicate purchase attempt.

## MCP

`/api/mcp` is a stateless Streamable HTTP endpoint from the official TypeScript SDK. It exposes discovery, search, product details, comparison, checkout creation, checkout status, and scoped order details. It does not expose payment execution. Checkout creation returns a pending session and an access token for that session; explicit sandbox purchase approval still occurs through the scoped application flow.

Run `pnpm build && pnpm mcp:verify` against a configured local PostgreSQL database to reproduce the independent SDK client check. The script starts a local production server, initializes a Streamable HTTP client, discovers all seven tools, calls merchant discovery, search, comparison, checkout creation and status, and checks invalid input. It deliberately does not approve a purchase. The sanitized result is [mcp-client-verification.json](mcp-client-verification.json). For another MCP-compatible client, configure the Streamable HTTP URL as `http://localhost:3000/api/mcp`; no external client application was verified.

## Sources

- [UCP 2026-01-11 checkout and REST binding](https://ucp.dev/2026-01-11/specification/checkout-rest/)
- [Chrome WebMCP API updates](https://developer.chrome.com/docs/ai/webmcp/updates)
- [Chrome WebMCP imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api)
- [Cloudflare Browser Run CDP connection](https://developers.cloudflare.com/browser-run/cdp/)
- [Cloudflare Browser Run limits](https://developers.cloudflare.com/browser-run/limits/)
- [MCP Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
