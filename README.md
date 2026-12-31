# CommerceMesh AI

CommerceMesh AI is a proof of concept for one commerce gateway between buyer agents and independent merchants. It explores catalog-backed discovery, explainable offer ranking, capability-aware checkout, and explicitly approved sandbox orders across three fictional merchants.

**Live sandbox demo:** https://commerce-mesh-ai.vercel.app/

## Capabilities

- Natural-language shopping requests through Cloudflare Workers AI, Gemini fallback, or a labeled deterministic fixture.
- Live PostgreSQL price and stock checks, Mastra catalog tools, three storefronts, and persistent checkout and execution traces.
- Scoped UCP quote endpoints, feature-detected WebMCP tools, a browser-driven sandbox checkout, and HTTP MCP tools.
- A measured evaluation workspace and local benchmark runner.

## Architecture

```text
Next.js workspace → buyer intent → merchant catalog tools → ranked offers
                                              ↓
PostgreSQL ← orders and traces ← checkout router → protocol adapters
```

The modular monolith uses Next.js, React, TypeScript, Tailwind CSS, Mastra, Drizzle, PostgreSQL, Zod, Playwright, MCP, Vitest, and pnpm. Cloudflare Workers AI is the primary inference provider; Gemini is the fallback.

## Screenshots

[Architecture, desktop](screenshots/architecture-light-1440.png) · [Architecture, mobile](screenshots/architecture-light-390.png) · [Shopping offers](screenshots/desktop-offers.png) · [Mobile checkout](screenshots/mobile-checkout-sheet.png) · [Order confirmation](screenshots/audit-order-confirmation.png)

## Local setup

Requires Node 22, pnpm 12, Docker, and Playwright Chromium.

```sh
cp .env.example .env.local
docker compose up -d
pnpm install
pnpm db:push
pnpm db:seed
pnpm exec playwright install chromium
pnpm dev
```

Open `http://localhost:3000/workspace` for shopping or `/architecture` for the interactive system deep dive. The sample shopping requests work without AI credentials in clearly labeled fixture mode. To run the full test suite:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm mcp:verify
```

## Configuration and deployment

`DATABASE_URL` and `NEXT_PUBLIC_APP_URL` are required. Optional AI, browser, and operator variables are documented in [.env.example](.env.example). Set `AI_MODE=fixture` only when intentionally testing deterministic extraction. For Vercel, use a Neon pooled PostgreSQL URL, set the public origin at build time, apply the schema and seed data before opening the site, and configure remote Browser Run for browser checkout. See the [deployment checklist](docs/deployment.md). No live payments are supported.

Confirmed sandbox orders replenish the fictional demo variant in the same database transaction, so public demo shopping does not drain shared catalog stock. Set `DEMO_RESTOCK_ON_CONFIRM=false` only when testing consumable inventory behavior. Benchmarks use a separate local database.

The UCP surface is a checkout subset. All four Fieldwork tools were invoked through native Chrome 159 WebMCP on the hosted storefront; checkout created a pending quote and required separate explicit purchase approval. The gateway's WebMCP HTTP compatibility route remains distinct. Remote Browser Run approval has a provider-aware 20 second cooldown after a quote. Hosted Gemini fallback remains unverified; earlier local fallback checks are recorded separately. See [native browser evidence](docs/native-webmcp-verification.json), [hosted reliability evidence](docs/hosted-reliability-verification.json), [architecture notes](docs/architecture.md), [protocol details](docs/protocols.md), [security review](docs/security.md), [measured evaluation](docs/evaluation.md), and [project status](PROGRESS.md).

## Purchase Missions

`/missions` plans catalog-backed multi-item requests with a deterministic global budget optimizer. Its compact plan shows the budget, selected offers, shipping, delivery and one exact-plan approval. After approval, the open page advances the persisted checkout steps automatically and shows confirmed orders, spend and remaining work. Reloading the page resumes an approved mission; closing it pauses client-driven steps. The visitor-scoped API persists items, plan revisions, an approval digest, execution attempts and a recorded timeline. Replanning preserves confirmed orders and excludes offers that already failed for the item. Unknown checkout outcomes remain blocked for reconciliation. The additive schema is in `db/migrations/0005_blushing_talos.sql`.

Before approval, **Edit mission** reuses the same mission ID to change item preferences, delivery constraints or the shared budget. An over-budget plan offers an edit action and a calculated minimum-budget action. Each saved optimization keeps prior plan revisions and audit events, supersedes the old proposal, and requires fresh approval. The item count and any confirmed item's requirements stay fixed; active or uncertain checkouts block edits. The remaining budget subtracts confirmed order costs.

The mission extractor uses the existing validated single-item AI provider path for each supported product clause, then applies explicit global budget and delivery text. Complex phrasing outside those clause patterns needs further parser coverage. The server commits one mission item per step; the page sequences those steps after approval. Remote browser cooldown uses persisted checkout state and a bounded retry timer. MCP mission tools and automatic reconciliation are not implemented. Operator-authorized `injectFailure` on a mission step creates a clearly marked, mission-only sandbox failure without changing shared inventory.

Hosted Purchase Missions deployment and measured sandbox outcomes are recorded in [the mission evaluation](docs/purchase-missions-evaluation.md). The remote browser capacity failure remains pending reconciliation; no retry was attempted.
