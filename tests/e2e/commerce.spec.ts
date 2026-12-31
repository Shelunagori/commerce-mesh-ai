import { test, expect } from "playwright/test";
import { writeFile } from "node:fs/promises";
test("shopping search and sandbox approval", async ({ page }) => {
  await page.goto("/workspace");
  await page
    .getByRole("button", { name: /Comfortable black running shoes/ })
    .click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".offer img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: "test-results/screenshots/desktop-offers.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  await expect(page.getByRole("dialog", { name: "Review your purchase" })).toBeVisible();
  await expect(page.getByText("Final total · USD")).toBeVisible();
  await page
    .getByRole("button", { name: /Explicitly approve sandbox purchase/ })
    .click();
  await expect(page.getByRole("dialog", { name: "Order confirmed" })).toBeVisible();
  const confirmation = await page.locator(".checkout-drawer .confirmation").boundingBox();
  const footer = await page.locator(".checkout-drawer .drawer-footer").boundingBox();
  expect(confirmation && footer && confirmation.y + confirmation.height <= footer.y).toBe(true);
  await expect(page.getByRole("link", { name: "View transaction" })).toBeVisible();
});
test("controlled traditional storefront cart and checkout", async ({
  page,
}) => {
  await page.goto("/store/stillform");
  await expect(page.getByText("Stillform Studio")).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await page.getByRole("button", { name: "Create sandbox checkout" }).click();
  await expect(page.getByText(/Checkout [a-f0-9]+ created/)).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByText("local browser verified")).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/desktop-storefront.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Explicitly approve sandbox purchase" })
    .click();
  await expect(page.getByText(/Sandbox order confirmed/)).toBeVisible();
});
test("mobile workspace is usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/workspace");
  await expect(
    page.getByRole("link", { name: "Shopping workspace" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/mobile-workspace.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: /Comfortable black running shoes/ })
    .click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".offer img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: "test-results/screenshots/mobile-offers.png",
    fullPage: true,
  });
});
test("only the selected offer shows quote progress and repeated clicks do not create concurrent checkouts", async ({ page }) => {
  await page.goto("/workspace");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/checkout", async (route) => { requests++; await pending; await route.continue(); });
  const buttons = page.getByRole("button", { name: /Select offer for/ });
  await buttons.first().click();
  await expect(page.getByRole("dialog", { name: "Review your purchase" })).toBeVisible();
  await expect(page.getByText("Preparing verified checkout")).toBeVisible();
  await expect(buttons.first()).toContainText("Preparing quote");
  await expect(buttons.nth(1)).not.toContainText("Preparing quote");
  await buttons.first().dispatchEvent("click");
  await buttons.nth(1).dispatchEvent("click");
  expect(requests).toBe(1);
  release();
  await expect(page.getByRole("button", { name: /Explicitly approve sandbox purchase/ })).toBeVisible();
  await expect(buttons.first()).toContainText("Selected offer");
  await expect(buttons.nth(1)).toContainText("Select offer");
});
test("checkout initialization error offers retry and only the selected offer is highlighted", async ({ page }) => {
  await page.goto("/workspace");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  let attempts = 0;
  await page.route("**/api/checkout", async (route) => { attempts++; if (attempts === 1) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Route temporarily unavailable" }) }); else await route.continue(); });
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  await expect(page.locator(".checkout-drawer [role=alert]")).toContainText("Route temporarily unavailable");
  await expect(page.locator(".offer-selected")).toHaveCount(1);
  await page.getByRole("button", { name: "Retry checkout" }).click();
  await expect(page.getByRole("button", { name: /Explicitly approve sandbox purchase/ })).toBeVisible();
  expect(attempts).toBe(2);
});
test("mobile checkout uses a full-screen sheet and can be closed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/workspace");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  const drawer = page.getByRole("dialog", { name: "Review your purchase" });
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box?.width).toBe(390);
  await page.screenshot({ path: "test-results/screenshots/mobile-checkout-sheet.png" });
  await page.getByRole("button", { name: "Close checkout" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(drawer.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer).not.toBeVisible();
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  await expect(drawer).toBeVisible();
  await page.getByRole("button", { name: "Close checkout" }).click();
  await expect(drawer).not.toBeVisible();
});
test("alternative variant requires explicit acceptance of changed size", async ({ page }) => {
  await page.goto("/workspace");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await page.getByRole("button", { name: /Select offer for Stride One Runner, Black, size 10/ }).click();
  const drawer = page.getByRole("dialog", { name: "Review your purchase" });
  await expect(drawer.getByText(/Size: requested 9, offered 10/)).toBeVisible();
  const prepare = drawer.getByRole("button", { name: /Accept changes and prepare checkout/ });
  await expect(prepare).toBeDisabled();
  await drawer.getByRole("checkbox", { name: /I accept these revised constraints/ }).check();
  await prepare.click();
  await expect(drawer.getByRole("button", { name: /Explicitly approve sandbox purchase/ })).toBeVisible();
});
test("light theme is default and dark theme toggle persists", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/workspace");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  await expect(page.getByRole("dialog", { name: "Review your purchase" })).toBeVisible();
  await page.screenshot({ path: "test-results/screenshots/audit-dark-checkout.png" });
  await page.getByRole("button", { name: "Close checkout" }).click();
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
test("desktop overview screenshot", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /One commerce gateway/ })).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/desktop-overview.png",
    fullPage: true,
  });
});
test("anonymous visitor cannot read or reuse another visitor's shopping records", async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const page = await first.newPage();
    await page.goto("/workspace");
    const response = await first.request.post("/api/search", { data: { query: "Black running shoes size 9 under $120" } });
    expect(response.ok()).toBe(true);
    const search = await response.json();
    const offer = search.offers.find((item: { merchantId: string }) => item.merchantId === "northline");
    const checkoutResponse = await first.request.post("/api/checkout", { data: { productId: offer.productId, variantId: offer.variantId, quantity: 1, requestId: search.requestId } });
    expect(checkoutResponse.ok()).toBe(true);
    const checkout = await checkoutResponse.json();
    const ownTransactions = await (await first.request.get("/api/transactions")).json();
    expect(ownTransactions.sessions.some((item: { id: string }) => item.id === checkout.id)).toBe(true);
    const foreignTransactions = await (await second.request.get("/api/transactions")).json();
    expect(foreignTransactions.sessions).toHaveLength(0);
    const foreignTrace = await second.request.get(`/api/traces?request=${search.requestId}`);
    expect(foreignTrace.status()).toBe(404);
    const foreignCheckout = await second.request.post("/api/checkout", { data: { productId: offer.productId, variantId: offer.variantId, quantity: 1, requestId: search.requestId } });
    expect(foreignCheckout.status()).toBe(404);
    const trace = await (await first.request.get(`/api/traces?request=${search.requestId}`)).json();
    const stages = trace.logs.sort((a: { sequence: number }, b: { sequence: number }) => a.sequence - b.sequence).map((item: { stage: string }) => item.stage);
    expect(stages.indexOf("intent_extracted")).toBeLessThan(stages.indexOf("merchant_search_started"));
    expect(stages.indexOf("merchant_search_started")).toBeLessThan(stages.indexOf("merchant_offers_ranked"));
  } finally { await first.close(); await second.close(); }
});

