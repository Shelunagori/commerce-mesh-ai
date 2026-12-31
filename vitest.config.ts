import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    exclude: ["tests/e2e/**", "tests/*.integration.test.ts", "node_modules/**"],
  },
});
