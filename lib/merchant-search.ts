import { db } from "@/db/client";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import * as s from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  merchants,
  products,
  rankOffer,
  requirementsSchema,
  type Offer,
  type Requirements,
} from "./domain";
const merchantTool = createTool({
  id: "search-merchant-catalog",
  description: "Return verified offers from one isolated demo merchant catalog",
  inputSchema: z.object({
    merchantId: z.string(),
    requirements: requirementsSchema,
  }),
  execute: async ({ merchantId, requirements: req }) => {
    const merchant = merchants.find((m) => m.id === merchantId);
    if (!merchant) throw new Error("Unknown merchant");
    const capabilities = await db
      .select()
      .from(s.merchantCapabilities)
      .where(eq(s.merchantCapabilities.merchantId, merchant.id));
    const protocol = merchant.capabilities.find((candidate) =>
      capabilities.some((row) => row.protocol === candidate && row.enabled),
    );
    if (!protocol) return [];
    const relevant = products.filter(
      (p) =>
        p.merchantId === merchant.id &&
        (req.category === "product" ||
          p.category.includes(req.category.toLowerCase())),
    );
    const found: Offer[] = [];
    for (const product of relevant) {
      const [price] = await db
        .select({ priceCents: s.products.priceCents })
        .from(s.products)
        .where(eq(s.products.id, product.id));
      if (!price) continue;
      for (const variant of product.variants) {
        const [stock] = await db
          .select({ quantity: s.inventory.quantity })
          .from(s.inventory)
          .where(eq(s.inventory.variantId, variant.id));
        if (!stock || stock.quantity < req.quantity) continue;
        found.push(
          rankOffer(
            {
              id: `${product.id}:${variant.id}`,
              merchantId: merchant.id,
              productId: product.id,
              variantId: variant.id,
              merchantName: merchant.name,
              productName: product.name,
              color: variant.color,
              size: variant.size,
              quantity: req.quantity,
              unitPriceCents: price.priceCents,
              shippingCents: merchant.shippingCents,
              totalCents:
                price.priceCents * req.quantity + merchant.shippingCents,
              deliveryDays: merchant.deliveryDays,
              returnDays: merchant.returnDays,
              protocol,
              image: product.image,
              available: stock.quantity,
            },
            req,
          ),
        );
      }
    }
    return found;
  },
});
export type MerchantExecution = {
  merchantId: string;
  durationMs: number;
  offerCount: number;
  status: "completed" | "timeout" | "error";
  startOffsetMs: number;
  endOffsetMs: number;
};
export async function searchLiveOffers(
  req: Requirements,
  onExecution?: (execution: MerchantExecution) => void,
  onRanking?: (durationMs: number) => void,
): Promise<Offer[]> {
  const groupStarted = performance.now();
  const responses = await Promise.all(
    merchants.map(async (merchant) => {
      const started = performance.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let status: MerchantExecution["status"] = "completed";
      let offers: Offer[] = [];
      try {
        const cutoff = new Promise<Offer[]>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Merchant search timeout")),
            3000,
          );
        });
        const work = merchantTool.execute!({
          merchantId: merchant.id,
          requirements: req,
        }) as Promise<Offer[]>;
        offers = await Promise.race([work, cutoff]);
        return offers;
      } catch (error) {
        status =
          error instanceof Error && error.message === "Merchant search timeout"
            ? "timeout"
            : "error";
        return [];
      } finally {
        if (timer) clearTimeout(timer);
        onExecution?.({
          merchantId: merchant.id,
          durationMs: Math.round(performance.now() - started),
          offerCount: offers.length,
          status,
          startOffsetMs: Math.round(started - groupStarted),
          endOffsetMs: Math.round(performance.now() - groupStarted),
        });
      }
    }),
  );
  const rankingStarted = performance.now();
  const sorted = responses
    .flat()
    .sort((a, b) => b.score - a.score || a.totalCents - b.totalCents);
  onRanking?.(Number((performance.now() - rankingStarted).toFixed(3)));
  return sorted;
}
