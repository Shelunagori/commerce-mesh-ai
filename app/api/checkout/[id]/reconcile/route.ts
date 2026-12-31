import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { reconcileCheckout, CheckoutError } from "@/lib/checkout";
import { timingSafeEqual } from "node:crypto";
import { checkRateLimit } from "@/lib/rate-limit";
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await checkRateLimit(req, "reconcile", 10)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  const configured = process.env.DEMO_ADMIN_TOKEN;
  const provided = req.headers.get("x-demo-admin-token") || "";
  if (
    !configured ||
    configured.length !== provided.length ||
    !timingSafeEqual(Buffer.from(configured), Buffer.from(provided))
  )
    return NextResponse.json(
      { error: "Admin authorization required" },
      { status: 403 },
    );
  try {
    const { id } = await params;
    const raw = await req.text();
    if (raw.length > 2048)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const { outcome } = z
      .object({ outcome: z.enum(["succeeded", "failed"]) })
      .parse(JSON.parse(raw));
    return NextResponse.json(
      await reconcileCheckout(
        id,
        req.headers.get("x-checkout-token") || "",
        outcome,
      ),
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Reconciliation failed",
      },
      { status: error instanceof CheckoutError ? error.status : 400 },
    );
  }
}
