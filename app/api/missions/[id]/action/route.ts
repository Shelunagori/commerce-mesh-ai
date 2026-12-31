import { NextRequest, NextResponse } from "next/server";
import { and, eq, desc, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { viewerFor } from "@/lib/viewer";
import { createCheckout, approveCheckout } from "@/lib/checkout";
import { type Offer, type Requirements } from "@/lib/domain";
import { searchLiveOffers } from "@/lib/merchant-search";
import { extractMission, missionInput, optimizeMission } from "@/lib/missions";
import { z } from "zod";
import { createHash, timingSafeEqual } from "node:crypto";
import { checkRateLimit } from "@/lib/rate-limit";
import { validateMissionPlan } from "@/lib/constraint-validation";

function approvalDigest(
  mission: typeof s.purchaseMissions.$inferSelect,
  plan: typeof s.missionPlans.$inferSelect,
  items: (typeof s.missionItems.$inferSelect)[],
) {
  return createHash("sha256").update(JSON.stringify({
    missionId: mission.id,
    planId: plan.id,
    revision: plan.revision,
    selections: plan.selections,
    items: items.map(item => ({ id: item.id, position: item.position, requirements: item.requirements })).sort((a, b) => a.position - b.position),
    requirements: mission.requirements,
    budgetCents: mission.budgetCents,
    currency: mission.currency,
    totalCents: plan.totalCents,
    expiresAt: plan.expiresAt.toISOString(),
  })).digest("hex");
}

function cooldownResponse(seconds: number) {
  const retryAfterSeconds = Math.max(1, Math.ceil(seconds));
  return NextResponse.json(
    { status: "cooldown", retryAfterSeconds, message: `Remote browser capacity will be available in ${retryAfterSeconds} seconds. No purchase was attempted.` },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkRateLimit(req, "mission_action", 40, 120))) return NextResponse.json({ error: "Mission action limit reached" }, { status: 429 });
  const { id } = await params;
  const viewerId = viewerFor(req);
  const [mission] = await db.select().from(s.purchaseMissions).where(and(eq(s.purchaseMissions.id, id), eq(s.purchaseMissions.viewerId, viewerId)));
  if (!mission) return NextResponse.json({ error: "Mission not found" }, { status: 404 });
  try {
    const input = z.object({ action: z.enum(["approve", "step", "replan", "reconcile"]), planId: z.string().uuid().optional(), injectFailure: z.boolean().optional(), query: missionInput.shape.query.optional(), budgetCents: z.number().int().positive().optional(), strategy: z.enum(["cost", "fastest", "match"]).optional() }).parse(await req.json());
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
        validateMissionPlan(lockedItems, plan.selections as { itemId: string; offer: Offer }[], plan.totalCents, lockedMission.budgetCents);
        const priorAttempts = await tx.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
        const priorPlans = await tx.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id));
        const committed = priorAttempts.filter(x => ["confirmed", "executing", "reconciliation_required"].includes(x.status)).reduce((sum, x) => sum + ((priorPlans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === x.itemId)?.offer.totalCents || 0), 0);
        if (lockedItems.some(x => x.status === "reconciliation_required")) throw new Error("Reconcile unresolved checkout before approving another plan.");
        if (mission.budgetCents != null && committed + plan.totalCents > mission.budgetCents) throw new Error("Plan plus existing commitments exceeds mission budget.");
        await tx.insert(s.missionAuthorizations).values({ planId: plan.id, approvedTotalCents: plan.totalCents, approvedBudgetCents: mission.budgetCents, currency: mission.currency, expiresAt: plan.expiresAt }).onConflictDoNothing();
        await tx.update(s.missionPlans).set({ status: "approved" }).where(eq(s.missionPlans.id, plan.id));
        await tx.update(s.purchaseMissions).set({ status: "executing" }).where(eq(s.purchaseMissions.id, id));
        await tx.insert(s.missionEvents).values({ missionId: id, stage: "plan_authorized", details: { planId: plan.id, totalCents: plan.totalCents, approvalDigest: approvalDigest(lockedMission, plan, lockedItems) } });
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
      const coolingDown = currentAttempts.some(x => x.status === "cooldown");
      const status = currentItems.every(x => x.status === "confirmed") ? "completed" : pending ? "reconciliation_required" : coolingDown ? "executing" : currentItems.some(x => x.status === "confirmed") ? "partially_completed" : "planning";
      await db.update(s.purchaseMissions).set({ status }).where(eq(s.purchaseMissions.id, id));
      return NextResponse.json({ status, confirmed, pending });
    }
    if (input.action === "replan") {
      await db.transaction(async tx => {
        await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
        const [locked] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
        if (!["partially_completed", "planning", "awaiting_approval"].includes(locked.status)) throw new Error("This mission cannot be replanned while a checkout is active or unresolved.");
        const attempts = await tx.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
        if (attempts.some(attempt => ["executing", "cooldown", "reconciliation_required"].includes(attempt.status))) throw new Error("An active or uncertain checkout must be resolved before editing this mission.");
        await tx.update(s.purchaseMissions).set({ status: "replanning" }).where(eq(s.purchaseMissions.id, id));
      });
      try {
      const editedQuery = input.query ?? mission.query;
      const strategy = input.strategy ?? (mission.requirements as { strategy?: "cost" | "fastest" | "match" }).strategy ?? "cost";
      const extracted = input.budgetCents === undefined && input.query && input.query !== mission.query ? await extractMission(editedQuery) : null;
      if (extracted && extracted.items.length !== items.length) throw new Error("Keep the same items when editing this mission. Change their preferences or budget, then replan.");
      const revisedItems = items.map((item, index) => ({ ...item, requirements: extracted?.items[index]?.query === (item.requirements as Requirements).query ? item.requirements : extracted?.items[index] ?? item.requirements }));
      for (const item of revisedItems.filter(candidate => candidate.status === "confirmed")) {
        const previous = items.find(candidate => candidate.id === item.id)!.requirements as Requirements;
        const updated = item.requirements as Requirements;
        if (["category", "color", "size", "quantity", "maxDeliveryDays"].some(key => JSON.stringify(previous[key as keyof Requirements]) !== JSON.stringify(updated[key as keyof Requirements])))
          throw new Error("Confirmed items cannot be changed. Edit only unfinished requirements or the shared budget.");
      }
      const budgetCents = input.budgetCents ?? (extracted ? extracted.budgetCents ?? null : mission.budgetCents);
      const unfinished = revisedItems.filter(x => x.status !== "confirmed");
      const attempts = await db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id));
      const plans = await db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id));
      const committed = attempts.filter(x => x.status === "confirmed").reduce((sum, x) => sum + ((plans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === x.itemId)?.offer.totalCents || 0), 0);
      const candidates: Record<string, Offer[]> = {};
      for (const item of unfinished) {
        const failedOfferIds = new Set(attempts.filter(x => x.itemId === item.id && x.status === "failed").map(x => (plans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: Offer }[] | undefined)?.find(y => y.itemId === item.id)?.offer.id).filter(Boolean));
        candidates[item.id] = (await searchLiveOffers(item.requirements as Requirements)).filter(offer => !failedOfferIds.has(offer.id));
      }
      const candidatesFor = unfinished.map(x => ({ id: x.id, requirements: x.requirements as Requirements }));
      const remainingBudget = budgetCents == null ? undefined : Math.max(0, budgetCents - committed);
      const result = optimizeMission(candidatesFor, candidates, remainingBudget, strategy);
      const cheapest = strategy === "cost" ? result : optimizeMission(candidatesFor, candidates, undefined, "cost");
      const minimumBudgetCents = cheapest.plan ? committed + cheapest.plan.totalCents : null;
      const requirements = extracted ? { ...extracted, budgetCents, strategy } : { ...(mission.requirements as object), budgetCents, strategy };
      const [revised] = await db.transaction(async tx => {
        await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
        const [locked] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
        if (locked.status !== "replanning") throw new Error("Mission state changed during replanning.");
        for (const item of unfinished) await tx.update(s.missionItems).set({ requirements: item.requirements }).where(eq(s.missionItems.id, item.id));
        await tx.update(s.purchaseMissions).set({ query: editedQuery, budgetCents, requirements, status: result.plan && result.feasible ? "awaiting_approval" : committed ? "partially_completed" : "planning" }).where(eq(s.purchaseMissions.id, id));
        if (plan) await tx.update(s.missionPlans).set({ status: "superseded" }).where(eq(s.missionPlans.id, plan.id));
        const created = result.plan ? await tx.insert(s.missionPlans).values({ missionId: id, revision: (plan?.revision || 0) + 1, selections: result.plan.selections, totalCents: result.plan.totalCents, expiresAt: new Date(Date.now() + 15 * 60_000) }).returning() : [];
        await tx.insert(s.missionEvents).values({ missionId: id, stage: result.plan ? "replanned" : "replan_unavailable", details: { planId: created[0]?.id, previousPlanId: plan?.id, committed, minimumBudgetCents, explanation: result.explanation, budgetCents, edited: !!input.query || !!input.strategy } });
        return created;
      });
      return NextResponse.json({ plan: revised, feasible: result.feasible, explanation: result.explanation, committed, minimumBudgetCents });
      } catch (error) {
        await db.update(s.purchaseMissions).set({ status: mission.status }).where(and(eq(s.purchaseMissions.id, id), eq(s.purchaseMissions.status, "replanning")));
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
    const [approvalEvent] = await db.select().from(s.missionEvents)
      .where(and(eq(s.missionEvents.missionId, id), eq(s.missionEvents.stage, "plan_authorized")))
      .orderBy(desc(s.missionEvents.createdAt)).limit(1);
    const approvedDetails = approvalEvent?.details as { planId?: string; approvalDigest?: string } | null;
    if (authorization.approvedTotalCents !== plan.totalCents ||
      authorization.approvedBudgetCents !== mission.budgetCents ||
      authorization.currency !== mission.currency ||
      authorization.expiresAt.getTime() !== plan.expiresAt.getTime() ||
      approvedDetails?.planId !== plan.id ||
      (approvedDetails.approvalDigest && approvedDetails.approvalDigest !== approvalDigest(mission, plan, items))) {
      await db.update(s.purchaseMissions).set({ status: items.some(x => x.status === "confirmed") ? "partially_completed" : "planning" }).where(eq(s.purchaseMissions.id, id));
      await db.insert(s.missionEvents).values({ missionId: id, stage: "authorization_changed", details: { planId: plan.id } });
      throw new Error("Approved plan changed. Replan and approve the new revision.");
    }
    const selections = plan.selections as { itemId: string; offer: Offer }[];
    const next = selections.find(x => items.some(item => item.id === x.itemId && item.status !== "confirmed"));
    if (!next) { await db.update(s.purchaseMissions).set({ status: "completed" }).where(eq(s.purchaseMissions.id, id)); return NextResponse.json({ status: "completed" }); }
    const item = items.find(x => x.id === next.itemId)!;
    const [existing] = await db.select().from(s.missionAttempts).where(and(eq(s.missionAttempts.planId, plan.id), eq(s.missionAttempts.itemId, item.id)));
    if (existing && existing.status !== "cooldown") {
      if (existing.status === "confirmed") {
        const [order] = await db.select().from(s.orders).where(eq(s.orders.sessionId, existing.sessionId!));
        if (order?.status === "confirmed") {
          await db.update(s.missionItems).set({ status: "confirmed", sessionId: existing.sessionId }).where(eq(s.missionItems.id, item.id));
          if (items.every(x => x.id === item.id || x.status === "confirmed")) await db.update(s.purchaseMissions).set({ status: "completed" }).where(eq(s.purchaseMissions.id, id));
          return NextResponse.json({ status: "confirmed", itemId: item.id });
        }
        return NextResponse.json({ status: "reconciliation_required", error: "Confirmed attempt has no confirmed order" }, { status: 409 });
      }
      if (existing.status === "executing") return NextResponse.json({ status: "executing", retryAfterSeconds: 2 }, { status: 202 });
      return NextResponse.json({ status: existing.status, detail: existing.detail, message: "Existing attempt retained; reconcile before retry or replan." }, { status: 409 });
    }
    if (!existing && next.offer.protocol === "browser" && !(await checkRateLimit(req, "browser_purchase", 3, 9))) return cooldownResponse(20);
    const started = performance.now();
    let checkout: typeof s.checkoutSessions.$inferSelect | null = null;
    if (existing) {
      if (!existing.sessionId) return NextResponse.json({ status: "reconciliation_required", error: "Cooldown checkout session is missing" }, { status: 409 });
      [checkout] = await db.select().from(s.checkoutSessions).where(eq(s.checkoutSessions.id, existing.sessionId));
      if (!checkout || checkout.viewerId !== viewerId) return NextResponse.json({ status: "reconciliation_required", error: "Checkout session not available" }, { status: 409 });
      const waitSeconds = (checkout.createdAt.getTime() + 20_000 - Date.now()) / 1000;
      if (waitSeconds > 0) return cooldownResponse(waitSeconds);
    }
    const [attempt] = await db.transaction(async tx => {
      await tx.execute(sql`select id from purchase_missions where id = ${id} for update`);
      const [current] = await tx.select().from(s.purchaseMissions).where(eq(s.purchaseMissions.id, id));
      if (current.status !== "executing") throw new Error("Mission state changed; reload before execution.");
      if (existing) return tx.update(s.missionAttempts).set({ status: "executing" })
        .where(and(eq(s.missionAttempts.id, existing.id), eq(s.missionAttempts.status, "cooldown"))).returning();
      return tx.insert(s.missionAttempts).values({ missionId: id, itemId: item.id, planId: plan.id, status: "executing" }).onConflictDoNothing().returning();
    });
    if (!attempt) return NextResponse.json({ status: "executing", retryAfterSeconds: 2 }, { status: 202 });
    await db.update(s.missionItems).set({ status: "executing" }).where(eq(s.missionItems.id, item.id));
    await db.insert(s.missionEvents).values({ missionId: id, itemId: item.id, stage: existing ? "browser_cooldown_elapsed" : "checkout_started", details: { planId: plan.id, protocol: next.offer.protocol } });
    try {
      if (input.injectFailure) throw new Error("Controlled mission-only sandbox merchant failure");
      if (!checkout) {
        const created = await createCheckout(next.offer.productId, next.offer.variantId, next.offer.quantity, next.offer.totalCents, undefined, viewerId);
        [checkout] = await db.select().from(s.checkoutSessions).where(eq(s.checkoutSessions.id, created.id));
        if (!checkout) throw new Error("Checkout session was not persisted");
        await db.update(s.missionAttempts).set({ sessionId: checkout.id }).where(eq(s.missionAttempts.id, attempt.id));
      }
      if (checkout.totalCents !== next.offer.totalCents || checkout.protocol !== next.offer.protocol) throw new Error("Quote price or route changed; fresh approval required.");
      if (checkout.protocol === "browser" && checkout.executionMode === "remote_browser_verified") {
        const waitSeconds = (checkout.createdAt.getTime() + 20_000 - Date.now()) / 1000;
        if (waitSeconds > 0) {
          await db.update(s.missionAttempts).set({ status: "cooldown", detail: "Remote browser capacity cooldown" }).where(eq(s.missionAttempts.id, attempt.id));
          await db.update(s.missionItems).set({ status: "cooldown", sessionId: checkout.id }).where(eq(s.missionItems.id, item.id));
          await db.insert(s.missionEvents).values({ missionId: id, itemId: item.id, stage: "browser_cooldown", details: { retryAfterSeconds: Math.ceil(waitSeconds), sessionId: checkout.id } });
          return cooldownResponse(waitSeconds);
        }
      }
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
