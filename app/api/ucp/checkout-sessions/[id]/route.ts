import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/checkout";
import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { eq } from "drizzle-orm";
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const s = await getSession(id, req.headers.get("x-checkout-token") || "");
    if (s.merchantId !== "northline" || s.protocol !== "ucp")
      throw Error("Not a Northline UCP checkout");
    const [product] = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, s.productId));
    const [order] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.sessionId, s.id));
    return NextResponse.json({
      ucp: {
        version: "2026-01-11",
        status: "success",
        capabilities: [
          { name: "dev.ucp.shopping.checkout", version: "2026-01-11" },
        ],
      },
      id: s.id,
      status: s.status === "confirmed" ? "completed" : "incomplete",
      currency: s.currency,
      line_items: [
        {
          id: `line-${s.id}`,
          item: {
            id: s.variantId,
            title: product.name,
            price: (s.totalCents - s.shippingCents) / s.quantity,
          },
          quantity: s.quantity,
          totals: [
            { type: "subtotal", amount: s.totalCents - s.shippingCents },
          ],
        },
      ],
      totals: [
        { type: "subtotal", amount: s.totalCents - s.shippingCents },
        { type: "fulfillment", amount: s.shippingCents },
        { type: "total", amount: s.totalCents },
      ],
      ...(order
        ? { order: { id: order.id } }
        : {
            messages: [
              {
                type: "info",
                code: "sandbox_quote_only",
                content: "UCP completion is unavailable in this demo.",
              },
            ],
          }),
    });
  } catch {
    return NextResponse.json({ error: "Checkout not found" }, { status: 404 });
  }
}
