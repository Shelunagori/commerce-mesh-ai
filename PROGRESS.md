# Project status

CommerceMesh AI is a proof of concept with three fictional storefronts, catalog-backed shopping, ranked offers, transaction and trace views, and explicitly approved sandbox checkout. It includes UCP quote endpoints, WebMCP feature detection and HTTP compatibility tools, Streamable HTTP MCP tools, and browser-driven checkout.

## Verification

- The current local suite passed TypeScript, ESLint, a production build, 23 unit tests, 27 PostgreSQL integration tests, and 28 Playwright end-to-end tests (one operator-token test skipped).
- On Vercel, all three guided searches returned live Cloudflare inference and all three explicitly approved sandbox orders were confirmed. The Stillform quote and purchase used remote Cloudflare Browser Run. An MCP SDK client connected and discovered seven tools and three merchants. See [hosted verification](docs/hosted-verification.json).
- Four checkout routes completed 30 isolated sandbox iterations each. Results and raw samples are in [evaluation](docs/evaluation.md).
- Cloudflare and Gemini inference, provider fallback, a remote Browser Run CDP connection, WebMCP registration through a controlled shim, and an independent MCP SDK client were checked. Sanitized records are linked from [evaluation](docs/evaluation.md).

## Scope and limits

- Catalogs and payments are fictional; no live payment provider is connected.
- The UCP implementation covers a documented checkout subset. HTTP WebMCP compatibility is separate from native browser execution.
- Benchmark timings use local infrastructure and fixture intent mode. The public Vercel deployment is at https://commerce-mesh-ai.vercel.app/; hosted integration timings are recorded separately in [hosted verification](docs/hosted-verification.json). All four native WebMCP tools were invoked in Chrome 159 on the hosted storefront; see [native evidence](docs/native-webmcp-verification.json). A hosted remote browser cooldown rejected immediate approval before purchase; see [reliability evidence](docs/hosted-reliability-verification.json). Forced provider fallback on the hosted configuration remains unverified.

See the [architecture](docs/architecture.md), [security review](docs/security.md), and [deployment checklist](docs/deployment.md) for details.

### Purchase Missions local work

Mission editing now preloads the current objective and accepts revised preferences, delivery limits and budget within the same mission ID. Over-budget plans offer a calculated minimum-budget revision. Previous plans and events remain visible; revised plans require fresh approval. Confirmed order spend is reserved and confirmed items are excluded from re-optimization. Active and uncertain checkouts reject edits. The isolated local run passed 27 integration, 29 Playwright, and 20 unit tests; typecheck, lint and production build passed. Vercel successfully deployed `471e45f`; a hosted mobile mission moved from a $100 over-budget plan to a $186 minimum-budget revision and then a $250 edited revision within one ID, with no checkout attempts. [Screenshots and findings](docs/purchase-missions-evaluation.md) include the mobile edit form and revised desktop plan.

The focused mission UX now presents a single exact-plan approval and automatically sequences approved sandbox steps while the page is open. It resumes after reload, displays persisted order progress, and pauses for failures or uncertain outcomes. A persisted approval digest rejects changed plans; a remote browser cooldown resumes the saved checkout session after its retry window. The isolated local regression passed 24 integration tests and 27 Playwright tests, including concurrent tabs, controlled partial failure, revised approval, cooldown, mobile budget handling and visitor isolation. The production build passed. Vercel successfully deployed `c13f564`; one hosted real-provider, two-merchant $186 sandbox plan reached 2/2 confirmed orders after a single approval click. Screenshots and details are in [mission evaluation](docs/purchase-missions-evaluation.md).

Added mission planning, durable plan and event records, exact revision approval, resumable single-item checkout steps, and an item-only replan path. The additive schema applied to isolated local `commerce_test`; its 22 integration tests passed. A local fixture-mode three-item mission planned in 30 ms, confirmed two sandbox orders ($186.00), then recorded a browser route failure before the third commitment. Hosted mission verification is recorded below.

A separate isolated local Playwright run with an operator-only sandbox failure token confirmed a backpack order, intentionally failed the selected shoe offer, discovered a different merchant's shoe, required approval of revision 2, and completed with two confirmed orders totaling $186.00 against a $250.00 budget. The previous order was preserved and no duplicate was created. This was fixture-mode intent and a deliberately injected failure; it does not measure real provider availability. The full Playwright suite passed 25/25, including visitor isolation.

### Purchase Missions hosted deployment

The direct Neon `neondb` connection was verified, then an additive-only migration was applied after a private PostgreSQL archive was restored successfully to an isolated local database. Existing commerce row counts and totals matched immediately before and after migration. Main was fast-forwarded and pushed; Vercel reported deployment success and `/missions` returned HTTP 200.

Hosted Cloudflare Workers AI extracted a three-item request and a separate two-item request. A two-merchant Northline/Fieldwork mission completed with two confirmed sandbox orders totaling $186 against a $250 budget. A $100 budget mission reported the lowest complete plan at $186 and did not permit approval. A three-item mission preserved two confirmed orders totaling $175 when the Stillform remote browser returned a capacity error; the remaining item is honestly marked `reconciliation_required`. The existing-order check found no confirmed third order. Hosted controlled failure injection and successful post-failure replanning were not verified because no hosted operator token was available. See [mission evaluation](docs/purchase-missions-evaluation.md).
