import { eq } from "drizzle-orm";
import { chromium } from "playwright-core";
import { existsSync } from "fs";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import type { Merchant, Product, Protocol } from "./domain";
import { formatMoney } from "./domain";
export type AdapterQuote = {
  unitPriceCents: number;
  available: number;
  executionMode: string;
  timings?: Record<string, number>;
};
export interface CheckoutAdapter {
  protocol: Protocol;
  discover(merchant: Merchant): boolean;
  initialize(
    merchant: Merchant,
    product: Product,
    variantId: string,
  ): Promise<AdapterQuote>;
}
async function catalogQuote(
  product: Product,
  variantId: string,
): Promise<Omit<AdapterQuote, "executionMode">> {
  const [stored] = await db
    .select({ priceCents: s.products.priceCents })
    .from(s.products)
    .where(eq(s.products.id, product.id));
  const [stock] = await db
    .select({ quantity: s.inventory.quantity })
    .from(s.inventory)
    .where(eq(s.inventory.variantId, variantId));
  if (!stored || !stock || !product.variants.some((v) => v.id === variantId))
    throw new Error("Product or variant unavailable");
  return { unitPriceCents: stored.priceCents, available: stock.quantity };
}
const ucp: CheckoutAdapter = {
  protocol: "ucp",
  discover: (merchant) =>
    merchant.id === "northline" && merchant.capabilities.includes("ucp"),
  initialize: async (_merchant, product, variantId) => ({
    ...(await catalogQuote(product, variantId)),
    executionMode: "local_ucp_subset",
  }),
};
const webmcp: CheckoutAdapter = {
  protocol: "webmcp",
  discover: (merchant) => merchant.capabilities.includes("webmcp"),
  initialize: async (_merchant, product, variantId) => ({
    ...(await catalogQuote(product, variantId)),
    executionMode: "http_compatibility",
  }),
};
const direct: CheckoutAdapter = {
  protocol: "direct",
  discover: (merchant) => merchant.capabilities.includes("direct"),
  initialize: async (_merchant, product, variantId) => ({
    ...(await catalogQuote(product, variantId)),
    executionMode: "direct_api",
  }),
};
const browser: CheckoutAdapter = {
  protocol: "browser",
  discover: (merchant) =>
    merchant.id === "stillform" && merchant.capabilities.includes("browser"),
  initialize: async (merchant, product, variantId) => {
    const started = performance.now();
    const quote = await catalogQuote(product, variantId);
    const catalogVerifiedAt = performance.now();
    const origin = new URL(
      process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
    ).origin;
    const remote = !isLocalOrigin(origin) ? browserRunEndpoint() : undefined;
    const local =
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
      (existsSync(chromium.executablePath())
        ? chromium.executablePath()
        : undefined);
    if (!remote && !local) throw new Error("Browser checkout unavailable");
    try {
      const connection = remote
        ? await chromium.connectOverCDP(remote, {
            timeout: 15000,
            headers: {
              Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN || ""}`,
            },
          })
        : await chromium.launch({
            executablePath: local,
            headless: true,
            timeout: 15000,
          });
      const browserReadyAt = performance.now();
      try {
        const page = await connection.newPage();
        try {
          await page.route("**/*", (route) => {
            const url = route.request().url();
            if (url.startsWith("data:") || new URL(url).origin === origin)
              return route.continue();
            return route.abort();
          });
          await page.goto(`${origin}/store/${merchant.id}`, {
            waitUntil: "domcontentloaded",
            timeout: 15000,
          });
          if (new URL(page.url()).origin !== origin)
            throw new Error("Browser navigated outside approved origin");
          const card = page
            .locator(".product-card")
            .filter({ hasText: product.name });
          await card.locator("select").selectOption(variantId);
          const productDiscoveredAt = performance.now();
          await card.getByRole("button", { name: "Add to cart" }).click();
          await page
            .locator("aside")
            .getByText(product.name, { exact: true })
            .waitFor({ timeout: 5000 });
          const cartReadyAt = performance.now();
          return {
            ...quote,
            executionMode: remote
              ? "remote_browser_verified"
              : "local_browser_verified",
            timings: {
              catalogVerificationMs: Math.round(catalogVerifiedAt - started),
              browserInitializationMs: Math.round(
                browserReadyAt - catalogVerifiedAt,
              ),
              productDiscoveryMs: Math.round(
                productDiscoveredAt - browserReadyAt,
              ),
              cartInteractionMs: Math.round(cartReadyAt - productDiscoveredAt),
            },
          };
        } finally {
          await page.close();
        }
      } finally {
        await connection.close();
      }
    } catch {
      throw new Error(
        "Browser checkout verification failed before session creation",
      );
    }
  },
};
function isLocalOrigin(origin: string) {
  const host = new URL(origin).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}
function browserRunEndpoint() {
  const configured = process.env.CLOUDFLARE_BROWSER_CDP_URL;
  if (!configured) return undefined;
  const url = new URL(configured);
  if (
    url.protocol !== "wss:" ||
    url.hostname !== "api.cloudflare.com" ||
    !url.pathname.includes("/browser-run/devtools/browser")
  )
    throw new Error(
      "Remote browser endpoint is outside the approved Cloudflare origin",
    );
  return configured;
}
export async function executeBrowserPurchase(
  session: {
    id: string;
    accessToken: string;
    browserSecret: string | null;
    merchantId: string;
    productId: string;
    variantId: string;
    totalCents: number;
    quantity: number;
  },
  idempotencyKey: string,
) {
  const started = performance.now();
  const origin = new URL(
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ).origin;
  const remote = !isLocalOrigin(origin) ? browserRunEndpoint() : undefined;
  const local =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync(chromium.executablePath())
      ? chromium.executablePath()
      : undefined);
  if (!remote && !local)
    throw new Error("No browser is configured for browser checkout");
  if (!session.browserSecret)
    throw new Error("Browser checkout proof is unavailable");
  const product = await db
    .select()
    .from(s.products)
    .where(eq(s.products.id, session.productId))
    .then((rows) => rows[0]);
  if (!product || product.merchantId !== session.merchantId)
    throw new Error("Merchant product mismatch");
  const connection = remote
    ? await chromium.connectOverCDP(remote, {
        timeout: 15000,
        headers: {
          Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN || ""}`,
        },
      })
    : await chromium.launch({
        executablePath: local,
        headless: true,
        timeout: 15000,
      });
  const browserReadyAt = performance.now();
  try {
    const page = await connection.newPage();
    try {
      page.setDefaultTimeout(10000);
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith("data:") || new URL(url).origin === origin)
          return route.continue();
        return route.abort();
      });
      await page.addInitScript(
        ({ id, accessToken, browserSecret, totalCents, idempotencyKey }) => {
          sessionStorage.setItem(
            "commerce_browser_approval",
            JSON.stringify({
              id,
              accessToken,
              browserSecret,
              totalCents,
              idempotencyKey,
            }),
          );
        },
        {
          id: session.id,
          accessToken: session.accessToken,
          browserSecret: session.browserSecret,
          totalCents: session.totalCents,
          idempotencyKey,
        },
      );
      await page.goto(`${origin}/store/${session.merchantId}`, {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      if (new URL(page.url()).origin !== origin)
        throw new Error("Browser navigated outside approved origin");
      const card = page
        .locator(".product-card")
        .filter({ hasText: product.name });
      await card.locator("select").selectOption(session.variantId);
      const productDiscoveredAt = performance.now();
      await card.getByRole("button", { name: "Add to cart" }).click();
      await page
        .locator("aside")
        .getByText(product.name, { exact: true })
        .waitFor();
      const cartReadyAt = performance.now();
      await page
        .getByRole("button", { name: "Create sandbox checkout" })
        .click();
      await page.getByText("Final quote", { exact: true }).waitFor();
      await page
        .locator("aside")
        .getByText(formatMoney(session.totalCents), { exact: true })
        .last()
        .waitFor();
      const quoteReadyAt = performance.now();
      await page
        .getByRole("button", { name: "Explicitly approve sandbox purchase" })
        .click();
      await page.getByText(/Sandbox order confirmed/).waitFor();
      const confirmedAt = performance.now();
      return {
        mode: remote ? "remote_browser_checkout" : "local_browser_checkout",
        timings: {
          browserInitializationMs: Math.round(browserReadyAt - started),
          productDiscoveryMs: Math.round(productDiscoveredAt - browserReadyAt),
          cartInteractionMs: Math.round(cartReadyAt - productDiscoveredAt),
          checkoutAndQuoteMs: Math.round(quoteReadyAt - cartReadyAt),
          paymentAndConfirmationMs: Math.round(confirmedAt - quoteReadyAt),
        },
      };
    } finally {
      await page.close();
    }
  } finally {
    await connection.close();
  }
}
export const checkoutAdapters: Record<Protocol, CheckoutAdapter> = {
  ucp,
  webmcp,
  direct,
  browser,
};
