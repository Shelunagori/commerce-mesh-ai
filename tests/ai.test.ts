import { afterEach, expect, it, vi } from "vitest";
import { AIProvidersUnavailableError, extractIntent } from "../lib/ai";

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
  vi.unstubAllGlobals();
});
vi.spyOn(console, "warn").mockImplementation(() => {});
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

for (const [query, category, extra] of [
  ["Comfortable black running shoes in size 9, under $120, within 3 days", "running shoes", { size: "9", maxBudgetCents: 12000, maxDeliveryDays: 3 }],
  ["Black backpack under $100, within 3 days", "backpack", { maxBudgetCents: 10000, maxDeliveryDays: 3 }],
  ["Black desk lamp under $100, within 4 days", "desk lamp", { maxBudgetCents: 10000, maxDeliveryDays: 4 }],
] as const) {
  it(`extracts the guided ${category} scenario without an invented size`, async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "test";
    process.env.CLOUDFLARE_API_TOKEN = "test";
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_MODE;
    const response = { category, color: "black", ...extra };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { response } }) });
    vi.stubGlobal("fetch", fetchMock);
    const result = await extractIntent(query);
    expect(result.requirements).toMatchObject({ category, color: "black", ...extra, quantity: 1 });
    expect(result.requirements.size).toBe(category === "running shoes" ? "9" : undefined);
    expect(fetchMock.mock.calls[0][1].body).toContain('"response_format"');
  });
}

it("normalizes a non-wearable category and nullable omitted fields only", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  delete process.env.GEMINI_API_KEY;
  const response = { category: "Lamp", color: "black", size: null, maxBudgetCents: 10000, maxDeliveryDays: 4 };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { response } }) }));
  const result = await extractIntent("black lamp under $100 within 4 days");
  expect(result.requirements).toMatchObject({ category: "desk lamp", color: "black" });
  expect(result.requirements.size).toBeUndefined();
});

it("treats an empty optional size on non-wearable products as omitted", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  delete process.env.GEMINI_API_KEY;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { response: { category: "desk lamp", color: "black", size: "", maxBudgetCents: 10000 } } }) }));
  const result = await extractIntent("black desk lamp under $100");
  expect(result.requirements.size).toBeUndefined();
  expect(result.requirements.category).toBe("desk lamp");
});

it("rejects invalid constraints and logs exact issue paths without values", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  delete process.env.GEMINI_API_KEY;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: { response: { category: "desk lamp", maxBudgetCents: "cheap", size: { unexpected: "secret" } } } }) }));
  await expect(extractIntent("black desk lamp")).rejects.toMatchObject({ failures: ["Cloudflare Workers AI invalid_schema"] });
  expect(vi.mocked(console.warn)).toHaveBeenCalledWith("AI intent provider failure", expect.objectContaining({
    issues: expect.arrayContaining([expect.objectContaining({ path: "maxBudgetCents" }), expect.objectContaining({ path: "size" })]),
  }));
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("secret");
});

it("falls back after malformed Cloudflare JSON and requests Gemini structured output", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  process.env.GEMINI_API_KEY = "test";
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ result: { response: "{broken" } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"category":"backpack"}' }] } }] }) });
  vi.stubGlobal("fetch", fetchMock);
  const result = await extractIntent("black backpack");
  expect(result.provider).toBe("Gemini");
  expect(result.failures).toEqual(["Cloudflare Workers AI invalid_json"]);
  expect(fetchMock.mock.calls[1][1].body).toContain('"responseJsonSchema"');
});

it("uses an independent fallback deadline after a primary timeout", async () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = "test";
  process.env.CLOUDFLARE_API_TOKEN = "test";
  process.env.GEMINI_API_KEY = "test";
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new DOMException("timed out", "AbortError"))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"category":"desk lamp"}' }] } }] }) });
  vi.stubGlobal("fetch", fetchMock);
  const result = await extractIntent("desk lamp");
  expect(result.provider).toBe("Gemini");
  expect(result.failures).toEqual(["Cloudflare Workers AI timeout"]);
  expect(fetchMock.mock.calls[0][1].signal).not.toBe(fetchMock.mock.calls[1][1].signal);
});
