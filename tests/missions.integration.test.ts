import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import * as s from "../db/schema";
import { fixtureIntent, searchOffers, type Offer, type Requirements } from "../lib/domain";
import { POST as missionAction } from "../app/api/missions/[id]/action/route";

const viewer = "a".repeat(48);
const request = (id: string, body: object, visitor = viewer) => new NextRequest(`http://localhost:3000/api/missions/${id}/action`, {
  method: "POST", headers: { "content-type": "application/json", cookie: `commerce_demo_viewer=${visitor}`, "x-forwarded-for": `mission-integration-${crypto.randomUUID()}` },
  body: JSON.stringify(body),
});
async function post(id: string, body: object, visitor = viewer) { return missionAction(request(id, body, visitor), { params: Promise.resolve({ id }) }); }
async function setup(category: Requirements["category"], status: string) {
  const requirements = fixtureIntent(`black ${category}${category === "running shoes" ? " size 10" : ""}`);
  const offer = searchOffers(requirements).find(candidate => category !== "running shoes" || candidate.size === "10") as Offer;
  const [mission] = await db.insert(s.purchaseMissions).values({ viewerId: viewer, query: requirements.query, status, budgetCents: 25000, requirements: { items: [requirements], strategy: "cost" } }).returning();
  const [item] = await db.insert(s.missionItems).values({ missionId: mission.id, position: 0, requirements }).returning();
  const [plan] = await db.insert(s.missionPlans).values({ missionId: mission.id, revision: 1, selections: [{ itemId: item.id, offer }], totalCents: offer.totalCents, status: status === "executing" ? "approved" : "proposed", expiresAt: new Date(Date.now() + 15 * 60_000) }).returning();
  return { mission, item, plan, offer };
}

