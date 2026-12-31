import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createCheckout, CheckoutError } from "@/lib/checkout";
import { viewerFor, withViewerCookie } from "@/lib/viewer";
import { products } from "@/lib/domain";
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(req, "checkout", 15)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  try {
    const input = z
      .object({
        productId: z.string(),
        variantId: z.string(),
        quantity: z.number().int().min(1).max(10),
        maxBudgetCents: z.number().int().positive().optional(),
        requestId: z.string().uuid().optional(),
      })
      .parse(await req.json());
    if (products.find((item) => item.id === input.productId)?.merchantId === "stillform" && !(await checkRateLimit(req, "browser_init", 3, 9)))
      return NextResponse.json({ error: "Browser checkout limit reached. Please try later." }, { status: 429 });
    const viewerId = viewerFor(req);
    return withViewerCookie(NextResponse.json(
      await createCheckout(
        input.productId,
        input.variantId,
        input.quantity,
        input.maxBudgetCents,
        input.requestId,
        viewerId,
      ),
    ), req, viewerId);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Checkout failed" },
      { status: error instanceof CheckoutError ? error.status : 400 },
    );
  }
}
