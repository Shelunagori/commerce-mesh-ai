import { NextResponse } from "next/server";
import { merchants, products } from "@/lib/domain";
export function GET() {
  return NextResponse.json({
    merchants: merchants.map((m) => ({
      ...m,
      products: products.filter((p) => p.merchantId === m.id),
    })),
  });
}
