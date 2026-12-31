# Project status

CommerceMesh AI is a proof of concept with three fictional storefronts, catalog-backed shopping, ranked offers, transaction and trace views, and explicitly approved sandbox checkout. It includes UCP quote endpoints, WebMCP feature detection and HTTP compatibility tools, Streamable HTTP MCP tools, and browser-driven checkout.

## Verification

- The current local suite passed TypeScript, ESLint, a production build, 16 unit tests, 22 PostgreSQL integration tests, and 21 Playwright end-to-end tests.
- On Vercel, all three guided searches returned live Cloudflare inference and all three explicitly approved sandbox orders were confirmed. The Stillform quote and purchase used remote Cloudflare Browser Run. An MCP SDK client connected and discovered seven tools and three merchants. See [hosted verification](docs/hosted-verification.json).
- Four checkout routes completed 30 isolated sandbox iterations each. Results and raw samples are in [evaluation](docs/evaluation.md).
- Cloudflare and Gemini inference, provider fallback, a remote Browser Run CDP connection, WebMCP registration through a controlled shim, and an independent MCP SDK client were checked. Sanitized records are linked from [evaluation](docs/evaluation.md).

## Scope and limits

- Catalogs and payments are fictional; no live payment provider is connected.
- The UCP implementation covers a documented checkout subset. HTTP WebMCP compatibility is separate from native browser execution.
- Benchmark timings use local infrastructure and fixture intent mode. The public Vercel deployment is at https://commerce-mesh-ai.vercel.app/; hosted integration timings are recorded separately in [hosted verification](docs/hosted-verification.json). All four native WebMCP tools were invoked in Chrome 159 on the hosted storefront; see [native evidence](docs/native-webmcp-verification.json). A hosted remote browser cooldown rejected immediate approval before purchase; see [reliability evidence](docs/hosted-reliability-verification.json). Forced provider fallback on the hosted configuration remains unverified.

See the [architecture](docs/architecture.md), [security review](docs/security.md), and [deployment checklist](docs/deployment.md) for details.

### Purchase Missions local work

Added mission planning, durable plan and event records, exact revision approval, resumable single-item checkout steps, and an item-only replan path. The additive schema applied to isolated local `commerce_test`; its 22 integration tests passed. A local fixture-mode three-item mission planned in 30 ms, confirmed two sandbox orders ($186.00), then recorded a browser route failure before the third commitment. Hosted mission verification and provider-backed multi-item extraction remain pending.

A separate isolated local Playwright run with an operator-only sandbox failure token confirmed a backpack order, intentionally failed the selected shoe offer, discovered a different merchant's shoe, required approval of revision 2, and completed with two confirmed orders totaling $186.00 against a $250.00 budget. The previous order was preserved and no duplicate was created. This was fixture-mode intent and a deliberately injected failure; it does not measure real provider availability. The full Playwright suite passed 25/25, including visitor isolation.
