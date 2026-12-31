import { writeFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import * as s from "../db/schema";
import { approveCheckout, createCheckout, getSession } from "../lib/checkout";

type Sample = {
  success: boolean;
  totalMs: number;
  initializationMs: number;
  checkoutExecutionMs: number | null;
  paymentSimulationMs: number | null;
  browserInitializationPhases?: Record<string, number>;
  browserCheckoutPhases?: Record<string, number>;
  failure?: string;
};
const scenarios = [
  { protocol: "ucp", productId: "stride-01", variantId: "s1-b-9" },
  { protocol: "webmcp", productId: "pack-01", variantId: "p1-b-os" },
  { protocol: "browser", productId: "desk-01", variantId: "d1-b-os" },
  { protocol: "direct", productId: "tempo-02", variantId: "t2-b-9" },
] as const;
function stats(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    averageMs: Number(
      (sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(3),
    ),
    p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}
async function main() {
  for (const scenario of scenarios)
    await db
      .update(s.inventory)
      .set({ quantity: 40 })
      .where(eq(s.inventory.variantId, scenario.variantId));
  const report: Record<string, unknown> = {
    recordedAt: new Date().toISOString(),
    environment:
      "isolated local PostgreSQL; production Next.js; local Chromium; deterministic fixture mode; sandbox payment",
    iterationsPerRoute: 30,
    routes: {},
  };
  const rawSamples: Record<string, Sample[]> = {};
  for (const scenario of scenarios) {
    if (scenario.protocol === "direct")
      await db
        .update(s.merchantCapabilities)
        .set({ enabled: false })
        .where(
          and(
            eq(s.merchantCapabilities.merchantId, "northline"),
            eq(s.merchantCapabilities.protocol, "ucp"),
          ),
        );
    const samples: Sample[] = [];
    for (let i = 0; i < 30; i++) {
      const started = performance.now();
      let initializationMs = 0;
      let checkoutExecutionMs: number | null = null;
      let paymentSimulationMs: number | null = null;
      let browserInitializationPhases: Record<string, number> | undefined;
      let browserCheckoutPhases: Record<string, number> | undefined;
      let success = false;
      let failure: string | undefined;
      try {
        const initStart = performance.now();
        const checkout = await createCheckout(
          scenario.productId,
          scenario.variantId,
          1,
        );
        await getSession(checkout.id, checkout.accessToken);
        initializationMs = Math.round(performance.now() - initStart);
        if (checkout.protocol !== scenario.protocol)
          throw Error("route_mismatch");
        browserInitializationPhases = checkout.timings;
        const approvalStart = performance.now();
        const outcome = await approveCheckout(
          checkout.id,
          checkout.accessToken,
          checkout.totalCents,
          crypto.randomUUID(),
        );
        checkoutExecutionMs = Math.round(performance.now() - approvalStart);
        if (outcome.status !== "confirmed") throw Error("not_confirmed");
        const logs = await db
          .select()
          .from(s.agentExecutionLogs)
          .where(eq(s.agentExecutionLogs.sessionId, checkout.id));
        const paymentLog = logs.find(
          (log) => log.stage === "payment_succeeded",
        );
        paymentSimulationMs =
          typeof (
            paymentLog?.details as { measuredDurationMs?: unknown } | null
          )?.measuredDurationMs === "number"
            ? (paymentLog?.details as { measuredDurationMs: number })
                .measuredDurationMs
            : (paymentLog?.durationMs ?? null);
        const browserLog = logs.find(
          (log) => log.stage === "browser_checkout_completed",
        );
        if (
          browserLog &&
          typeof browserLog.details === "object" &&
          browserLog.details
        )
          browserCheckoutPhases = (
            browserLog.details as { timings?: Record<string, number> }
          ).timings;
        success = true;
      } catch (error) {
        failure = error instanceof Error ? error.name : "unknown";
      }
      const sample: Sample = {
        success,
        totalMs: Math.round(performance.now() - started),
        initializationMs,
        checkoutExecutionMs,
        paymentSimulationMs,
        browserInitializationPhases,
        browserCheckoutPhases,
        failure,
      };
      samples.push(sample);
      await db
        .insert(s.evaluationRuns)
        .values({
          scenario: `Second-pass ${scenario.protocol} full sandbox checkout`,
          protocol: scenario.protocol,
          success,
          durationMs: sample.totalMs,
          details: {
            iteration: i + 1,
            ...sample,
            mode: "isolated_local_full_sandbox",
          },
        });
      if ((i + 1) % 10 === 0) console.log(`${scenario.protocol}: ${i + 1}/30`);
    }
    const failures: Record<string, number> = {};
    for (const sample of samples)
      if (sample.failure)
        failures[sample.failure] = (failures[sample.failure] || 0) + 1;
    function phaseStats(
      field: "browserInitializationPhases" | "browserCheckoutPhases",
    ) {
      const phases: Record<string, ReturnType<typeof stats>> = {};
      for (const key of new Set(
        samples.flatMap((x) => Object.keys(x[field] || {})),
      ))
        phases[key] = stats(
          samples
            .map((x) => x[field]?.[key])
            .filter((x): x is number => typeof x === "number"),
        );
      return phases;
    }
    (report.routes as Record<string, unknown>)[scenario.protocol] = {
      iterations: samples.length,
      successes: samples.filter((x) => x.success).length,
      failures: samples.filter((x) => !x.success).length,
      successRate: samples.filter((x) => x.success).length / samples.length,
      failureCounts: failures,
      total: stats(samples.map((x) => x.totalMs)),
      checkoutInitialization: stats(
        samples.map((x) => x.initializationMs).filter((x) => x > 0),
      ),
      checkoutExecution: stats(
        samples
          .map((x) => x.checkoutExecutionMs)
          .filter((x): x is number => x !== null),
      ),
      paymentSimulation: stats(
        samples
          .map((x) => x.paymentSimulationMs)
          .filter((x): x is number => x !== null),
      ),
      browserInitializationPhases: phaseStats("browserInitializationPhases"),
      browserCheckoutPhases: phaseStats("browserCheckoutPhases"),
    };
    rawSamples[scenario.protocol] = samples;
  }
  await writeFile(
    "docs/benchmark-second-pass.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  await writeFile(
    "docs/benchmark-samples-second-pass.json",
    JSON.stringify(
      { recordedAt: report.recordedAt, samples: rawSamples },
      null,
      2,
    ) + "\n",
  );
  console.log(JSON.stringify(report.routes));
  process.exit(0);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Benchmark failed");
  process.exitCode = 1;
});
