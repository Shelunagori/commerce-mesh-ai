import { checkRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { createCheckout, getSession } from "@/lib/checkout";
import { desc } from "drizzle-orm";
export async function GET() {
  return NextResponse.json({
    operatorAvailable: Boolean(process.env.DEMO_ADMIN_TOKEN),
    runs: await db
      .select()
      .from(s.evaluationRuns)
      .orderBy(desc(s.evaluationRuns.createdAt))
      .limit(300),
  });
}
export async function POST(req: Request) {
  if (!process.env.DEMO_ADMIN_TOKEN || req.headers.get("x-demo-admin-token") !== process.env.DEMO_ADMIN_TOKEN)
    return NextResponse.json({ error: "Operator authorization required" }, { status: 403 });
  if (!(await checkRateLimit(req, "evaluation", 5)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  const scenarios = [
    {
      name: "Northline UCP checkout initialization",
      protocol: "ucp",
      productId: "stride-01",
      variantId: "s1-b-9",
    },
    {
      name: "Fieldwork WebMCP route initialization",
      protocol: "webmcp",
      productId: "pack-01",
      variantId: "p1-b-os",
    },
    {
      name: "Stillform browser route initialization",
      protocol: "browser",
      productId: "desk-01",
      variantId: "d1-b-os",
    },
  ];
  const runs = [];
  for (const scenario of scenarios) {
    const start = performance.now();
    let success = false;
    let details: Record<string, unknown> = {
      mode: "local checkout initialization; no payment or remote browser",
      tokens: 0,
    };
    try {
      const checkout = await createCheckout(
        scenario.productId,
        scenario.variantId,
        1,
      );
      const status = await getSession(checkout.id, checkout.accessToken);
      success =
        status.status === "pending_approval" &&
        checkout.protocol === scenario.protocol;
      details = {
        ...details,
        status: status.status,
        executionMode: checkout.executionMode,
      };
    } catch (error) {
      details = {
        ...details,
        errorCategory: error instanceof Error ? error.name : "unknown",
      };
    }
    const [run] = await db
      .insert(s.evaluationRuns)
      .values({
        scenario: scenario.name,
        protocol: scenario.protocol,
        success,
        durationMs: Math.round(performance.now() - start),
        details,
      })
      .returning();
    runs.push(run);
  }
  return NextResponse.json({ runs });
}
