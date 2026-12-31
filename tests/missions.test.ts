import { describe, it, expect } from "vitest";
import { optimizeMission } from "../lib/mission-optimizer";
import { searchOffers, type Offer, type Requirements } from "../lib/domain";
const req = (category: Requirements["category"], quantity = 1): Requirements => ({ category, query: category, quantity, preferences: [], color: "black", maxDeliveryDays: 4 });
const shoes = req("running shoes"), bag = req("backpack"), lamp = req("desk lamp");
function candidates(items: { id: string; requirements: Requirements }[]) { return Object.fromEntries(items.map(x => [x.id, searchOffers(x.requirements)])); }
describe("mission optimizer", () => {
  const items = [{ id: "shoes", requirements: shoes }, { id: "bag", requirements: bag }, { id: "lamp", requirements: lamp }];
  it("selects complete catalog-backed combinations within budget", () => { const result = optimizeMission(items, candidates(items), 30000); expect(result.feasible).toBe(true); expect(result.plan?.selections).toHaveLength(3); expect(result.plan!.totalCents).toBeLessThanOrEqual(30000); });
  it("explains an infeasible budget with the lowest complete cost", () => { const result = optimizeMission(items, candidates(items), 10000); expect(result.feasible).toBe(false); expect(result.plan!.totalCents).toBeGreaterThan(10000); expect(result.explanation).toMatch(/exceeds budget/); });
  it("respects inventory allocations for repeated variants", () => { const scarce: Offer = { ...searchOffers(shoes)[0], quantity: 1, available: 1 }; const repeated = [{ id: "one", requirements: shoes }, { id: "two", requirements: shoes }]; expect(optimizeMission(repeated, { one: [scarce], two: [scarce] }).plan).toBeNull(); });
  it("enforces delivery and item constraints", () => { const restricted = [{ id: "lamp", requirements: { ...lamp, maxDeliveryDays: 2 } }]; expect(optimizeMission(restricted, candidates(restricted)).plan).toBeNull(); });
});
