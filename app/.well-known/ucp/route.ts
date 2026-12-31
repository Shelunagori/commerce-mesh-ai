import { NextResponse } from "next/server";
export function GET() {
  const origin = new URL(
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ).origin;
  return NextResponse.json({
    ucp: {
      version: "2026-01-11",
      services: {
        "dev.ucp.shopping": {
          version: "2026-01-11",
          spec: "https://ucp.dev/2026-01-11/specification/overview/",
          rest: {
            schema: "https://ucp.dev/2026-01-11/services/shopping/openapi.json",
            endpoint: `${origin}/api/ucp`,
          },
        },
      },
      capabilities: [
        {
          name: "dev.ucp.shopping.checkout",
          version: "2026-01-11",
          spec: "https://ucp.dev/2026-01-11/specification/checkout/",
          schema: "https://ucp.dev/2026-01-11/schemas/shopping/checkout.json",
        },
      ],
    },
    business: { name: "Northline Supply" },
  });
}