describe("mission action safety", () => {
  it("keeps over-budget revisions, invalidates prior plans, and requires fresh approval", async () => {
    const { mission, plan } = await setup("running shoes", "planning");
    const over = await post(mission.id, { action: "replan", query: "I need black running shoes in size 10. My budget is $1.00." });
    expect(over.status).toBe(200);
    expect((await over.json()).feasible).toBe(false);
    let plans = await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, mission.id));
    expect(plans.map(candidate => candidate.revision).sort()).toEqual([1, 2]);
    expect(plans.find(candidate => candidate.id === plan.id)?.status).toBe("superseded");
    expect((await post(mission.id, { action: "approve", planId: plans.find(candidate => candidate.revision === 2)?.id })).status).toBe(400);
    const revised = await post(mission.id, { action: "replan", query: "I need black running shoes in size 10. My budget is $250.00." });
    expect((await revised.json()).feasible).toBe(true);
    plans = await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, mission.id));
    expect(plans.map(candidate => candidate.revision).sort()).toEqual([1, 2, 3]);
    expect((await post(mission.id, { action: "approve", planId: plan.id })).status).toBe(400);
    expect((await post(mission.id, { action: "approve", planId: plans.find(candidate => candidate.revision === 3)?.id })).status).toBe(200);
    expect(await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, mission.id))).toHaveLength(0);
  });

  it("rejects edits while executing or when an uncertain attempt remains", async () => {
    const { mission, item, plan } = await setup("desk lamp", "executing");
    expect((await post(mission.id, { action: "replan", query: "I need a black desk lamp. My budget is $300." })).status).toBe(400);
    await db.update(s.purchaseMissions).set({ status: "partially_completed" }).where(eq(s.purchaseMissions.id, mission.id));
    await db.insert(s.missionAttempts).values({ missionId: mission.id, itemId: item.id, planId: plan.id, status: "reconciliation_required" });
    expect((await post(mission.id, { action: "replan", query: "I need a black desk lamp. My budget is $300." })).status).toBe(400);
    expect((await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, mission.id))).length).toBe(1);
  });

  it("keeps the current proposal available when an invalid edit is rejected", async () => {
    const { mission, plan } = await setup("running shoes", "awaiting_approval");
    const denied = await post(mission.id, { action: "replan", query: "I need black running shoes in size 10 and a black backpack. My budget is $250." });
    expect(denied.status).toBe(400);
    expect((await denied.json()).error).toMatch(/same items/);
    const [current] = await db.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, mission.id));
    expect(current.status).toBe("awaiting_approval");
    expect((await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, mission.id))).map(candidate => candidate.id)).toEqual([plan.id]);
  });

  it("binds approval to plan content and blocks a changed revision before checkout", async () => {
    const { mission, plan, item, offer } = await setup("running shoes", "awaiting_approval");
    expect((await post(mission.id, { action: "approve", planId: crypto.randomUUID() })).status).toBe(400);
    const approved = await post(mission.id, { action: "approve", planId: plan.id });
    expect(approved.status).toBe(200);
    const [event] = await db.select().from(s.missionEvents).where(and(eq(s.missionEvents.missionId, mission.id), eq(s.missionEvents.stage, "plan_authorized")));
    expect((event.details as { approvalDigest: string }).approvalDigest).toMatch(/^[a-f0-9]{64}$/);
    await db.update(s.missionPlans).set({ selections: [{ itemId: item.id, offer: { ...offer, quantity: 2 } }] }).where(eq(s.missionPlans.id, plan.id));
    const step = await post(mission.id, { action: "step" });
    expect(step.status).toBe(400);
    expect((await step.json()).error).toMatch(/changed/);
    expect(await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, mission.id))).toHaveLength(0);
  });

  it("returns a real Retry-After for a persisted remote-browser cooldown and never purchases early", async () => {
    const { mission, item, plan, offer } = await setup("desk lamp", "executing");
    await db.insert(s.missionAuthorizations).values({ planId: plan.id, approvedTotalCents: plan.totalCents, approvedBudgetCents: 25000, currency: "USD", expiresAt: plan.expiresAt });
    await db.insert(s.missionEvents).values({ missionId: mission.id, stage: "plan_authorized", details: { planId: plan.id } });
    const [checkout] = await db.insert(s.checkoutSessions).values({ viewerId: viewer, accessToken: "test-access-token", merchantId: offer.merchantId, productId: offer.productId, variantId: offer.variantId, quantity: 1, totalCents: offer.totalCents, shippingCents: offer.shippingCents, protocol: "browser", routeReason: "integration test", executionMode: "remote_browser_verified", status: "pending_approval", expiresAt: new Date(Date.now() + 15 * 60_000) }).returning();
    await db.insert(s.missionAttempts).values({ missionId: mission.id, itemId: item.id, planId: plan.id, sessionId: checkout.id, status: "cooldown" });
    const denied = await post(mission.id, { action: "step" }, "b".repeat(48));
    expect(denied.status).toBe(404);
    const first = await post(mission.id, { action: "step" });
    expect(first.status).toBe(429);
    expect(Number(first.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await first.json()).status).toBe("cooldown");
    expect(await db.select().from(s.orders).where(eq(s.orders.sessionId, checkout.id))).toHaveLength(0);
    const [attempt] = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.sessionId, checkout.id));
    expect(attempt.status).toBe("cooldown");
    await db.update(s.missionAttempts).set({ status: "reconciliation_required" }).where(eq(s.missionAttempts.id, attempt.id));
    await db.update(s.missionItems).set({ status: "reconciliation_required" }).where(eq(s.missionItems.id, item.id));
    await db.update(s.purchaseMissions).set({ status: "reconciliation_required" }).where(eq(s.purchaseMissions.id, mission.id));
    const reconciled = await post(mission.id, { action: "reconcile" });
    expect((await reconciled.json()).status).toBe("reconciliation_required");
    expect((await post(mission.id, { action: "replan" })).status).toBe(400);
    expect(await db.select().from(s.orders).where(eq(s.orders.sessionId, checkout.id))).toHaveLength(0);
  });
});
