import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import { viewerFor, withViewerCookie } from "@/lib/viewer";
export async function GET(req: NextRequest) {
  const viewerId = viewerFor(req);
  const rows = await db
    .select({
      id: s.checkoutSessions.id,
      merchantId: s.checkoutSessions.merchantId,
      productId: s.checkoutSessions.productId,
      productName: s.products.name,
      variantId: s.checkoutSessions.variantId,
      quantity: s.checkoutSessions.quantity,
      shippingCents: s.checkoutSessions.shippingCents,
      totalCents: s.checkoutSessions.totalCents,
      status: s.checkoutSessions.status,
      protocol: s.checkoutSessions.protocol,
      executionMode: s.checkoutSessions.executionMode,
      routeReason: s.checkoutSessions.routeReason,
      routeDecision: s.checkoutSessions.routeDecision,
      requestId: s.checkoutSessions.requestId,
      expiresAt: s.checkoutSessions.expiresAt,
      createdAt: s.checkoutSessions.createdAt,
    })
    .from(s.checkoutSessions)
    .innerJoin(s.products, eq(s.checkoutSessions.productId, s.products.id))
    .where(eq(s.checkoutSessions.viewerId, viewerId))
    .orderBy(desc(s.checkoutSessions.createdAt))
    .limit(50);
  if (!rows.length) return withViewerCookie(NextResponse.json({ sessions: [] }), req, viewerId);
  const ids = rows.map((row) => row.id);
  const [payments, orders, reconciliations] = await Promise.all([
    db
      .select({
        sessionId: s.paymentTransactions.sessionId,
        status: s.paymentTransactions.status,
      })
      .from(s.paymentTransactions)
      .where(inArray(s.paymentTransactions.sessionId, ids)),
    db
      .select({ sessionId: s.orders.sessionId, id: s.orders.id })
      .from(s.orders)
      .where(inArray(s.orders.sessionId, ids)),
    db
      .select({ sessionId: s.agentExecutionLogs.sessionId })
      .from(s.agentExecutionLogs)
      .where(
        and(
          inArray(s.agentExecutionLogs.sessionId, ids),
          eq(s.agentExecutionLogs.stage, "payment_reconciled"),
        ),
      ),
  ]);
  const sessions = rows.map((row) => ({
    ...row,
    paymentStatus:
      payments.find((payment) => payment.sessionId === row.id)?.status ||
      "not started",
    orderId: orders.find((order) => order.sessionId === row.id)?.id || null,
    reconciliationRecorded: reconciliations.some(
      (log) => log.sessionId === row.id,
    ),
  }));
  return withViewerCookie(NextResponse.json({ sessions }), req, viewerId);
}