test("canceling a search ignores its late response and permits a new request", async ({ page }) => {
  await page.goto("/workspace");
  let releaseFirst!: () => void;
  const firstPending = new Promise<void>((resolve) => { releaseFirst = resolve; });
  let requests = 0;
  await page.route("**/api/search", async (route) => {
    requests++;
    if (requests === 1) {
      await firstPending;
      try {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ requestId: "stale-result", offers: [] }) });
      } catch { /* The canceled request may already be closed by Chromium. */ }
    } else await route.continue();
  });
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByRole("button", { name: "Cancel search" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel search" }).click();
  await expect(page.locator(".workspace-page .alert")).toContainText("Search canceled");
  await page.getByRole("textbox", { name: "Shopping request" }).fill("Black backpack under $100, within 3 days");
  await page.getByRole("button", { name: /Find offers/ }).click();
  releaseFirst();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await expect(page.getByText("stale-result")).toHaveCount(0);
  expect(requests).toBe(2);
});

test("evaluation spot checks reject unauthenticated execution", async ({ request }) => {
  const response = await request.post("/api/evaluate");
  expect(response.status()).toBe(403);
  expect((await response.json()).error).toMatch(/Operator authorization required/);
});

test("MCP and UCP local protocol surfaces", async ({ request }) => {
  const init = await request.post("/api/mcp", {
    headers: { accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "playwright", version: "1" },
      },
    },
  });
  expect(init.ok()).toBeTruthy();
  expect((await init.json()).result.serverInfo.name).toBe("commercemesh-ai");
  const merchantTool = await request.post("/api/mcp", {
    headers: { accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "discover_merchants", arguments: {} },
    },
  });
  expect(merchantTool.ok()).toBeTruthy();
  expect(
    JSON.parse((await merchantTool.json()).result.content[0].text),
  ).toHaveLength(3);
  const searchTool = await request.post("/api/mcp", {
    headers: { accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "search_products",
        arguments: { query: "black running shoes size 9" },
      },
    },
  });
  expect(searchTool.ok()).toBeTruthy();
  const searchResult = JSON.parse(
    (await searchTool.json()).result.content[0].text,
  );
  expect(searchResult.mode).toBe("deterministic_fixture");
  expect(searchResult.offers.length).toBeGreaterThan(0);
  const discovery = await request.get("/.well-known/ucp");
  expect(discovery.ok()).toBeTruthy();
  const checkout = await request.post("/api/ucp/checkout-sessions", {
    data: { line_items: [{ item: { id: "s1-b-9" }, quantity: 1 }] },
  });
  expect(checkout.status()).toBe(201);
  expect((await checkout.json()).currency).toBe("USD");
  const quote = await checkout.json();
  expect(quote.ucp.version).toBe("2026-01-11");
  expect(quote.status).toBe("incomplete");
  const status = await request.get(`/api/ucp/checkout-sessions/${quote.id}`, {
    headers: { "x-checkout-token": quote.metadata.demo_access_token },
  });
  expect(status.ok()).toBeTruthy();
  expect((await status.json()).totals.at(-1).amount).toBe(
    quote.totals.at(-1).amount,
  );
  const unauthorized = await request.post(
    `/api/checkout/${quote.id}/reconcile`,
    { data: { outcome: "succeeded" } },
  );
  expect(unauthorized.status()).toBe(403);
});

