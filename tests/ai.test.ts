import { afterEach, expect, it, vi } from "vitest";
import { AIProvidersUnavailableError, extractIntent } from "../lib/ai";

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
  vi.unstubAllGlobals();
});
const valid = JSON.stringify({
  category: "running shoes",
  color: "black",
  size: "9",
  maxBudgetCents: 12000,
  maxDeliveryDays: 3,
  quantity: 1,
  preferences: ["comfortable"],
});

it("uses Cloudflare inference when configured and reports token usage", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  delete process.env.AI_MODE;
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          result: { response: valid, usage: { total_tokens: 41 } },
        }),
      }),
  );
  const result = await extractIntent("black running shoes size 9");
  expect(result).toMatchObject({
    provider: "Cloudflare Workers AI",
    mode: "inference",
    tokens: 41,
  });
});
it("accepts Cloudflare structured response objects", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  delete process.env.AI_MODE;
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          result: {
            response: { ...JSON.parse(valid), size: 9 },
            usage: { total_tokens: 32 },
          },
        }),
      }),
  );
  expect(await extractIntent("black running shoes size 9")).toMatchObject({
    tokens: 32,
    requirements: { size: "9" },
  });
});

it("falls back to Gemini on Cloudflare failure without using fixture", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  process.env.GEMINI_API_KEY = "test";
  delete process.env.AI_MODE;
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: valid }] } }],
          usageMetadata: { totalTokenCount: 27 },
        }),
      }),
  );
  const result = await extractIntent("black running shoes size 9");
  expect(result).toMatchObject({
    provider: "Gemini",
    mode: "inference",
    tokens: 27,
    attemptedProviders: ["Cloudflare Workers AI", "Gemini"],
  });
});

it("fails visibly when every configured provider fails", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  process.env.GEMINI_API_KEY = "test";
  delete process.env.AI_MODE;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
  await expect(
    extractIntent("black running shoes size 9"),
  ).rejects.toBeInstanceOf(AIProvidersUnavailableError);
});
