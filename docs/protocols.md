# Commerce protocol notes

## UCP

Northline advertises a local 2026-01-11 checkout subset at `/.well-known/ucp`. Its REST base endpoint is `/api/ucp`, with `POST /checkout-sessions` and `GET /checkout-sessions/{id}` relative to that base. Requests accept one variant and quantity. Responses use current database prices and shipping, include an incomplete quote, and require the demo access token for status reads. The implementation does not support UCP update, complete, cancel, payment handler negotiation, required policy links, or external conformance. Sandbox payment approval through `/api/checkout/{id}/approve` is a separate demo API, not UCP Complete Checkout. Local HTTP is a development exception to the specification's HTTPS requirement. The `metadata.demo_access_token` field is demo-specific.

## WebMCP

The Fieldwork storefront checks `document.modelContext` and asynchronously registers product search, live merchant-scoped inventory, cart, and checkout creation tools when available. The inventory tool calls `/api/store/fieldwork/inventory` and forwards cancellation. The storefront displays whether native tool registration succeeded. HTTP compatibility remains separate from native browser execution; the server-side gateway route records `http_compatibility`. Local Chromium feature detection and a controlled registration shim are tested. The shim is not proof of native browser execution.

## Browser checkout

The Stillform adapter uses Playwright to open only the configured application origin, discover the selected product, choose its variant, and add it to the visible cart before creating a checkout session. After a user explicitly approves that session, the adapter opens the storefront again, finds the product, selects its variant, adds it to the cart, navigates to the checkout quote, verifies the persisted total, clicks the visible sandbox purchase action, and observes order confirmation. A private per-session browser proof prevents a direct HTTP request from claiming browser execution. Browser failures before session creation fail closed. The order is persisted by the sandbox payment endpoint called from the browser page. No arbitrary merchant URL is accepted.

Local development uses Playwright Chromium. A public deployment may use Cloudflare Browser Run through `CLOUDFLARE_BROWSER_CDP_URL` and a Bearer token. The adapter allows only the official Cloudflare CDP WebSocket origin and blocks browser requests outside the application origin. Remote authentication and a blank page connection were verified; remote navigation to this localhost app cannot be tested until deployment.

## MCP

`/api/mcp` is a stateless Streamable HTTP endpoint from the official TypeScript SDK. It exposes discovery, search, product details, comparison, checkout creation, checkout status, and scoped order details. It does not expose payment execution. Checkout creation returns a pending session and an access token for that session; explicit sandbox purchase approval still occurs through the scoped application flow.

Run `pnpm build && pnpm mcp:verify` against a configured local PostgreSQL database to reproduce the independent SDK client check. The script starts a local production server, initializes a Streamable HTTP client, discovers all seven tools, calls merchant discovery, search, comparison, checkout creation and status, and checks invalid input. It deliberately does not approve a purchase. The sanitized result is [mcp-client-verification.json](mcp-client-verification.json). For another MCP-compatible client, configure the Streamable HTTP URL as `http://localhost:3000/api/mcp`; no external client application was verified.

## Sources

- [UCP 2026-01-11 checkout and REST binding](https://ucp.dev/2026-01-11/specification/checkout-rest/)
- [Chrome WebMCP API updates](https://developer.chrome.com/docs/ai/webmcp/updates)
- [Cloudflare Browser Run CDP connection](https://developers.cloudflare.com/browser-run/cdp/)
- [MCP Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
