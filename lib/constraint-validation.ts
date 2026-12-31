import { products, requirementsSchema, type Requirements, type Offer } from "./domain";

// Only repair constraints whose wording and value are unambiguous. Other text stays
// with the model; a conflicting explicit value stops the request.
export function validateIntent(query: string, extracted: Requirements): Requirements {
  const text = query.toLowerCase();
  const category = /\b(?:running shoes?|shoes?|runners?|sneakers?)\b/.test(text) ? "running shoes"
    : /\bbackpacks?\b/.test(text) ? "backpack"
    : /\b(?:desk )?lamps?\b/.test(text) ? "desk lamp"
    : /\btote bags?\b/.test(text) ? "tote bag" : undefined;
  const colors = [...text.matchAll(/\b(black|olive|clay|silver)\b/g)].map(x => x[1]);
  const size = text.match(/\bsize\s*(\d+(?:\.\d+)?)\b/)?.[1];
  const budgets = [...text.matchAll(/\b(?:budget\s*(?:is|of)?|under|below|less than|max(?:imum)?(?: of)?)\s*\$\s*(\d+(?:\.\d{1,2})?)\b/g)].map(x => Math.round(Number(x[1]) * 100));
  const delivery = text.match(/\b(?:within|in|under)\s+(\d+)\s+days?\b/)?.[1]
    ?? (text.includes("tomorrow") ? "1" : undefined);
  const quantity = text.match(/\b(\d+)\s*(?:pairs?|units?|items?)\b/)?.[1];
  if (new Set(colors).size > 1 || new Set(budgets).size > 1)
    throw new Error("Please clarify the conflicting color or budget requirements before approval.");
  return requirementsSchema.parse({
    ...extracted, query, category: category ?? "product",
    color: colors[0] ?? extracted.color, size: size ?? extracted.size,
    maxBudgetCents: budgets[0] ?? extracted.maxBudgetCents,
    maxDeliveryDays: delivery ? Number(delivery) : extracted.maxDeliveryDays,
    quantity: quantity ? Number(quantity) : extracted.quantity,
  });
}

export function offerMeetsRequirements(offer: Offer, req: Requirements) {
  return req.category !== "product" &&
    products.find(product => product.id === offer.productId)?.category === req.category &&
    (!req.color || offer.color.toLowerCase() === req.color.toLowerCase()) &&
    (!req.size || offer.size === req.size) &&
    offer.quantity === req.quantity &&
    (!req.maxBudgetCents || offer.totalCents <= req.maxBudgetCents) &&
    (!req.maxDeliveryDays || offer.deliveryDays <= req.maxDeliveryDays);
}

export function validateMissionPlan(items: { id: string; requirements: unknown; status?: string }[], selections: { itemId: string; offer: Offer }[], totalCents: number, budgetCents: number | null) {
  if (selections.length !== items.filter(item => item.status !== "confirmed").length ||
      selections.reduce((sum, selection) => sum + selection.offer.totalCents, 0) !== totalCents ||
      (budgetCents != null && totalCents > budgetCents)) throw new Error("Plan no longer meets its requirements. Replan before approval.");
  for (const selection of selections) {
    const item = items.find(candidate => candidate.id === selection.itemId);
    if (!item || !offerMeetsRequirements(selection.offer, validateIntent((item.requirements as Requirements).query, item.requirements as Requirements)))
      throw new Error("Plan no longer meets its requirements. Replan before approval.");
  }
}