test("WebMCP feature detection, registration and merchant scoped inventory", async ({
  page,
  request,
}) => {
  await page.goto("/store/fieldwork");
  const nativeSupported = await page.evaluate(() =>
    Boolean((document as Document & { modelContext?: unknown }).modelContext),
  );
  await expect(
    page.getByText(
      nativeSupported
        ? "Native WebMCP tools registered"
        : "Native WebMCP unavailable · HTTP compatibility",
    ),
  ).toBeVisible();
  await writeFile(
    "docs/webmcp-verification.json",
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        localChromiumNativeSupported: nativeSupported,
        nativeToolExecutionVerified: false,
        reason: nativeSupported
          ? "Native API detected; direct browser-agent execution not available in the test harness"
          : "Local Chromium does not expose document.modelContext",
      },
      null,
      2,
    ) + "\n",
  );
  const own = await request.get(
    "/api/store/fieldwork/inventory?variantId=p1-b-os",
  );
  expect(own.ok()).toBeTruthy();
  expect((await own.json()).quantity).toBeGreaterThan(0);
  const other = await request.get(
    "/api/store/northline/inventory?variantId=p1-b-os",
  );
  expect(other.status()).toBe(404);
});

test("WebMCP registration callbacks work in a controlled API shim", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const tools = new Map<
      string,
      { execute: (input: Record<string, unknown>) => Promise<unknown> }
    >();
    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool: async (tool: {
          name: string;
          execute: (input: Record<string, unknown>) => Promise<unknown>;
        }, options: { signal: AbortSignal }) => {
          if (tools.has(tool.name)) throw new Error(`Duplicate tool: ${tool.name}`);
          tools.set(tool.name, tool);
          options.signal.addEventListener("abort", () => tools.delete(tool.name), { once: true });
        },
        getTools: async () => [...tools.keys()].map((name) => ({ name })),
        executeTool: (name: string, input: Record<string, unknown>) =>
          tools.get(name)?.execute(input),
      },
    });
  });
  await page.goto("/store/fieldwork");
  await expect(page.getByText("Native WebMCP tools registered")).toBeVisible();
  const result = await page.evaluate(async () => {
    const context = (
      document as Document & {
        modelContext: {
          getTools: () => Promise<{ name: string }[]>;
          executeTool: (
            name: string,
            input: Record<string, unknown>,
          ) => Promise<{ quantity: number }>;
        };
      }
    ).modelContext;
    return {
      names: (await context.getTools()).map((tool) => tool.name),
      stock: await context.executeTool("fieldwork_check_inventory", {
        variantId: "p1-b-os",
      }),
    };
  });
  expect(result.names).toEqual(
    expect.arrayContaining([
      "fieldwork_search_products",
      "fieldwork_check_inventory",
      "fieldwork_add_to_cart",
      "fieldwork_create_checkout",
    ]),
  );
  expect(result.stock.quantity).toBeGreaterThan(0);
  await page.getByRole("link", { name: "Open shopping workspace" }).click();
  await page.waitForURL("**/workspace");
  await expect.poll(() => page.evaluate(async () =>
    (await (document as Document & { modelContext: { getTools: () => Promise<{ name: string }[]> } }).modelContext.getTools()).length,
  )).toBe(0);
  await page.goBack();
  await expect(page.getByText("Native WebMCP tools registered")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Native WebMCP tools registered")).toBeVisible();
});

