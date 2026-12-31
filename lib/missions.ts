import { z } from "zod";
import { type Offer, type Requirements } from "./domain";
import { extractIntent } from "./ai";
import { searchLiveOffers, type MerchantExecution } from "./merchant-search";
export { optimizeMission } from "./mission-optimizer";

export const missionInput = z.object({ query: z.string().trim().min(12).max(800), strategy: z.enum(["cost", "fastest", "match"]).default("cost") });
export async function extractMission(query: string) {
  // Clause boundaries keep the existing provider's validated single-item extraction intact.
  const clauses = query.split(/\s*(?:,?\s+and\s+|;|,(?=\s*(?:a |an |the |\d+ )))\s*/i).filter(x => /shoes?|sneakers?|backpack|lamp|tote/i.test(x));
  if (!clauses.length) throw new Error("Specify at least one supported catalog item.");
  if (clauses.length > 5) throw new Error("A mission supports at most five items.");
  const budget = query.match(/(?:budget\s*(?:is|of)?|under|below|maximum)\s*\$\s*(\d+(?:\.\d{1,2})?)/i);
  const days = query.match(/(?:within|in)\s+(\d+)\s+days?/i);
  const globalColor = query.match(/\b(?:all|everything)\s+(?:in\s+)?(black|olive|clay|silver)\b/i)?.[1];
  const intent = await Promise.all(clauses.map(clause => extractIntent(clause)));
  const items = intent.map((x, i) => ({ ...x.requirements, query: clauses[i], color: x.requirements.color || globalColor?.toLowerCase(), maxBudgetCents: undefined, maxDeliveryDays: x.requirements.maxDeliveryDays || (days ? Number(days[1]) : undefined) }));
  return { items, budgetCents: budget ? Math.round(Number(budget[1]) * 100) : undefined, currency: "USD", providers: intent.map(x => ({ provider: x.provider, tokens: x.tokens, mode: x.mode })) };
}
export async function discoverMission(items: { id: string; requirements: Requirements }[]) {
  const executions: MerchantExecution[] = [];
  const entries = await Promise.all(items.map(async item => [item.id, await searchLiveOffers(item.requirements, e => executions.push(e))] as const));
  return { candidates: Object.fromEntries(entries) as Record<string, Offer[]>, executions };
}
