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
