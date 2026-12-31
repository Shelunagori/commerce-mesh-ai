import { test, expect } from "playwright/test";

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 390]) {
    test(`architecture ${theme} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem("commerce-theme", value), theme);
      const apiCalls: string[] = [];
      page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) apiCalls.push(request.url()); });
      await page.goto("/architecture");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("heading", { name: "From intent to transaction." })).toBeVisible();
      await expect(page.getByRole("link", { name: "Architecture" }).first()).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: /Checkout gateway/ }).click();
      await expect(page.getByText("The router checks merchant capabilities")).toBeVisible();
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Structured intent" })).toBeVisible();
      await page.getByRole("button", { name: "WebMCP HTTP", exact: true }).click();
      await expect(page.getByText("This execution mode is not native WebMCP.")).toBeVisible();
      await page.getByRole("button", { name: "reconciliation_required" }).click();
      await expect(page.getByText(/operator reconciles the existing payment/)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(apiCalls).toEqual([]);
      await page.screenshot({ path: `test-results/screenshots/architecture-${theme}-${width}.png`, fullPage: true });
    });
  }
}

test("architecture walkthrough honors reduced motion and keyboard selection", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/architecture");
  await page.getByRole("button", { name: "Step 3: Concurrent catalogs" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Concurrent catalogs" })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Normalize & validate" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
});
