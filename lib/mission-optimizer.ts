import { type Offer, type Requirements } from "./domain";
import { offerMeetsRequirements } from "./constraint-validation";
export type MissionSelection = { itemId: string; offer: Offer };
export function optimizeMission(items: { id: string; requirements: Requirements }[], candidates: Record<string, Offer[]>, budgetCents?: number, strategy: "cost" | "fastest" | "match" = "cost") {
  const options = items.map(item => (candidates[item.id] || []).filter(o => offerMeetsRequirements(o, item.requirements) &&
    (!item.requirements.color || o.color.toLowerCase() === item.requirements.color.toLowerCase()) &&
    (!item.requirements.size || o.size === item.requirements.size) &&
    (!item.requirements.maxDeliveryDays || o.deliveryDays <= item.requirements.maxDeliveryDays) &&
    !(o.protocol === "browser" && o.quantity !== 1)).slice(0, 12));
  let best: { selections: MissionSelection[]; totalCents: number; deliveryDays: number; score: number } | null = null;
  const walk = (at: number, selected: MissionSelection[], used: Record<string, number>, cost: number, days: number, score: number) => {
    if (at === items.length) {
      const candidate = { selections: [...selected], totalCents: cost, deliveryDays: days, score };
      if (!best || (strategy === "cost" ? cost < best.totalCents : strategy === "fastest" ? days < best.deliveryDays || days === best.deliveryDays && cost < best.totalCents : score > best.score || score === best.score && cost < best.totalCents)) best = candidate;
      return;
    }
    for (const offer of options[at]) {
      const allocation = used[offer.variantId] || 0;
      const stock = Number((offer as Offer & { available?: number }).available ?? offer.quantity);
      if (allocation + offer.quantity > stock) continue;
      used[offer.variantId] = allocation + offer.quantity;
      selected.push({ itemId: items[at].id, offer });
      walk(at + 1, selected, used, cost + offer.totalCents, Math.max(days, offer.deliveryDays), score + offer.score);
      selected.pop(); used[offer.variantId] = allocation;
    }
  };
  walk(0, [], {}, 0, 0, 0);
  const result = best as { selections: MissionSelection[]; totalCents: number; deliveryDays: number; score: number } | null;
  return { feasible: !!result && (budgetCents == null || result.totalCents <= budgetCents), plan: result,
    explanation: !result ? "No complete plan meets the item, inventory, route, and delivery constraints." : budgetCents != null && result.totalCents > budgetCents ? `Selected plan exceeds budget by $${((result.totalCents - budgetCents) / 100).toFixed(2)}. Edit requirements or raise the budget before approval.` : `Selected ${strategy} strategy across ${items.length} catalog-backed items; all hard constraints passed.` };
}
