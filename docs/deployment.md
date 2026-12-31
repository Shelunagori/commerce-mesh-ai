# Vercel and Neon deployment checklist

Application deployment has not been authorized or performed. The Neon database preparation below was completed for the hosted POC.

## Neon database preparation completed (2026-12-31)

The direct Neon connection to `neondb` was verified before applying the existing Drizzle schema with `db:push` and running `scripts/seed.ts`. Verification found all 14 application tables, 3 fictional merchants, 5 merchant capabilities, 6 products, 12 variants, and 12 inventory rows containing 97 units. The merchant catalog, variants, and inventory matched the seed fixtures exactly. All nine operational tables, including orders, checkout sessions, shopping requests, agent logs, and evaluation runs, contained zero rows. No local test orders or benchmark data were copied.

1. Copy Neon's **pooled** connection URL to Vercel's server-only `DATABASE_URL` for application runtime. Use the **direct** connection URL from a trusted shell for any future `pnpm db:push` or `pnpm db:seed` runs. Review the schema diff before accepting changes to an existing database. Keep a separate database for experiments; never run `pnpm benchmark` against hosted data.
2. Configure `NEXT_PUBLIC_APP_URL` as the exact `https://` deployment origin before building. Configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and an approved `CLOUDFLARE_AI_MODEL` for primary inference; `GEMINI_API_KEY` and `GEMINI_MODEL` are optional fallback credentials. Leave `AI_MODE` unset for live inference. If no provider is configured, the UI labels deterministic fixture mode. Set `AI_REQUEST_TIMEOUT_MS` according to the chosen plan's duration budget.
3. Configure `CLOUDFLARE_BROWSER_CDP_URL` for Cloudflare Browser Run and give the existing Cloudflare token Browser Run access. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` is only for local runs; hosted functions use `playwright-core` and remote CDP. The browser adapter will navigate only to `NEXT_PUBLIC_APP_URL`.
4. Set a strong, private `DEMO_ADMIN_TOKEN` to enable operator spot checks and reconciliation. Keep `DEMO_RESTOCK_ON_CONFIRM=true` for shared fictional inventory. Configure provider and browser quotas in their own accounts; the app also has persisted per-client and global minute limits. Never add any actual card or customer data.
5. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration`, `pnpm build`, `pnpm test:e2e`, and `pnpm mcp:verify` locally. Confirm `.env.local` is ignored by Git. Deploy only after explicit approval; no push or deployment is part of this repository review.

## Checks after an authorized deployment

- Confirm the live app resolves its Neon connection and can read seeded merchants. Review Neon connection counts under concurrent requests and the selected Vercel plan's function duration limits.
- Submit a real Cloudflare-backed shopping request. Inspect provider identity, token usage when returned, fallback behavior, and the recorded trace. Confirm it is not labeled fixture mode.
- Verify UCP and WebMCP HTTP compatibility routes with sandbox quotes. Test native WebMCP only in a browser that actually exposes `document.modelContext`.
- Execute one explicitly approved browser sandbox order through the public origin and remote Browser Run. Confirm remote CDP authentication, origin allowlist, quote, visible payment submission, order record, and cleanup. The earlier local remote check reached a blank page only.
- Verify anonymous visitor isolation, operator-only evaluation, rate limiting, and the absence of secrets in responses and logs. Confirm no live payment provider is connected.

The official [Neon pooling guide](https://neon.com/docs/connect/connection-pooling), [Vercel function duration guide](https://vercel.com/docs/functions/configuring-functions/duration), [Vercel environment variable guide](https://vercel.com/docs/environment-variables), and [Cloudflare Browser Run CDP guide](https://developers.cloudflare.com/browser-run/cdp/) should be checked again at deployment time because plan limits and provider configuration can change.
