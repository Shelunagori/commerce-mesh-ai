import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createCheckout } from "@/lib/checkout";
import { products } from "@/lib/domain";
const inputSchema = z.object({
  line_items: z
    .array(
      z.object({
        item: z.object({ id: z.string() }),
        quantity: z.number().int().min(1).max(10),
      }),
    )
    .length(1),
});
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(req, "ucp_checkout", 30)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  try {
    const body = inputSchema.parse(await req.json());
    const line = body.line_items[0];
    const product = products.find(
      (p) =>
        p.merchantId === "northline" &&
        p.variants.some((v) => v.id === line.item.id),
    );
    if (!product)
      return NextResponse.json(
        { error: "Unknown Northline item" },
        { status: 404 },
      );
    const checkout = await createCheckout(
      product.id,
      line.item.id,
      line.quantity,
    );
    return NextResponse.json(
      {
        ucp: {
          version: "2026-01-11",
          status: "success",
          capabilities: [
            { name: "dev.ucp.shopping.checkout", version: "2026-01-11" },
          ],
        },
        id: checkout.id,
        status: "incomplete",
        messages: [
          {
            type: "info",
            code: "sandbox_quote_only",
            content:
              "This demo supports quote creation and status reads; UCP completion is unavailable.",
          },
        ],
        currency: "USD",
        line_items: [
          {
            id: `line-${checkout.id}`,
            item: {
              id: line.item.id,
              title: product.name,
              price:
                (checkout.totalCents - checkout.shippingCents) / line.quantity,
            },
            quantity: line.quantity,
            totals: [
              {
                type: "subtotal",
                amount: checkout.totalCents - checkout.shippingCents,
              },
            ],
          },
        ],
        totals: [
          {
            type: "subtotal",
            amount: checkout.totalCents - checkout.shippingCents,
          },
          { type: "fulfillment", amount: checkout.shippingCents },
          { type: "total", amount: checkout.totalCents },
        ],
        metadata: { demo_access_token: checkout.accessToken },
      },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Invalid checkout" },
      { status: 400 },
    );
  }
}
