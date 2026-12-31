import { describe, it, expect, afterAll } from "vitest";
import { db } from "../db/client";
import * as s from "../db/schema";
import { eq } from "drizzle-orm";
import {
  createCheckout,
  approveCheckout,
  getSession,
  reconcileCheckout,
} from "../lib/checkout";
import { searchLiveOffers } from "../lib/merchant-search";
import { checkRateLimit } from "../lib/rate-limit";
import { checkoutAdapters } from "../lib/adapters";
import { fixtureIntent, products } from "../lib/domain";
const token = () => crypto.randomUUID();
describe("persistent sandbox checkout", () => {
  it("requires scoped token and exact approval total", async () => {
    const c = await createCheckout("stride-01", "s1-b-10", 1);
    expect(c.executionMode).toBe("local_ucp_subset");
    await expect(getSession(c.id, "wrong")).rejects.toThrow();
    await expect(
      approveCheckout(c.id, c.accessToken, c.totalCents + 100, token()),
    ).rejects.toThrow(/total/);
    const current = await getSession(c.id, c.accessToken);
    expect(current.status).toBe("pending_approval");
  });
  it("expires an unapproved quote before payment", async () => {
    const checkout = await createCheckout("stride-01", "s1-b-9", 1);
    await db.update(s.checkoutSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.checkoutSessions.id, checkout.id));
    await expect(approveCheckout(checkout.id, checkout.accessToken, checkout.totalCents, token())).rejects.toThrow(/expired/);
    expect(await db.select().from(s.paymentTransactions).where(eq(s.paymentTransactions.sessionId, checkout.id))).toHaveLength(0);
  });
  it("links an offer to the same anonymous viewer and rejects cross-viewer use", async () => {
    const [request] = await db.insert(s.shoppingRequests).values({ query: "Black running shoes size 9", requirements: fixtureIntent("Black running shoes size 9"), viewerId: "viewer-a" }).returning();
    await db.insert(s.merchantOffers).values({ requestId: request.id, merchantId: "northline", productId: "stride-01", variantId: "s1-b-9", snapshot: { quantity: 1 } });
    await expect(createCheckout("stride-01", "s1-b-9", 1, undefined, request.id, "viewer-b")).rejects.toThrow(/not found/);
    const checkout = await createCheckout("stride-01", "s1-b-9", 1, undefined, request.id, "viewer-a");
    expect(checkout.requestId).toBe(request.id);
    expect((await getSession(checkout.id, checkout.accessToken)).viewerId).toBe("viewer-a");
  });
  it("persists one order for duplicate purchase attempts", async () => {
    const c = await createCheckout("tempo-02", "t2-b-9", 1);
    const key = token();
    const first = await approveCheckout(c.id, c.accessToken, c.totalCents, key);
    const second = await approveCheckout(
      c.id,
      c.accessToken,
      c.totalCents,
      key,
    );
    expect(first.status).toBe("confirmed");
    expect(second.status).toBe("confirmed");
    const orders = await db
      .select()
      .from(s.orders)
      .where(eq(s.orders.sessionId, c.id));
    expect(orders).toHaveLength(1);
  });
  it("replenishes fictional demo stock once after a confirmed sandbox order", async () => {
    const previous = process.env.DEMO_RESTOCK_ON_CONFIRM;
    process.env.DEMO_RESTOCK_ON_CONFIRM = "true";
    const before = (await db.select().from(s.inventory).where(eq(s.inventory.variantId, "p1-b-os")))[0].quantity;
    try {
      const checkout = await createCheckout("pack-01", "p1-b-os", 1);
      const key = token();
      await approveCheckout(checkout.id, checkout.accessToken, checkout.totalCents, key);
      await approveCheckout(checkout.id, checkout.accessToken, checkout.totalCents, key);
      const after = (await db.select().from(s.inventory).where(eq(s.inventory.variantId, "p1-b-os")))[0].quantity;
      expect(after).toBe(before);
    } finally {
      if (previous === undefined) delete process.env.DEMO_RESTOCK_ON_CONFIRM;
      else process.env.DEMO_RESTOCK_ON_CONFIRM = previous;
    }
  });
  it("detects price changes before payment", async () => {
    const c = await createCheckout("pack-01", "p1-o-os", 1);
    expect(c.executionMode).toBe("http_compatibility");
    await db
      .update(s.products)
      .set({ priceCents: 7500 })
      .where(eq(s.products.id, "pack-01"));
    try {
      await expect(
        approveCheckout(c.id, c.accessToken, c.totalCents, token()),
      ).rejects.toThrow(/Price changed/);
    } finally {
      await db
        .update(s.products)
        .set({ priceCents: 7400 })
        .where(eq(s.products.id, "pack-01"));
    }
  });
  it("reconciles an ambiguous payment without a retry", async () => {
    const c = await createCheckout("stride-01", "s1-c-9", 1);
    const result = await approveCheckout(
      c.id,
      c.accessToken,
      c.totalCents,
      token(),
      "timeout",
    );
    expect(result.status).toBe("reconciliation_required");
    const resolved = await reconcileCheckout(c.id, c.accessToken, "succeeded");
    expect(resolved.status).toBe("confirmed");
    expect(
      (await db.select().from(s.orders).where(eq(s.orders.sessionId, c.id)))
        .length,
    ).toBe(1);
  });
  it("enforces the buyer budget at checkout", async () => {
    await expect(
      createCheckout("stride-01", "s1-b-9", 1, 9000),
    ).rejects.toThrow(/budget/);
  });
  it("isolates merchant offers and reads current stock", async () => {
    const offers = await searchLiveOffers(
      fixtureIntent("running shoes size 9"),
    );
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers)
      expect(products.find((p) => p.id === offer.productId)?.merchantId).toBe(
        offer.merchantId,
      );
  });
  it("reconciles a failed payment by restoring inventory", async () => {
    const before = (
      await db
        .select()
        .from(s.inventory)
        .where(eq(s.inventory.variantId, "p1-o-os"))
    )[0].quantity;
    const c = await createCheckout("pack-01", "p1-o-os", 1);
    await approveCheckout(
      c.id,
      c.accessToken,
      c.totalCents,
      token(),
      "timeout",
    );
    const result = await reconcileCheckout(c.id, c.accessToken, "failed");
    expect(result.status).toBe("payment_failed");
    expect(
      (
        await db
          .select()
          .from(s.inventory)
          .where(eq(s.inventory.variantId, "p1-o-os"))
      )[0].quantity,
    ).toBe(before);
  });
  it("routes to direct API when UCP is disabled in the capability registry", async () => {
    await db
      .update(s.merchantCapabilities)
      .set({ enabled: false })
      .where(eq(s.merchantCapabilities.merchantId, "northline"));
    await db
      .update(s.merchantCapabilities)
      .set({ enabled: true })
      .where(eq(s.merchantCapabilities.protocol, "direct"));
    try {
      const checkout = await createCheckout("stride-01", "s1-b-9", 1);
      expect(checkout.protocol).toBe("direct");
      expect(checkout.executionMode).toBe("direct_api");
    } finally {
      await db
        .update(s.merchantCapabilities)
        .set({ enabled: true })
        .where(eq(s.merchantCapabilities.merchantId, "northline"));
    }
  });
  it("fails closed when browser launch fails before payment", async () => {
    const prior = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE = "/missing/demo-browser";
    try {
      await expect(createCheckout("desk-01", "d1-b-os", 1)).rejects.toThrow(
        /route unavailable/,
      );
    } finally {
      if (prior === undefined)
        delete process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
      else process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE = prior;
    }
  });
  it("enforces a persistent request limit", async () => {
    const request = new Request("http://localhost", {
      headers: { "x-forwarded-for": crypto.randomUUID() },
    });
    expect(await checkRateLimit(request, "integration", 1)).toBe(true);
    expect(await checkRateLimit(request, "integration", 1)).toBe(false);
  });
  it("rejects out-of-stock quantity", async () => {
    await expect(createCheckout("tempo-02", "t2-b-10", 10)).rejects.toThrow(
      /stock/,
    );
  });
  it("detects stock loss after a quote without recording payment", async () => {
    const variantId = "t2-b-10";
    const [before] = await db
      .select()
      .from(s.inventory)
      .where(eq(s.inventory.variantId, variantId));
    const checkout = await createCheckout("tempo-02", variantId, 1);
    await db
      .update(s.inventory)
      .set({ quantity: 0 })
      .where(eq(s.inventory.variantId, variantId));
    try {
      await expect(
        approveCheckout(
          checkout.id,
          checkout.accessToken,
          checkout.totalCents,
          token(),
        ),
      ).rejects.toThrow(/Out of stock/);
      expect(
        await db
          .select()
          .from(s.paymentTransactions)
          .where(eq(s.paymentTransactions.sessionId, checkout.id)),
      ).toHaveLength(0);
    } finally {
      await db
        .update(s.inventory)
        .set({ quantity: before.quantity })
        .where(eq(s.inventory.variantId, variantId));
    }
  });
  it("serializes simultaneous duplicate approvals into one order", async () => {
    const checkout = await createCheckout("stride-01", "s1-b-10", 1);
    const key = token();
    const results = await Promise.all([
      approveCheckout(
        checkout.id,
        checkout.accessToken,
        checkout.totalCents,
        key,
      ),
      approveCheckout(
        checkout.id,
        checkout.accessToken,
        checkout.totalCents,
        key,
      ),
    ]);
    expect(results.every((r) => r.status === "confirmed")).toBe(true);
    expect(
      await db
        .select()
        .from(s.orders)
        .where(eq(s.orders.sessionId, checkout.id)),
    ).toHaveLength(1);
  });
  it("does not repeat an ambiguous payment before reconciliation", async () => {
    const checkout = await createCheckout("pack-01", "p1-b-os", 1);
    await approveCheckout(
      checkout.id,
      checkout.accessToken,
      checkout.totalCents,
      token(),
      "timeout",
    );
    await expect(
      approveCheckout(
        checkout.id,
        checkout.accessToken,
        checkout.totalCents,
        token(),
      ),
    ).rejects.toThrow(/not available/);
    expect(
      await db
        .select()
        .from(s.paymentTransactions)
        .where(eq(s.paymentTransactions.sessionId, checkout.id)),
    ).toHaveLength(1);
    await reconcileCheckout(checkout.id, checkout.accessToken, "failed");
  });
  it("keeps an interrupted checkout pending without inventory mutation", async () => {
    const [before] = await db
      .select()
      .from(s.inventory)
      .where(eq(s.inventory.variantId, "p1-o-os"));
    const checkout = await createCheckout("pack-01", "p1-o-os", 1);
    expect((await getSession(checkout.id, checkout.accessToken)).status).toBe(
      "pending_approval",
    );
    expect(
      await db
        .select()
        .from(s.orders)
        .where(eq(s.orders.sessionId, checkout.id)),
    ).toHaveLength(0);
    expect(
      (
        await db
          .select()
          .from(s.inventory)
          .where(eq(s.inventory.variantId, "p1-o-os"))
      )[0].quantity,
    ).toBe(before.quantity);
  });
  it("rejects reusing a payment idempotency key for another checkout", async () => {
    const first = await createCheckout("pack-01", "p1-o-os", 1);
    const second = await createCheckout("pack-01", "p1-o-os", 1);
    const key = token();
    await approveCheckout(first.id, first.accessToken, first.totalCents, key);
    await expect(
      approveCheckout(second.id, second.accessToken, second.totalCents, key),
    ).rejects.toThrow(/Idempotency key/);
    expect(
      await db.select().from(s.orders).where(eq(s.orders.sessionId, second.id)),
    ).toHaveLength(0);
  });
  it("rejects browser payment without the private browser proof", async () => {
    const [session] = await db
      .insert(s.checkoutSessions)
      .values({
        accessToken: "browser-test-token",
        browserSecret: "private-proof",
        merchantId: "stillform",
        productId: "desk-01",
        variantId: "d1-b-os",
        quantity: 1,
        totalCents: 9100,
        shippingCents: 500,
        protocol: "browser",
        routeReason: "test",
        executionMode: "local_browser_verified",
      })
      .returning();
    await expect(
      approveCheckout(
        session.id,
        session.accessToken,
        session.totalCents,
        token(),
        "success",
        "wrong-proof",
      ),
    ).rejects.toThrow(/Invalid browser execution proof/);
    expect(
      await db
        .select()
        .from(s.orders)
        .where(eq(s.orders.sessionId, session.id)),
    ).toHaveLength(0);
  });
  it("routes to direct API when WebMCP is disabled", async () => {
    await db
      .update(s.merchantCapabilities)
      .set({ enabled: false })
      .where(eq(s.merchantCapabilities.protocol, "webmcp"));
    try {
      expect((await createCheckout("pack-01", "p1-o-os", 1)).protocol).toBe(
        "direct",
      );
    } finally {
      await db
        .update(s.merchantCapabilities)
        .set({ enabled: true })
        .where(eq(s.merchantCapabilities.protocol, "webmcp"));
    }
  });
  it("falls back before commitment when the UCP adapter fails", async () => {
    const original = checkoutAdapters.ucp.initialize;
    checkoutAdapters.ucp.initialize = async () => {
      throw Error("controlled adapter outage");
    };
    try {
      const checkout = await createCheckout("stride-01", "s1-c-9", 1);
      expect(checkout.protocol).toBe("direct");
      expect(checkout.routeReason).toMatch(/Initial ucp initialization failed/);
    } finally {
      checkoutAdapters.ucp.initialize = original;
    }
  });
});
afterAll(async () => {});
