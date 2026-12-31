import { notFound } from "next/navigation";
import { merchants, products } from "@/lib/domain";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import Storefront from "./storefront";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
}: {
  params: Promise<{ merchant: string }>;
}) {
  const { merchant: id } = await params;
  const merchant = merchants.find((m) => m.id === id);
  if (!merchant) notFound();
  const stock = await db.select().from(s.inventory);
  const prices = await db
    .select({ id: s.products.id, priceCents: s.products.priceCents })
    .from(s.products);
  const live = products
    .filter((p) => p.merchantId === id)
    .map((p) => ({
      ...p,
      priceCents:
        prices.find((row) => row.id === p.id)?.priceCents || p.priceCents,
      variants: p.variants.map((v) => ({
        ...v,
        inventory: stock.find((row) => row.variantId === v.id)?.quantity || 0,
      })),
    }));
  return <Storefront merchant={merchant} products={live} />;
}
