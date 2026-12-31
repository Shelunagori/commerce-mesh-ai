import { writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

async function main() {
  const endpoint = process.env.CLOUDFLARE_BROWSER_CDP_URL;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!endpoint || !token)
    throw Error("Cloudflare Browser Run endpoint and API token are required");
  const url = new URL(endpoint);
  if (
    url.protocol !== "wss:" ||
    url.hostname !== "api.cloudflare.com" ||
    !url.pathname.includes("/browser-run/devtools/browser")
  )
    throw Error(
      "Browser Run endpoint must use the official Cloudflare CDP origin and path",
    );
  const started = performance.now();
  let result: Record<string, unknown>;
  try {
    const browser = await chromium.connectOverCDP(endpoint, {
      timeout: 15000,
      headers: { Authorization: `Bearer ${token}` },
    });
    try {
      const page = await browser.newPage();
      try {
        await page.goto("about:blank", { timeout: 5000 });
        result = {
          success: true,
          authenticated: true,
          connected: true,
          blankPageOpened: page.url() === "about:blank",
          durationMs: Math.round(performance.now() - started),
        };
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = message.match(/\b(401|403|404|429|500|502|503|504)\b/)?.[1];
    result = {
      success: false,
      authenticated: false,
      connected: false,
      category: code
        ? `HTTP ${code}`
        : message.includes("Timeout")
          ? "timeout"
          : "connection_error",
      durationMs: Math.round(performance.now() - started),
    };
  }
  await writeFile(
    "docs/remote-browser-verification.json",
    JSON.stringify({ recordedAt: new Date().toISOString(), result }, null, 2) +
      "\n",
  );
  console.log(JSON.stringify(result));
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Verification failed");
  process.exitCode = 1;
});
