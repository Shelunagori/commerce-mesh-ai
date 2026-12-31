import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { merchants } from "@/lib/domain";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ merchant: string }> },
) {
  const { merchant } = await params;
  const variantId = req.nextUrl.searchParams.get("variantId") || "";
  if (!merchants.some((m) => m.id === merchant) || variantId.length > 100)
    return NextResponse.json(
      { error: "Merchant or variant unavailable" },
      { status: 404 },
    );
  const [row] = await db
    .select({ variantId: s.productVariants.id, quantity: s.inventory.quantity })
    .from(s.productVariants)
    .innerJoin(s.products, eq(s.products.id, s.productVariants.productId))
    .innerJoin(s.inventory, eq(s.inventory.variantId, s.productVariants.id))
    .where(
      and(
        eq(s.products.merchantId, merchant),
        eq(s.productVariants.id, variantId),
      ),
    );
  return row
    ? NextResponse.json(row)
    : NextResponse.json({ error: "Variant unavailable" }, { status: 404 });
}
