# Purchase Missions: isolated local evaluation

The run used the seeded fictional catalog, deterministic fixture intent, sandbox checkout adapters, an isolated `commerce_e2e` PostgreSQL database, and an operator-only mission failure injection. It does not measure hosted AI or real payments.

| Scenario | Observed result |
| --- | --- |
| Three-item plan | Catalog-backed shoes, backpack and lamp; selected plan $266 against $300 in the isolated Playwright run. |
| Infeasible budget | Lowest complete two-item plan $175 against $100; approval absent. |
| Controlled partial failure | Backpack confirmed, selected shoe offer intentionally failed without changing shared inventory. |
| Replan and continuation | A different merchant's shoe offer appeared in revision 2; fresh approval led to two confirmed orders totaling $186 against $250, leaving $64. |
| Duplicate protection | Unique `(plan_id, item_id)` attempts and existing checkout idempotency protect a revision's item. Concurrent race coverage at the mission layer remains limited. |
| Ambiguous payment | Existing checkout reconciliation remains the authority; mission attempts with uncertain outcomes block replanning and require operator reconciliation. A complete mission-level reconciliation UI is pending. |

For the final recovery E2E run, persisted event durations recorded 6 ms for concurrent merchant discovery, 38 ms for the first confirmed checkout step, 9 ms for the injected failure step, and 39 ms for the second confirmed checkout step. The time from first intent event to final order event was 865 ms, including test navigation and screenshot time. Event durations are per operation and must not be summed as mission wall time. Fixture intent and optimizer timings rounded to 0 ms in this run. The run recorded two confirmed orders and one deliberately failed attempt. These are single local observations, not throughput claims.

Screenshots in [`missions-screenshots`](./missions-screenshots) show the desktop plan, execution, partial failure, revised plan, final outcome, and mobile infeasible-budget state.

## Focused UX and automatic execution regression

### Mission editing and budget revision

The new [mobile edit screen](./missions-screenshots/mission-edit-mobile.png), [over-budget mobile plan](./missions-screenshots/mission-infeasible-mobile.png), [edited desktop plan](./missions-screenshots/mission-edited-plan-desktop.png), and [partial-order revised plan](./missions-screenshots/mission-revised-plan-desktop.png) were inspected from the isolated local run. The warning now names the shortfall and minimum cost budget, uses a red budget meter, and offers direct edit or budget revision actions. The edit form keeps the buyer objective and strategy prefilled.

The isolated run passed 29/29 Playwright, 27/27 integration and 20/20 unit tests, plus typecheck, lint and build. Editing a $100 two-item mission to $250 retained its ID, created revision 2, preserved revision 1 and its audit events, and required a new approval before two sandbox orders completed. The $186 minimum-budget action created an unapproved revision 2 without a checkout. After an injected second-item failure, editing the budget to $300 preserved the first $80 order, planned only the unfinished item, and completed after fresh approval. Active or uncertain checkouts rejected edits; a rejected edit left the prior proposal available. The concurrent-tab test passed after polling was changed to wait for persisted progress before another step.

Vercel reported **success** for main commit `471e45f`. On the hosted mobile page, a real-provider two-item mission planned at $186 against a $100 budget. The minimum-budget action kept the same mission ID, set the budget to $186 and created revision 2. **Edit mission** reopened with that amount prefilled; changing the objective budget to $250 created revision 3. The API returned revisions `[3, 2, 1]`, status `awaiting_approval`, two `replanned` events and **zero checkout attempts**. No hosted approval or sandbox purchase was made in this verification. This is one hosted observation, not a reliability measure.

The updated plan and execution screens were visually checked at desktop light and dark widths and on mobile. [The dark plan](./missions-screenshots/mission-plan-dark-desktop.png), [live execution](./missions-screenshots/mission-execution-desktop.png), [partial failure](./missions-screenshots/mission-partial-desktop.png), and [mobile budget result](./missions-screenshots/mission-infeasible-mobile.png) are captured from isolated local Playwright runs.

The final isolated local run passed 27/27 Playwright tests and 24/24 integration tests, plus 20/20 unit tests, lint, and a production build. One exact-plan approval automatically produced two confirmed orders across two merchants after a reload. A controlled second-item failure stopped execution, kept the first order, and required fresh approval of revision 2 before completion. The mobile infeasible plan had no approval action. A mock cooldown honored its retry timer; concurrent tabs produced no duplicate order; changed plan contents failed the approval-digest check. These tests used fixture intent and sandbox adapters.

Main commit `c13f564` deployed successfully on Vercel. On the deployed `/missions` page, a new real-provider, size-10 shoes and backpack request produced a $186 plan across Northline and Fieldwork. One **“Approve & execute mission — $186.00”** click automatically reached **2 of 2 orders confirmed** and the persisted mission API reported `completed`; no per-item action was used. The hosted page returned HTTP 200. This was one sandbox observation, not a provider reliability measure. The hosted outcomes below were measured on the preceding deployment.

## Hosted deployment verification

The direct Neon `neondb` target was checked without exposing credentials. Migration `0005` contained only six new mission tables, their foreign keys, and indexes. Before applying it, a private PostgreSQL 18 archive was created and successfully restored into a separate local database; restored counts matched the hosted baseline: 3 merchants, 6 products, 12 inventory rows, 12 checkout sessions and 6 orders. The migration ran as one transaction. Existing commerce counts and monetary totals matched immediately before and after it, and the six mission tables, constraints, and indexes were verified. Subsequent hosted sandbox tests intentionally added new checkout and order records.

The Vercel deployment for main commit `c9510ef` reported success; a fresh `/missions` request returned HTTP 200. Hosted mission API results:

| Scenario | Actual hosted outcome |
| --- | --- |
| Real multi-product inference | Cloudflare Workers AI returned validated inference for all three items, with 194, 183, and 202 tokens reported. A catalog-backed three-item plan totaled $266 against $300; planning response wall time was 779 ms. |
| Successful multi-merchant execution | Size-10 shoes from Northline and a backpack from Fieldwork; two explicitly approved sandbox checkouts confirmed, total $186 against $250, leaving $64. |
| Infeasible budget | With a $100 cap, the lowest complete plan was $186, exceeding budget by $86. No purchase was attempted. |
| Actual partial failure | In a separate three-item mission, two Fieldwork orders confirmed for $175. The Stillform remote browser returned a capacity error. The mission recorded `reconciliation_required` for the lamp and retained the two orders. A read-only order check found no confirmed third order; no retry or substitute purchase was attempted. |
| Hosted recovery | A completed revised-plan recovery was **not** verified. The only observed hosted failure had an uncertain browser outcome and no alternative lamp offer. The sandbox operator token needed for a controlled, recoverable failure was unavailable. |

For the completed two-merchant hosted mission, persisted durations were 395 ms for intent extraction, 203 ms for concurrent merchant discovery, 660 ms and 635 ms for the two checkout steps; optimizer duration rounded to 0 ms. The span between first intent event and final order event was 20,712 ms, including time between approval requests. In the partial mission, the browser step took 3,807 ms before the capacity error. These are individual observations, not production throughput or cost claims.
