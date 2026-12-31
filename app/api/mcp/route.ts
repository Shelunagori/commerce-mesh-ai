import { checkRateLimit } from "@/lib/rate-limit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { merchants, products, fixtureIntent } from "@/lib/domain";
import { searchLiveOffers } from "@/lib/merchant-search";
import { createCheckout, getSession } from "@/lib/checkout";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { eq } from "drizzle-orm";
export const runtime = "nodejs";
const response = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
function server() {
  const mcp = new McpServer({ name: "commercemesh-ai", version: "0.1.0" });
  mcp.registerTool(
    "discover_merchants",
    {
      description:
        "List participating demo merchants and checkout capabilities",
      inputSchema: {},
    },
    async () => {
      const capabilities = await db.select().from(s.merchantCapabilities);
      return response(
        merchants.map((merchant) => ({
          ...merchant,
          capabilities: merchant.capabilities.filter((protocol) =>
            capabilities.some(
              (row) =>
                row.merchantId === merchant.id &&
                row.protocol === protocol &&
                row.enabled,
            ),
          ),
        })),
      );
    },
  );
  mcp.registerTool(
    "search_products",
    {
      description: "Search the controlled demo catalog",
      inputSchema: { query: z.string().min(3).max(500) },
    },
    async ({ query }) => {
      const requirements = fixtureIntent(query);
      return response({
        requirements,
        mode: "deterministic_fixture",
        offers: await searchLiveOffers(requirements),
      });
    },
  );
  mcp.registerTool(
    "get_product_details",
    {
      description: "Get one product from the controlled catalog",
      inputSchema: { productId: z.string() },
    },
    async ({ productId }) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return response(null);
      const [price] = await db
        .select({ priceCents: s.products.priceCents })
        .from(s.products)
        .where(eq(s.products.id, productId));
      if (!price) return response(null);
      const stock = await db.select().from(s.inventory);
      return response({
        ...product,
        priceCents: price.priceCents,
        variants: product.variants.map((variant) => ({
          ...variant,
          inventory:
            stock.find((row) => row.variantId === variant.id)?.quantity || 0,
        })),
      });
    },
  );
  mcp.registerTool(
    "compare_offers",
    {
      description: "Rank verified catalog offers for a shopping request",
      inputSchema: { query: z.string().min(3).max(500) },
    },
    async ({ query }) =>
      response({
        mode: "deterministic_fixture",
        offers: await searchLiveOffers(fixtureIntent(query)),
      }),
  );
  mcp.registerTool(
    "create_checkout",
    {
      description: "Create a sandbox checkout; does not execute payment",
      inputSchema: {
        productId: z.string(),
        variantId: z.string(),
        quantity: z.number().int().min(1).max(10),
      },
    },
    async ({ productId, variantId, quantity }) =>
      response(await createCheckout(productId, variantId, quantity)),
  );
  mcp.registerTool(
    "get_checkout_status",
    {
      description: "Get a checkout status with its private access token",
      inputSchema: { checkoutId: z.string().uuid(), accessToken: z.string() },
    },
    async ({ checkoutId, accessToken }) => {
      const s = await getSession(checkoutId, accessToken);
      return response({
        id: s.id,
        status: s.status,
        totalCents: s.totalCents,
        currency: s.currency,
      });
    },
  );
  mcp.registerTool(
    "get_order_details",
    {
      description:
        "Get a confirmed sandbox order with its checkout access token",
      inputSchema: { orderId: z.string().uuid(), accessToken: z.string() },
    },
    async ({ orderId, accessToken }) => {
      const [order] = await db
        .select()
        .from(s.orders)
        .where(eq(s.orders.id, orderId));
      if (!order) return response(null);
      await getSession(order.sessionId, accessToken);
      return response({
        id: order.id,
        status: order.status,
        merchantId: order.merchantId,
        totalCents: order.totalCents,
        createdAt: order.createdAt,
      });
    },
  );
  return mcp;
}
export async function POST(req: Request) {
  if (!(await checkRateLimit(req, "mcp", 100)))
    return new Response("Rate limit exceeded", { status: 429 });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return new Response("Origin denied", { status: 403 });
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    maxRequestBodySize: 8192,
  });
  const mcp = server();
  await mcp.connect(transport);
  return transport.handleRequest(req);
}
export function GET() {
  return new Response(
    "MCP Streamable HTTP endpoint. Send JSON-RPC POST requests.",
    { status: 405 },
  );
}
