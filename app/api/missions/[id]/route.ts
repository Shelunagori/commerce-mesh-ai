import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { viewerFor } from "@/lib/viewer";
import { and, eq, desc } from "drizzle-orm";
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [mission] = await db.select().from(s.purchaseMissions).where(and(eq(s.purchaseMissions.id, id), eq(s.purchaseMissions.viewerId, viewerFor(req))));
  if (!mission) return NextResponse.json({ error: "Mission not found" }, { status: 404 });
  const [items, plans, events, attempts] = await Promise.all([
    db.select().from(s.missionItems).where(eq(s.missionItems.missionId, id)),
    db.select().from(s.missionPlans).where(eq(s.missionPlans.missionId, id)).orderBy(desc(s.missionPlans.revision)),
    db.select().from(s.missionEvents).where(eq(s.missionEvents.missionId, id)).orderBy(s.missionEvents.createdAt),
    db.select().from(s.missionAttempts).where(eq(s.missionAttempts.missionId, id)),
  ]);
  const confirmedCents = attempts.filter(x => x.status === "confirmed").reduce((sum, x) => {
    const selection = (plans.find(p => p.id === x.planId)?.selections as { itemId: string; offer: { totalCents: number } }[] | undefined)?.find(y => y.itemId === x.itemId);
    return sum + (selection?.offer.totalCents || 0);
  }, 0);
  return NextResponse.json({ mission, items, plans, events, attempts, confirmedCents, remainingCents: mission.budgetCents == null ? null : mission.budgetCents - confirmedCents });
}