test("all application screens render at desktop and mobile widths", async ({
  page,
}) => {
  await page.goto("/workspace");
  await page.getByRole("button", { name: /Comfortable black running shoes/ }).click();
  await expect(page.getByText(/catalog-backed offers/)).toBeVisible();
  await page.getByRole("button", { name: /Select offer for/ }).first().click();
  await page.getByRole("button", { name: /Explicitly approve sandbox purchase/ }).click();
  await expect(page.getByRole("dialog", { name: "Order confirmed" })).toBeVisible();
  await page.screenshot({ path: "test-results/screenshots/audit-order-confirmation.png" });
  await page.getByRole("button", { name: "Close checkout" }).click();
  const routes = [
    "/",
    "/workspace",
    "/marketplace",
    "/transactions",
    "/inspector",
    "/evaluation",
    "/settings",
    "/store/northline",
    "/store/fieldwork",
    "/store/stillform",
  ];
  for (const [width, height, label] of [
    [1440, 900, "desktop"],
    [390, 844, "mobile"],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.goto(route, { waitUntil: "networkidle" });
      await expect(page.locator("main")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);
      if (route.startsWith("/store/"))
        await expect
          .poll(() =>
            page
              .locator(".product-card img")
              .evaluateAll((images) =>
                images.every(
                  (image) => (image as HTMLImageElement).naturalWidth > 0,
                ),
              ),
          )
          .toBe(true);
      await page.screenshot({
        path: `test-results/screenshots/audit-${label}-${route === "/" ? "home" : route.slice(1).replaceAll("/", "-")}.png`,
        fullPage: true,
      });
    }
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.screenshot({
    path: "test-results/screenshots/audit-dark-workspace.png",
    fullPage: true,
  });
});
