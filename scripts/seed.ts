import { db } from "../db/client";
import * as s from "../db/schema";
import { merchants, products } from "../lib/domain";
async function main() {
  for (const m of merchants) {
    await db
      .insert(s.merchants)
      .values({ id: m.id, name: m.name, description: m.description })
      .onConflictDoUpdate({
        target: s.merchants.id,
        set: { name: m.name, description: m.description },
      });
    for (const protocol of m.capabilities)
      await db
        .insert(s.merchantCapabilities)
        .values({ merchantId: m.id, protocol })
        .onConflictDoNothing();
  }
  for (const p of products) {
    await db
      .insert(s.products)
      .values({
        id: p.id,
        merchantId: p.merchantId,
        name: p.name,
        category: p.category,
        description: p.description,
        priceCents: p.priceCents,
        image: p.image,
      })
      .onConflictDoUpdate({
        target: s.products.id,
        set: {
          priceCents: p.priceCents,
          image: p.image,
          description: p.description,
        },
      });
    for (const v of p.variants) {
      await db
        .insert(s.productVariants)
        .values({ id: v.id, productId: p.id, color: v.color, size: v.size })
        .onConflictDoNothing();
      await db
        .insert(s.inventory)
        .values({ variantId: v.id, quantity: v.inventory })
        .onConflictDoNothing();
    }
  }
  console.log(
    "Seeded",
    merchants.length,
    "merchants and",
    products.length,
    "products",
  );
  process.exit(0);
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
