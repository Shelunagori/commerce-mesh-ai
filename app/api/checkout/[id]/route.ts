import { NextRequest, NextResponse } from "next/server";
import { getSession, CheckoutError } from "@/lib/checkout";
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const token = req.headers.get("x-checkout-token") || "";
    const session = await getSession(id, token);
    return NextResponse.json({
      id: session.id,
      status: session.status,
      totalCents: session.totalCents,
      currency: session.currency,
      quantity: session.quantity,
      productId: session.productId,
      variantId: session.variantId,
      protocol: session.protocol,
      routeReason: session.routeReason,
      expiresAt: session.expiresAt,
      requestId: session.requestId,
      routeDecision: session.routeDecision,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: error instanceof CheckoutError ? error.status : 400 },
    );
  }
}
