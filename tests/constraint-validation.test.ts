import { expect, it } from "vitest";
import { validateIntent, validateMissionPlan } from "../lib/constraint-validation";
import { searchOffers, type Requirements } from "../lib/domain";

const base: Requirements = { category: "product", query: "", quantity: 1, preferences: [] };

it("repairs a category-only model response from explicit requirements", () => {
  const req = validateIntent("Comfortable black running shoes in size 9, under $120, within 3 days", base);
  expect(req).toMatchObject({ category: "running shoes", color: "black", size: "9", maxBudgetCents: 12000, maxDeliveryDays: 3 });
  expect(searchOffers(req).filter(offer => offer.color.toLowerCase() === req.color && offer.size === req.size && offer.totalCents <= req.maxBudgetCents! && offer.deliveryDays <= req.maxDeliveryDays!)).toHaveLength(2);
});

it("keeps unsupported products out of the catalog", () => {
  const req = validateIntent("I need a refrigerator under $50 delivered tomorrow", { ...base, category: "running shoes" });
  expect(req.category).toBe("product");
  expect(searchOffers(req)).toEqual([]);
});

it("rejects a plan that loses a persisted size or color", () => {
  const req = validateIntent("black running shoes size 10", base);
  const wrong = searchOffers({ ...req, size: undefined })[0];
  expect(() => validateMissionPlan([{ id: "shoe", requirements: req }], [{ itemId: "shoe", offer: wrong }], wrong.totalCents, null)).toThrow();
});
