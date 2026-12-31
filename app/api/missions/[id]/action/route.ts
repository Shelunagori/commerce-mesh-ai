import { NextRequest, NextResponse } from "next/server";
import { and, eq, desc, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { viewerFor } from "@/lib/viewer";
import { createCheckout, approveCheckout } from "@/lib/checkout";
import { type Offer, type Requirements } from "@/lib/domain";
import { searchLiveOffers } from "@/lib/merchant-search";
import { optimizeMission } from "@/lib/missions";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import { checkRateLimit } from "@/lib/rate-limit";
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkRateLimit(req, "mission_action", 20, 40))) return NextResponse.json({ error: "Mission action limit reached" }, { status: 429 });
  const { id } = await params;
  const viewerId = viewerFor(req);
  const [mission] = await db.select().from(s.purchaseMissions).where(and(eq(s.purchaseMissions.id, id), eq(s.purchaseMissions.viewerId, viewerId)));
  if (!mission) return NextResponse.json({ error: "Mission not found" }, { status: 404 });
  try {
    const input = z.object({ action: z.enum(["approve", "step", "replan", "reconcile"]), planId: z.string().uuid().optional(), injectFailure: z.boolean().optional() }).parse(await req.json());
    if (input.injectFailure) {
      const configured = process.env.DEMO_ADMIN_TOKEN || "";
      const provided = req.headers.get("x-demo-admin-token") || "";
      if (!configured || configured.length !== provided.length || !timingSafeEqual(Buffer.from(configured), Buffer.from(provided)))
        return NextResponse.json({ error: "Operator authorization required for mission failure injection" }, { status: 403 });
    }
    const [plan] = await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id)).orderBy(desc(s.missionPlans.revision)).limit(1);
    if (input.action === "approve") {
      if (mission.status !== "awaiting_approval" || !plan || input.planId !== plan.id || plan.expiresAt.getTime() <= Date.now()) throw new Error("Plan changed or expired. Replan before approval.");
      if (mission.budgetCents != null && plan.totalCents > mission.budgetCents) throw new Error("Plan exceeds mission budget.");
      await db.transaction(async tx => {
        await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
        const [lockedMission] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
        if (lockedMission.status !== "awaiting_approval") throw new Error("Mission state changed; reload before approving.");
        const lockedItems = await tx.select().from(s.missionItems).where(eq(s.missionItems.missionId, id));
        const priorAttempts = await tx.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
        const priorPlans = await tx.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id));
        const committed = priorAttempts.filter(x => ["confirmed", "executing", "reconciliation_required"].includes(x.status)).reduce((sum, x) => sum + ((priorPlans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === x.itemId)?.offer.totalCents || 0), 0);
        if (lockedItems.some(x => x.status === "reconciliation_required")) throw new Error("Reconcile unresolved checkout before approving another plan.");
        if (mission.budgetCents != null && committed + plan.totalCents > mission.budgetCents) throw new Error("Plan plus existing commitments exceeds mission budget.");
        await tx.insert(s.missionAuthorizations).values({ planId: plan.id, approvedTotalCents: plan.totalCents, approvedBudgetCents: mission.budgetCents, currency: mission.currency, expiresAt: plan.expiresAt }).onConflictDoNothing();
        await tx.update(s.missionPlans).set({ status: "approved" }).where(eq(s.missionPlans.id, plan.id));
        await tx.update(s.purchaseMissions).set({ status: "executing" }).where(eq(s.purchaseMissions.id, id));
        await tx.insert(s.missionEvents).values({ missionId: id, stage: "plan_authorized", details: { planId: plan.id, totalCents: plan.totalCents } });
      });
      return NextResponse.json({ status: "approved" });
    }
    const items = await db.select().from(s.missionItems).where(eq(s.missionItems.missionId, id));
    if (input.action === "reconcile") {
      const unresolved = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
      let confirmed = 0;
      for (const attempt of unresolved.filter(x => ["executing", "reconciliation_required"].includes(x.status) && x.sessionId)) {
        const [order] = await db.select().from(s.orders).where(eq(s.orders.sessionId, attempt.sessionId!));
        if (!order || order.status !== "confirmed") continue;
        await db.transaction(async tx => {
          await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
          await tx.update(s.missionAttempts).set({ status: "confirmed", detail: "Existing confirmed order reconciled" }).where(eq(s.missionAttempts.id, attempt.id));
          await tx.update(s.missionItems).set({ status: "confirmed", sessionId: attempt.sessionId }).where(eq(s.missionItems.id, attempt.itemId));
          await tx.insert(s.missionEvents).values({ missionId: id, itemId: attempt.itemId, stage: "order_reconciled", details: { orderId: order.id, sessionId: attempt.sessionId } });
        });
        confirmed++;
      }
      const currentItems = await db.select().from(s.missionItems).where(eq(s.missionItems.missionId, id));
      const currentAttempts = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
      const pending = currentAttempts.some(x => ["executing", "reconciliation_required"].includes(x.status));
      const status = currentItems.every(x => x.status === "confirmed") ? "completed" : pending ? "reconciliation_required" : currentItems.some(x => x.status === "confirmed") ? "partially_completed" : "planning";
      await db.update(s.purchaseMissions).set({ status }).where(eq(s.purchaseMissions.id, id));
      return NextResponse.json({ status, confirmed, pending });
    }
    if (input.action === "replan") {
      await db.transaction(async tx => {
        await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
        const [locked] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
        if (!["partially_completed", "planning", "awaiting_approval"].includes(locked.status)) throw new Error("This mission cannot be replanned while a checkout is active or unresolved.");
        const running = await tx.select().from(s.missionAttempts).where(and(eq(s.missionAttempts.missionId, id), eq(s.missionAttempts.status, "executing")));
        if (running.length) throw new Error("An item is still executing; reconcile it before replanning.");
        await tx.update(s.purchaseMissions).set({ status: "replanning" }).where(eq(s.purchaseMissions.id, id));
      });
      try {
      const unfinished = items.filter(x => x.status !== "confirmed" && x.status !== "reconciliation_required");
      const attempts = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
      const plans = await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id));
      const committed = attempts.filter(x => x.status === "confirmed" || x.status === "reconciliation_required" || x.status === "executing").reduce((sum, x) => sum + ((plans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === x.itemId)?.offer.totalCents || 0), 0);
      const candidates: Record<string, Offer[]> = {};
      for (const item of unfinished) {
        const failedOfferIds = new Set(attempts.filter(x => x.itemId === item.id && x.status === "failed").map(x => (plans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === item.id)?.offer.id).filter(Boolean));
        candidates[item.id] = (await searchLiveOffers(item.requirements as Requirements)).filter(offer => !failedOfferIds.has(offer.id));
      }
      const result = optimizeMission(unfinished.map(x => ({ id: x.id, requirements: x.requirements as Requirements })), candidates, mission.budgetCents == null ? undefined : mission.budgetCents - committed);
      if (!result.plan || !result.feasible) {
        await db.update(s.purchaseMissions).set({ status: committed ? "partially_completed" : "planning" }).where(eq(s.purchaseMissions.id, id));
        await db.insert(s.missionEvents).values({ missionId: id, stage: "replan_unavailable", details: { explanation: result.explanation, committed } });
        return NextResponse.json({ feasible: false, explanation: result.explanation, committed });
      }
      const [revised] = await db.insert(s.missionPlans).values({ missionId: id, revision: (plan?.revision || 0) + 1, selections: result.plan.selections, totalCents: result.plan.totalCents, expiresAt: new Date(Date.now() + 15 * 60_000) }).returning();
      await db.update(s.purchaseMissions).set({ status: "awaiting_approval" }).where(eq(s.purchaseMissions.id, id));
      await db.insert(s.missionEvents).values({ missionId: id, stage: "replanned", details: { planId: revised.id, committed, explanation: result.explanation } });
      return NextResponse.json({ plan: revised, feasible: result.feasible, explanation: result.explanation, committed });
      } catch (error) {
        await db.update(s.purchaseMissions).set({ status: items.some(x => x.status === "confirmed") ? "partially_completed" : "planning" }).where(and(eq(s.purchaseMissions.id, id), eq(s.purchaseMissions.status, "replanning")));
        throw error;
      }
    }
    if (mission.status !== "executing" || !plan || plan.status !== "approved") throw new Error("Approve the latest plan first.");
    const [authorization] = await db.select().from(s.missionAuthorizations).where(eq(s.missionAuthorizations.planId, plan.id));
    if (!authorization) throw new Error("Plan authorization missing.");
    if (authorization.expiresAt.getTime() <= Date.now()) {
      await db.update(s.purchaseMissions).set({ status: items.some(x => x.status === "confirmed") ? "partially_completed" : "planning" }).where(eq(s.purchaseMissions.id, id));
      await db.insert(s.missionEvents).values({ missionId: id, stage: "authorization_expired", details: { planId: plan.id } });
      throw new Error("Plan authorization expired. Replan.");
    }
    const selections = plan.selections as { itemId: string; offer: Offer }[];
    const next = selections.find(x => items.some(item => item.id === x.itemId && item.status !== "confirmed"));
    if (!next) { await db.update(s.purchaseMissions).set({ status: "completed" }).where(eq(s.purchaseMissions.id, id)); return NextResponse.json({ status: "completed" }); }
    const item = items.find(x => x.id === next.itemId)!;
    const existing = await db.select().from(s.missionAttempts).where(and(eq(s.missionAttempts.planId, plan.id), eq(s.missionAttempts.itemId, item.id)));
    if (existing.length) return NextResponse.json({ status: existing[0].status, detail: existing[0].detail, message: "Existing attempt retained; reconcile before retry or replan." }, { status: 409 });
    if (next.offer.protocol === "browser" && !(await checkRateLimit(req, "browser_purchase", 3, 9))) return NextResponse.json({ error: "Browser execution limit reached" }, { status: 429 });
    const started = performance.now();
    const [attempt] = await db.transaction(async tx => {
      await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
      const [current] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
      if (current.status !== "executing") throw new Error("Mission state changed; reload before execution.");
      return tx.insert(s.missionAttempts).values({ missionId: id, itemId: item.id, planId: plan.id, status: "executing" }).onConflictDoNothing().returning();
    });
    if (!attempt) return NextResponse.json({ error: "Execution already started" }, { status: 409 });
    try {
      if (input.injectFailure) throw new Error("Controlled mission-only sandbox merchant failure");
      const checkout = await createCheckout(next.offer.productId, next.offer.variantId, next.offer.quantity, next.offer.totalCents, undefined, viewerId);
      await db.update(s.missionAttempts).set({ sessionId: checkout.id }).where(eq(s.missionAttempts.id, attempt.id));
      if (checkout.totalCents !== next.offer.totalCents || checkout.protocol !== next.offer.protocol) throw new Error("Quote price or route changed; fresh approval required.");
      const result = await approveCheckout(checkout.id, checkout.accessToken, checkout.totalCents, attempt.id);
      const status = result.status === "confirmed" ? "confirmed" : "reconciliation_required";
      await db.update(s.missionAttempts).set({ status, durationMs: Math.round(performance.now() - started) }).where(eq(s.missionAttempts.id, attempt.id));
      await db.update(s.missionItems).set({ status, sessionId: checkout.id }).where(eq(s.missionItems.id, item.id));
      await db.insert(s.missionEvents).values({ missionId: id, itemId: item.id, stage: status === "confirmed" ? "order_confirmed" : "reconciliation_required", durationMs: Math.round(performance.now() - started), details: { sessionId: checkout.id, order: result } });
      const remaining = items.filter(x => x.id !== item.id && x.status !== "confirmed");
      if (!remaining.length && status === "confirmed") await db.update(s.purchaseMissions).set({ status: "completed" }).where(eq(s.purchaseMissions.id, id));
      return NextResponse.json({ status, itemId: item.id, result });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout failed";
      const [current] = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.id, attempt.id));
      const ambiguous = !!current.sessionId && !/Quote price or route changed/.test(message);
      const status = ambiguous ? "reconciliation_required" : "failed";
      await db.update(s.missionAttempts).set({ status, detail: message, durationMs: Math.round(performance.now() - started) }).where(eq(s.missionAttempts.id, attempt.id));
      await db.update(s.missionItems).set({ status }).where(eq(s.missionItems.id, item.id));
      await db.update(s.purchaseMissions).set({ status: ambiguous ? "reconciliation_required" : "partially_completed" }).where(eq(s.purchaseMissions.id, id));
      await db.insert(s.missionEvents).values({ missionId: id, itemId: item.id, stage: status, durationMs: Math.round(performance.now() - started), details: { message, intentionallyInjected: !!input.injectFailure } });
      return NextResponse.json({ status, itemId: item.id, error: message }, { status: 409 });
    }
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Mission action failed" }, { status: 400 }); }
}
