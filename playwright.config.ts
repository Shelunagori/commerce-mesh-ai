import { defineConfig } from "playwright/test";
const port = Number(process.env.E2E_PORT || 3000);
export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : undefined,
  },
  timeout: 30000,
  reporter: "list",
  webServer: {
    command: `pnpm start -p ${port}`,
    env: { AI_MODE: "fixture" },
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI && !process.env.E2E_ISOLATED_DB && !process.env.E2E_PORT,
    timeout: 30000,
  },
});
