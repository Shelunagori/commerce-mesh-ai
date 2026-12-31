import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { viewerFor, withViewerCookie } from "@/lib/viewer";
import { checkRateLimit } from "@/lib/rate-limit";
import { discoverMission, extractMission, missionInput, optimizeMission } from "@/lib/missions";
import { eq, desc } from "drizzle-orm";
export async function GET(req: NextRequest) {
  const viewerId = viewerFor(req);
  const missions = await db.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.viewerId, viewerId)).orderBy(desc(s.purchaseMissions.createdAt)).limit(20);
  return withViewerCookie(NextResponse.json({ missions }), req, viewerId);
}
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(req, "missions", 8, 24))) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  try {
    const raw = await req.text();
    if (raw.length > 2000) return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const { query, strategy } = missionInput.parse(JSON.parse(raw));
    const viewerId = viewerFor(req), started = performance.now();
    const extracted = await extractMission(query);
    const intentMs = Math.round(performance.now() - started);
    const [mission] = await db.insert(s.purchaseMissions).values({ viewerId, query, budgetCents: extracted.budgetCents, requirements: { ...extracted, strategy } }).returning();
    const items = await db.insert(s.missionItems).values(extracted.items.map((requirements, position) => ({ missionId: mission.id, requirements, position }))).returning();
    await db.insert(s.missionEvents).values({ missionId: mission.id, stage: "intent_extracted", durationMs: intentMs, details: extracted.providers });
    const discoveryStarted = performance.now();
    const found = await discoverMission(items.map(x => ({ id: x.id, requirements: x.requirements as typeof extracted.items[number] })));
    await db.insert(s.missionEvents).values({ missionId: mission.id, stage: "merchant_discovery", durationMs: Math.round(performance.now() - discoveryStarted), details: found.executions });
    const optimizationStarted = performance.now();
    const optimized = optimizeMission(items.map(x => ({ id: x.id, requirements: x.requirements as typeof extracted.items[number] })), found.candidates, extracted.budgetCents, strategy);
    const cheapest = strategy === "cost" ? optimized : optimizeMission(items.map(x => ({ id: x.id, requirements: x.requirements as typeof extracted.items[number] })), found.candidates, undefined, "cost");
    const optimizationMs = Math.round(performance.now() - optimizationStarted);
    let plan = null;
    if (optimized.plan) [plan] = await db.insert(s.missionPlans).values({ missionId: mission.id, revision: 1, selections: optimized.plan.selections, totalCents: optimized.plan.totalCents, expiresAt: new Date(Date.now() + 15 * 60_000) }).returning();
    await db.insert(s.missionEvents).values({ missionId: mission.id, stage: "plan_optimized", durationMs: optimizationMs, details: { planId: plan?.id, explanation: optimized.explanation, minimumBudgetCents: cheapest.plan?.totalCents ?? null } });
    await db.update(s.purchaseMissions).set({ status: optimized.feasible ? "awaiting_approval" : "planning" }).where(eq(s.purchaseMissions.id, mission.id));
    return withViewerCookie(NextResponse.json({ missionId: mission.id, requirements: extracted, items, plan, feasible: optimized.feasible, explanation: optimized.explanation, candidates: found.candidates, durationMs: Math.round(performance.now() - started) }), req, viewerId);
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Mission planning failed" }, { status: 400 }); }
}
