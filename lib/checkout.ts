import { and, eq, sql } from "drizzle-orm";
import { randomBytes } from "crypto";
import { checkoutAdapters, executeBrowserPurchase } from "./adapters";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { merchants, products, protocolSchema, routeFor } from "./domain";
export class CheckoutError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function createCheckout(
  productId: string,
  variantId: string,
  quantity: number,
  maxBudgetCents?: number,
  requestId?: string,
  viewerId?: string,
) {
  const started = performance.now();
  if (requestId) {
    const [request] = await db.select().from(s.shoppingRequests).where(eq(s.shoppingRequests.id, requestId));
    if (!request || !viewerId || request.viewerId !== viewerId)
      throw new CheckoutError("Shopping request not found for this demo session", 404);
    if (Date.now() - request.createdAt.getTime() > 15 * 60_000)
      throw new CheckoutError("Shopping request expired; search again", 409);
    const [offer] = await db.select().from(s.merchantOffers).where(and(eq(s.merchantOffers.requestId, requestId), eq(s.merchantOffers.productId, productId), eq(s.merchantOffers.variantId, variantId)));
    if (!offer || (offer.snapshot as { quantity?: number }).quantity !== quantity)
      throw new CheckoutError("Offer is not part of this shopping request", 409);
  }
  const product = products.find((p) => p.id === productId);
  if (!product) throw new CheckoutError("Product unavailable", 404);
  const variant = product.variants.find((v) => v.id === variantId);
  if (!variant) throw new CheckoutError("Variant unavailable", 404);
  const merchant = merchants.find((m) => m.id === product.merchantId)!;
  const registered = await db
    .select({ protocol: s.merchantCapabilities.protocol })
    .from(s.merchantCapabilities)
    .where(
      and(
        eq(s.merchantCapabilities.merchantId, merchant.id),
        eq(s.merchantCapabilities.enabled, true),
      ),
    );
  const available = registered.map((row) => protocolSchema.parse(row.protocol));
  const rejectedAdapters = merchant.capabilities.filter((protocol) => !available.includes(protocol)).map((protocol) => ({ protocol, reason: "Disabled in merchant capability registry" }));
  const fallbackAttempts: { protocol: string; reason: string; durationMs: number }[] = [];
  let route = routeFor(merchant, available);
  if (route.protocol === "browser" && quantity !== 1)
    throw new CheckoutError(
      "Browser storefront supports one item per checkout",
      400,
    );
  let adapter = checkoutAdapters[route.protocol];
  let fallbackReason = "";
  let quote;
  let adapterStarted = performance.now();
  try {
    if (!adapter.discover(merchant)) throw new Error("Capability unavailable");
    quote = await adapter.initialize(merchant, product, variantId);
  } catch (error) {
    const failedProtocol = route.protocol;
    fallbackAttempts.push({ protocol: failedProtocol, reason: error instanceof Error && error.message === "Capability unavailable" ? "Capability unavailable" : "Initialization failed before session creation", durationMs: Math.round(performance.now() - adapterStarted) });
    const remaining = available.filter(
      (protocol) => protocol !== failedProtocol,
    );
    if (!remaining.length)
      throw new CheckoutError(
        "Merchant checkout route unavailable before purchase commitment",
        503,
      );
    route = routeFor(merchant, remaining);
    adapter = checkoutAdapters[route.protocol];
    if (!adapter.discover(merchant))
      throw new CheckoutError("Fallback capability unavailable", 503);
    adapterStarted = performance.now();
    quote = await adapter.initialize(merchant, product, variantId);
    fallbackReason = ` Initial ${failedProtocol} initialization failed before session creation; selected ${route.protocol}.`;
    void error;
  }
  if (quote.available < quantity) throw new CheckoutError("Out of stock", 409);
  const totalCents = quote.unitPriceCents * quantity + merchant.shippingCents;
  if (maxBudgetCents && totalCents > maxBudgetCents)
    throw new CheckoutError("Final total exceeds the authorized budget", 409);
  const routeReason = `${route.reason}${fallbackReason} Execution mode: ${quote.executionMode}.`;
  const routeDecision = { merchantCapabilities: merchant.capabilities, availableAdapters: available, rejectedAdapters, selectedAdapter: route.protocol, selectionReason: routeReason, fallbackAttempts, executionMode: quote.executionMode, adapterResponseDurationMs: Math.round(performance.now() - adapterStarted) };
  const accessToken = randomBytes(24).toString("hex");
  const [session] = await db
    .insert(s.checkoutSessions)
    .values({
      accessToken,
      viewerId,
      requestId,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      browserSecret:
        route.protocol === "browser" ? randomBytes(24).toString("hex") : null,
      merchantId: merchant.id,
      productId,
      variantId,
      quantity,
      totalCents,
      shippingCents: merchant.shippingCents,
      protocol: route.protocol,
      routeReason,
      routeDecision,
      executionMode: quote.executionMode,
    })
    .returning();
  await db.insert(s.agentExecutionLogs).values({
    sessionId: session.id,
    requestId,
    sequence: 10,
    stage: "checkout_initialized",
    durationMs: Math.round(performance.now() - started),
    details: {
      protocol: route.protocol,
      routeReason,
      executionMode: quote.executionMode,
      timings: quote.timings,
      routeDecision,
    },
  });
  const { browserSecret: _browserSecret, viewerId: _viewerId, ...publicSession } = session;
  void _browserSecret;
  void _viewerId;
  return { ...publicSession, accessToken, timings: quote.timings };
}
export async function getSession(id: string, token: string) {
  const [session] = await db
    .select()
    .from(s.checkoutSessions)
    .where(
      and(
        eq(s.checkoutSessions.id, id),
        eq(s.checkoutSessions.accessToken, token),
      ),
    );
  if (!session) throw new CheckoutError("Checkout not found", 404);
  return session;
}
export async function approveCheckout(
  id: string,
  token: string,
  approvedTotalCents: number,
  idempotencyKey: string,
  simulate: "success" | "failure" | "timeout" = "success",
  browserProof?: string,
) {
  const started = performance.now();
  const session = await getSession(id, token);
  if (session.status === "confirmed") {
    const [order] = await db
      .select()
      .from(s.orders)
      .where(eq(s.orders.sessionId, id));
    return { status: "confirmed", order };
  }
  if (session.status !== "pending_approval")
    throw new CheckoutError("Checkout is not available for approval", 409);
  if (session.expiresAt.getTime() <= Date.now())
    throw new CheckoutError("Checkout quote expired; create a new checkout", 409);
  if (approvedTotalCents !== session.totalCents)
    throw new CheckoutError("Approval total does not match final quote", 409);
  const [existingPayment] = await db
    .select({ sessionId: s.paymentTransactions.sessionId })
    .from(s.paymentTransactions)
    .where(eq(s.paymentTransactions.idempotencyKey, idempotencyKey));
  if (existingPayment && existingPayment.sessionId !== id)
    throw new CheckoutError("Idempotency key belongs to another checkout", 409);
  if (session.protocol === "browser" && simulate === "success") {
    if (browserProof !== session.browserSecret) {
      if (browserProof)
        throw new CheckoutError("Invalid browser execution proof", 403);
      try {
        const execution = await executeBrowserPurchase(session, idempotencyKey);
        await db
          .insert(s.agentExecutionLogs)
          .values({
            sessionId: id,
            requestId: session.requestId,
            sequence: 50,
            stage: "browser_checkout_completed",
            durationMs: Math.round(performance.now() - started),
            details: execution,
          });
      } catch (error) {
        const latest = await getSession(id, token);
        if (latest.status !== "confirmed") {
          const quotaExceeded = error instanceof Error && /\b429\b/.test(error.message);
          console.warn("Browser checkout execution failed", { category: quotaExceeded ? "remote_browser_quota" : "browser_execution_error" });
          throw new CheckoutError(
            quotaExceeded ? "Remote browser capacity is temporarily unavailable" : "Browser checkout failed; the sandbox order was not confirmed",
            503,
          );
        }
      }
      const [order] = await db
        .select()
        .from(s.orders)
        .where(eq(s.orders.sessionId, id));
      if (!order)
        throw new CheckoutError(
          "Browser payment state requires reconciliation",
          503,
        );
      return { status: "confirmed", order };
    }
  } else if (browserProof)
    throw new CheckoutError("Browser proof is not valid for this route", 403);
  const product = products.find((p) => p.id === session.productId)!;
  const merchant = merchants.find((m) => m.id === session.merchantId)!;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select id from checkout_sessions where id = ${id} for update`,
    );
    const [locked] = await tx
      .select()
      .from(s.checkoutSessions)
      .where(eq(s.checkoutSessions.id, id));
    if (locked.status === "confirmed") {
      const [order] = await tx
        .select()
        .from(s.orders)
        .where(eq(s.orders.sessionId, id));
      return { status: "confirmed", order };
    }
    if (locked.status !== "pending_approval")
      throw new CheckoutError("Checkout is not available for approval", 409);
    if (locked.expiresAt.getTime() <= Date.now())
      throw new CheckoutError("Checkout quote expired; create a new checkout", 409);
    await tx.execute(
      sql`select id from products where id = ${session.productId} for share`,
    );
    const [stored] = await tx
      .select()
      .from(s.products)
      .where(eq(s.products.id, session.productId));
    const finalTotal =
      stored.priceCents * session.quantity + merchant.shippingCents;
    if (finalTotal !== session.totalCents)
      throw new CheckoutError(
        "Price changed; create a new checkout and approve the new quote",
        409,
      );
    const [stock] = await tx
      .update(s.inventory)
      .set({ quantity: sql`${s.inventory.quantity} - ${session.quantity}` })
      .where(
        and(
          eq(s.inventory.variantId, session.variantId),
          sql`${s.inventory.quantity} >= ${session.quantity}`,
        ),
      )
      .returning();
    if (!stock) throw new CheckoutError("Out of stock", 409);
    const snapshot = {
      productId: session.productId,
      variantId: session.variantId,
      quantity: session.quantity,
      shippingCents: session.shippingCents,
      totalCents: session.totalCents,
      currency: session.currency,
    };
    await tx.insert(s.purchaseAuthorizations).values({
      sessionId: id,
      approvedTotalCents,
      approvedSnapshot: snapshot,
    });
    await tx.insert(s.agentExecutionLogs).values({
      sessionId: id,
      requestId: session.requestId,
      sequence: 20,
      stage: "purchase_authorized",
      durationMs: Math.round(performance.now() - started),
      details: { approvedTotalCents },
    });
    const paymentStarted = performance.now();
    await tx.insert(s.paymentTransactions).values({
      sessionId: id,
      idempotencyKey,
      status:
        simulate === "success"
          ? "succeeded"
          : simulate === "timeout"
            ? "unknown"
            : "failed",
      amountCents: session.totalCents,
    });
    const paymentDurationMs = performance.now() - paymentStarted;
    await tx.insert(s.agentExecutionLogs).values({
      sessionId: id,
      requestId: session.requestId,
      sequence: 30,
      stage:
        simulate === "timeout"
          ? "payment_ambiguous"
          : simulate === "failure"
            ? "payment_failed"
            : "payment_succeeded",
      durationMs: Math.round(paymentDurationMs),
      details: {
        mode: "sandbox",
        measuredDurationMs: Number(paymentDurationMs.toFixed(3)),
      },
    });
    if (simulate === "timeout") {
      await tx
        .update(s.checkoutSessions)
        .set({ status: "reconciliation_required" })
        .where(eq(s.checkoutSessions.id, id));
      return { status: "reconciliation_required" };
    }
    if (simulate === "failure") {
      await tx
        .update(s.inventory)
        .set({ quantity: sql`${s.inventory.quantity} + ${session.quantity}` })
        .where(eq(s.inventory.variantId, session.variantId));
      await tx
        .update(s.checkoutSessions)
        .set({ status: "payment_failed" })
        .where(eq(s.checkoutSessions.id, id));
      return { status: "payment_failed" };
    }
    const [order] = await tx
      .insert(s.orders)
      .values({
        sessionId: id,
        merchantId: product.merchantId,
        totalCents: session.totalCents,
        status: "confirmed",
      })
      .returning();
    if (process.env.DEMO_RESTOCK_ON_CONFIRM !== "false")
      await tx
        .update(s.inventory)
        .set({ quantity: sql`${s.inventory.quantity} + ${session.quantity}` })
        .where(eq(s.inventory.variantId, session.variantId));
    await tx
      .update(s.checkoutSessions)
      .set({ status: "confirmed" })
      .where(eq(s.checkoutSessions.id, id));
    await tx.insert(s.agentExecutionLogs).values({
      sessionId: id,
      requestId: session.requestId,
      sequence: 40,
      stage: "order_confirmed",
      durationMs: Math.round(performance.now() - started),
      details: { orderId: order.id },
    });
    return { status: "confirmed", order };
  });
}
export async function reconcileCheckout(
  id: string,
  token: string,
  outcome: "succeeded" | "failed",
) {
  const started = performance.now();
  const session = await getSession(id, token);
  if (session.status !== "reconciliation_required")
    throw new CheckoutError("Checkout does not require reconciliation", 409);
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select id from checkout_sessions where id = ${id} for update`,
    );
    const [locked] = await tx
      .select()
      .from(s.checkoutSessions)
      .where(eq(s.checkoutSessions.id, id));
    if (locked.status !== "reconciliation_required")
      throw new CheckoutError(
        "Checkout no longer requires reconciliation",
        409,
      );
    const [payment] = await tx
      .select()
      .from(s.paymentTransactions)
      .where(eq(s.paymentTransactions.sessionId, id));
    if (!payment || payment.status !== "unknown")
      throw new CheckoutError("Payment state is not ambiguous", 409);
    await tx
      .update(s.paymentTransactions)
      .set({ status: outcome })
      .where(eq(s.paymentTransactions.id, payment.id));
    if (outcome === "failed") {
      await tx
        .update(s.inventory)
        .set({ quantity: sql`${s.inventory.quantity} + ${session.quantity}` })
        .where(eq(s.inventory.variantId, session.variantId));
      await tx
        .update(s.checkoutSessions)
        .set({ status: "payment_failed" })
        .where(eq(s.checkoutSessions.id, id));
      return { status: "payment_failed" };
    }
    const [order] = await tx
      .insert(s.orders)
      .values({
        sessionId: id,
        merchantId: session.merchantId,
        totalCents: session.totalCents,
        status: "confirmed",
      })
      .returning();
    if (process.env.DEMO_RESTOCK_ON_CONFIRM !== "false")
      await tx
        .update(s.inventory)
        .set({ quantity: sql`${s.inventory.quantity} + ${session.quantity}` })
        .where(eq(s.inventory.variantId, session.variantId));
    await tx
      .update(s.checkoutSessions)
      .set({ status: "confirmed" })
      .where(eq(s.checkoutSessions.id, id));
    await tx.insert(s.agentExecutionLogs).values({
      sessionId: id,
      requestId: session.requestId,
      sequence: 40,
      stage: "payment_reconciled",
      durationMs: Math.round(performance.now() - started),
      details: { outcome, orderId: order.id },
    });
    return { status: "confirmed", order };
  });
}
