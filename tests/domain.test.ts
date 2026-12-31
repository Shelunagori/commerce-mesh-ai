import { describe, it, expect } from "vitest";
import {
  fixtureIntent,
  merchants,
  products,
  routeFor,
  searchOffers,
} from "../lib/domain";
describe("buyer and marketplace", () => {
  it("extracts a structured request", () => {
    const r = fixtureIntent(
      "Find comfortable black running shoes in size 9, under $120, within 3 days",
    );
    expect(r).toMatchObject({
      category: "running shoes",
      color: "black",
      size: "9",
      maxBudgetCents: 12000,
      maxDeliveryDays: 3,
      quantity: 1,
    });
  });
  it("uses only catalog prices and available variants", () => {
    const offers = searchOffers(
      fixtureIntent("black running shoes size 9 under $120"),
    );
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) {
      const p = products.find((p) => p.id === o.productId)!;
      const v = p.variants.find((v) => v.id === o.variantId)!;
      const m = merchants.find((m) => m.id === o.merchantId)!;
      expect(v.inventory).toBeGreaterThanOrEqual(o.quantity);
      expect(o.totalCents).toBe(p.priceCents * o.quantity + m.shippingCents);
      expect(p.merchantId).toBe(m.id);
    }
  });
  it("ranks exact variant before alternatives", () => {
    const offers = searchOffers(
      fixtureIntent("black running shoes size 9 under $120"),
    );
    expect(offers[0].color).toBe("Black");
    expect(offers[0].size).toBe("9");
  });
  it("chooses a supported route", () => {
    expect(routeFor(merchants[0]).protocol).toBe("ucp");
    expect(routeFor(merchants[2]).protocol).toBe("browser");
    expect(() => routeFor(merchants[0], ["browser"])).toThrow();
  });
});
