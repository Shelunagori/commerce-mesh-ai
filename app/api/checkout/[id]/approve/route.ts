import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { approveCheckout, getSession, CheckoutError } from "@/lib/checkout";
import { checkRateLimit } from "@/lib/rate-limit";
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await checkRateLimit(req, "approve", 30)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  try {
    const { id } = await params;
    const token = req.headers.get("x-checkout-token") || "";
    const raw = await req.text();
    if (raw.length > 4096)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const input = z
      .object({
        approvedTotalCents: z.number().int().positive(),
        idempotencyKey: z.string().uuid(),
        simulate: z.enum(["success", "failure", "timeout"]).optional(),
        browserProof: z.string().length(48).optional(),
      })
      .parse(JSON.parse(raw));
    if (input.simulate && input.simulate !== "success" &&
      (!process.env.DEMO_ADMIN_TOKEN || req.headers.get("x-demo-admin-token") !== process.env.DEMO_ADMIN_TOKEN))
      return NextResponse.json({ error: "Failure simulation requires demo administrator authorization" }, { status: 403 });
    const session = await getSession(id, token);
    // Browser Run Free permits one new browser instance every 20 seconds.
    // Quote verification and approval run in separate serverless requests, so
    // the quote's browser cannot safely be kept as an in-memory session here.
    if (session.protocol === "browser" && session.executionMode === "remote_browser_verified" &&
      !input.browserProof && session.status === "pending_approval") {
      const waitSeconds = Math.ceil((session.createdAt.getTime() + 20_000 - Date.now()) / 1000);
      if (waitSeconds > 0)
        return NextResponse.json(
          { error: `Remote browser capacity: approve this quote in ${waitSeconds} seconds. No purchase was attempted.`, retryAfterSeconds: waitSeconds },
          { status: 429, headers: { "Retry-After": String(waitSeconds) } },
        );
    }
    if (session.protocol === "browser" && !input.browserProof && session.status === "pending_approval" && !(await checkRateLimit(req, "browser_purchase", 3, 9)))
      return NextResponse.json({ error: "Browser execution limit reached. Please try later." }, { status: 429 });
    return NextResponse.json(
      await approveCheckout(
        id,
        token,
        input.approvedTotalCents,
        input.idempotencyKey,
        input.simulate,
        input.browserProof,
      ),
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Purchase failed" },
      { status: error instanceof CheckoutError ? error.status : 400 },
    );
  }
}
