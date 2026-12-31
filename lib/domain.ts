import { z } from "zod";
export const requirementsSchema = z.object({
  category: z.enum(["running shoes", "backpack", "desk lamp", "tote bag", "product"]),
  query: z.string().min(1),
  color: z.string().optional(),
  size: z.string().optional(),
  maxBudgetCents: z.number().int().positive().optional(),
  maxDeliveryDays: z.number().int().positive().optional(),
  quantity: z.number().int().min(1).max(10).default(1),
  preferences: z.array(z.string()).default([]),
});
export type Requirements = z.infer<typeof requirementsSchema>;
export const protocolSchema = z.enum(["ucp", "webmcp", "browser", "direct"]);
export type Protocol = z.infer<typeof protocolSchema>;
export type Merchant = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  accent: string;
  capabilities: Protocol[];
  deliveryDays: number;
  shippingCents: number;
  returnDays: number;
};
export type Product = {
  id: string;
  merchantId: string;
  name: string;
  category: string;
  description: string;
  priceCents: number;
  image: string;
  tags: string[];
  variants: { id: string; color: string; size: string; inventory: number }[];
};
export type Offer = {
  id: string;
  merchantId: string;
  productId: string;
  variantId: string;
  merchantName: string;
  productName: string;
  color: string;
  size: string;
  quantity: number;
  unitPriceCents: number;
  shippingCents: number;
  totalCents: number;
  deliveryDays: number;
  returnDays: number;
  protocol: Protocol;
  score: number;
  reasons: string[];
  image: string;
  available?: number;
};
export const merchants: Merchant[] = [
  {
    id: "northline",
    name: "Northline Supply",
    tagline: "Made for the miles ahead.",
    description: "Purposeful footwear and everyday performance essentials.",
    accent: "#005d62",
    capabilities: ["ucp", "direct"],
    deliveryDays: 2,
    shippingCents: 800,
    returnDays: 30,
  },
  {
    id: "fieldwork",
    name: "Fieldwork Goods",
    tagline: "Good gear, farther afield.",
    description:
      "Reliable outdoor and travel equipment for changing conditions.",
    accent: "#9d5d35",
    capabilities: ["webmcp", "direct"],
    deliveryDays: 3,
    shippingCents: 600,
    returnDays: 45,
  },
  {
    id: "stillform",
    name: "Stillform Studio",
    tagline: "A quieter kind of utility.",
    description: "Considered objects for work, home and the spaces between.",
    accent: "#555879",
    capabilities: ["browser"],
    deliveryDays: 4,
    shippingCents: 500,
    returnDays: 21,
  },
];
export const products: Product[] = [
  {
    id: "stride-01",
    merchantId: "northline",
    name: "Stride One Runner",
    category: "running shoes",
    description: "Cushioned daily runner with a breathable knit upper.",
    priceCents: 9800,
    image: "/products/stride-one.png",
    tags: ["comfortable", "running", "lightweight"],
    variants: [
      { id: "s1-b-9", color: "Black", size: "9", inventory: 12 },
      { id: "s1-b-10", color: "Black", size: "10", inventory: 4 },
      { id: "s1-c-9", color: "Clay", size: "9", inventory: 8 },
    ],
  },
  {
    id: "tempo-02",
    merchantId: "northline",
    name: "Tempo Trail Runner",
    category: "running shoes",
    description: "Grippy trail sole and stable heel for mixed terrain.",
    priceCents: 11500,
    image: "/products/tempo-trail.png",
    tags: ["trail", "running", "supportive"],
    variants: [
      { id: "t2-b-9", color: "Black", size: "9", inventory: 5 },
      { id: "t2-b-10", color: "Black", size: "10", inventory: 3 },
    ],
  },
  {
    id: "ridge-03",
    merchantId: "fieldwork",
    name: "Ridge Pace Sneaker",
    category: "running shoes",
    description: "Flexible everyday shoe with a soft, responsive midsole.",
    priceCents: 8900,
    image: "/products/ridge-pace.png",
    tags: ["comfortable", "running", "travel"],
    variants: [
      { id: "r3-b-9", color: "Black", size: "9", inventory: 7 },
      { id: "r3-o-9", color: "Olive", size: "9", inventory: 9 },
    ],
  },
  {
    id: "pack-01",
    merchantId: "fieldwork",
    name: "Waymark Daypack",
    category: "backpack",
    description: "18 liter weather resistant pack for the daily route.",
    priceCents: 7400,
    image: "/products/waymark-pack.png",
    tags: ["travel", "outdoor", "lightweight"],
    variants: [
      { id: "p1-b-os", color: "Black", size: "One size", inventory: 13 },
      { id: "p1-o-os", color: "Olive", size: "One size", inventory: 6 },
    ],
  },
  {
    id: "desk-01",
    merchantId: "stillform",
    name: "Arc Desk Lamp",
    category: "desk lamp",
    description: "Warm, adjustable light in a compact metal silhouette.",
    priceCents: 8600,
    image: "/products/arc-lamp.png",
    tags: ["desk", "home", "lighting"],
    variants: [
      { id: "d1-b-os", color: "Black", size: "One size", inventory: 10 },
      { id: "d1-s-os", color: "Silver", size: "One size", inventory: 4 },
    ],
  },
  {
    id: "carry-02",
    merchantId: "stillform",
    name: "Fold Carry Tote",
    category: "tote bag",
    description: "Structured canvas carryall with secure interior pocket.",
    priceCents: 4200,
    image: "/products/fold-tote.png",
    tags: ["travel", "everyday", "bag"],
    variants: [
      { id: "c2-b-os", color: "Black", size: "One size", inventory: 16 },
    ],
  },
];
export const formatMoney = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
export function fixtureIntent(input: string): Requirements {
  const t = input.toLowerCase();
  const budget = t.match(
    /(?:under|below|less than|max(?:imum)?(?: of)?)\s*\$?\s*(\d+)/,
  );
  const days = t.match(/(?:within|in|under)\s*(\d+)\s*days?/);
  const size = t.match(/size\s*(\d+(?:\.\d+)?)/);
  const quantity = t.match(/(?:^|\s)(\d+)\s*(?:pairs?|units?|items?)/);
  const category =
    ["running shoes", "backpack", "desk lamp", "tote bag"].find((x) =>
      t.includes(x),
    ) ||
    (t.includes("sneaker")
      ? "running shoes"
      : t.includes("bag")
        ? "backpack"
        : "product");
  return requirementsSchema.parse({
    category,
    query: input,
    color: ["black", "olive", "clay", "silver"].find((x) => t.includes(x)),
    size: size?.[1],
    maxBudgetCents: budget ? Number(budget[1]) * 100 : undefined,
    maxDeliveryDays: days ? Number(days[1]) : undefined,
    quantity: quantity ? Number(quantity[1]) : 1,
    preferences: [
      "comfortable",
      "lightweight",
      "travel",
      "trail",
      "supportive",
    ].filter((x) => t.includes(x)),
  });
}
export function rankOffer(
  base: Omit<Offer, "score" | "reasons">,
  req: Requirements,
): Offer {
  let score = 100;
  const reasons: string[] = [];
  if (req.color) {
    const match = base.color.toLowerCase() === req.color.toLowerCase();
    score += match ? 0 : -25;
    reasons.push(match ? "Requested color" : "Alternative color");
  }
  if (req.size) {
    const match = base.size === req.size;
    score += match ? 0 : -35;
    reasons.push(match ? "Requested size" : "Alternative size");
  }
  if (req.maxBudgetCents) {
    const match = base.totalCents <= req.maxBudgetCents;
    score += match ? 0 : -40;
    reasons.push(match ? "Within budget" : "Over budget");
  }
  if (req.maxDeliveryDays) {
    const match = base.deliveryDays <= req.maxDeliveryDays;
    score += match ? 0 : -20;
    reasons.push(match ? "Arrives on time" : "Later than requested");
  }
  const matched = req.preferences.filter((preference) =>
    products.find((p) => p.id === base.productId)?.tags.includes(preference),
  );
  score += matched.length * 6;
  if (matched.length) reasons.push(`Matches ${matched.join(", ")}`);
  score += Math.max(0, (7 - base.deliveryDays) * 3);
  if (req.maxBudgetCents && base.totalCents <= req.maxBudgetCents)
    score += Math.min(
      12,
      Math.floor((req.maxBudgetCents - base.totalCents) / 500),
    );
  score += Math.max(0, Math.round((base.returnDays - 20) / 5));
  return { ...base, score, reasons };
}
export function searchOffers(req: Requirements): Offer[] {
  if (req.category === "product") return [];
  const result: Offer[] = [];
  for (const product of products) {
    if (
      !product.category.includes(req.category.toLowerCase())
    )
      continue;
    const merchant = merchants.find((m) => m.id === product.merchantId)!;
    for (const variant of product.variants) {
      if (variant.inventory < req.quantity) continue;
      const base = {
        id: `${product.id}:${variant.id}`,
        merchantId: merchant.id,
        productId: product.id,
        variantId: variant.id,
        merchantName: merchant.name,
        productName: product.name,
        color: variant.color,
        size: variant.size,
        quantity: req.quantity,
        unitPriceCents: product.priceCents,
        shippingCents: merchant.shippingCents,
        totalCents: product.priceCents * req.quantity + merchant.shippingCents,
        deliveryDays: merchant.deliveryDays,
        returnDays: merchant.returnDays,
        protocol: merchant.capabilities[0],
        image: product.image,
      };
      result.push(rankOffer(base, req));
    }
  }
  return result.sort(
    (a, b) => b.score - a.score || a.totalCents - b.totalCents,
  );
}
export function routeFor(
  merchant: Merchant,
  available: Protocol[] = merchant.capabilities,
) {
  const protocol = (["ucp", "webmcp", "direct", "browser"] as Protocol[]).find(
    (p) => merchant.capabilities.includes(p) && available.includes(p),
  );
  if (!protocol) throw new Error("No available checkout route");
  return {
    protocol,
    reason: `${protocol.toUpperCase()} is the highest priority available capability for ${merchant.name}.`,
  };
}
