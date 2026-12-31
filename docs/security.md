# POC security review

## Purchase boundary

Every checkout is sandbox-only. The public API creates a quote but does not charge or create an order. Approval requires the session's high-entropy access token, the exact approved total, and an idempotency key. The database locks the session, rechecks expiry, price, stock, quantity, variant, shipping, and budget, and allows one order per session. Payment timeout simulation creates an ambiguous state that must be reconciled on the existing transaction before a retry. The HTTP reconciliation endpoint requires `DEMO_ADMIN_TOKEN`.

Browser checkout additionally requires a private per-session proof from the controlled storefront interaction. Navigation is restricted to the configured application origin, and remote CDP accepts only Cloudflare's Browser Run endpoint. No arbitrary URL, CAPTCHA bypass, real card entry, or live payment path exists.

## Public demo controls

An opaque HttpOnly, SameSite cookie scopes shopping requests, checkout lists, and trace lists to one visitor. A checkout created from a shopping request must match a stored offer owned by that visitor. Per-client and global PostgreSQL rate limits bound search and browser checkout creation and approval across serverless instances. Evaluation POST and reconciliation are operator-only. `AI_MODE=fixture` is explicit; configured provider failure does not silently return fixture output. AI receives shopping text and bounded catalog context, not database or payment access. Merchant text is treated as data. Logs and inspector responses omit provider keys, checkout tokens, browser proof, and hidden model reasoning.

Confirmed fictional demo orders replenish stock in the same transaction so visitors do not permanently consume shared demo products. Benchmarks and tests create isolated local databases. `DEMO_RESTOCK_ON_CONFIRM=false` can be used for inventory behavior tests.

## Residual limits

Cookie-based visitor scope is not user authentication. A holder of a checkout access token can read and approve that specific sandbox checkout, so token sharing is a bearer capability. In-process browser and provider operations are bounded, but a public deployment still needs quota monitoring, function-duration verification, and abuse review. Local benchmark timing and authenticated remote CDP connectivity do not establish hosted checkout reliability. No external security assessment has been performed.
