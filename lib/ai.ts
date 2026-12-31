import { fixtureIntent, requirementsSchema, type Requirements } from "./domain";
import { z } from "zod";
import { validateIntent } from "./constraint-validation";
export type IntentResult = {
  requirements: Requirements;
  provider: string;
  tokens: number | null;
  mode: "inference" | "fixture";
  attemptedProviders: string[];
  failures: string[];
};
export class AIProvidersUnavailableError extends Error {
  constructor(
    public attemptedProviders: string[],
    public failures: string[],
  ) {
    super(`Configured AI providers failed: ${failures.join(", ")}`);
  }
}
function failureCategory(error: unknown) {
  if (error instanceof Error && /^AI HTTP \d+$/.test(error.message))
    return error.message;
  if (error instanceof Error && error.name === "AbortError") return "timeout";
  if (error instanceof SyntaxError) return "invalid_json";
  if (error instanceof Error && error.name === "ZodError")
    return "invalid_schema";
  return "network_or_response_error";
}
const instructions =
  "Extract shopping requirements as a JSON object. category must be one of: running shoes, backpack, desk lamp, tote bag, product. Use product only if none fits. Omit color, size, maxBudgetCents and maxDeliveryDays when the buyer did not specify them; never use null or an empty string. Size is a string and only applies when requested. Money is USD cents. Use quantity 1 and preferences [] when absent. Never invent product prices, inventory, merchants or offers. Use only stated constraints. Do not include query; the server supplies it.";
const intentJsonSchema = {
  type: "object",
  properties: {
    category: { type: "string", enum: ["running shoes", "backpack", "desk lamp", "tote bag", "product"] },
    color: { type: "string" },
    size: { type: "string" },
    maxBudgetCents: { type: "integer", minimum: 1 },
    maxDeliveryDays: { type: "integer", minimum: 1 },
    quantity: { type: "integer", minimum: 1, maximum: 10 },
    preferences: { type: "array", items: { type: "string" } },
  },
  required: ["category"],
  additionalProperties: false,
} as const;
function safeShape(value: unknown) {
  if (typeof value === "string") return { type: "string", length: value.length };
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { type: value === null ? "null" : typeof value };
  const allowed = new Set(["result", "success", "errors", "candidates", "usageMetadata", "response", "category", "query", "color", "size", "maxBudgetCents", "maxDeliveryDays", "quantity", "preferences"]);
  const fields = Object.entries(value).filter(([key]) => allowed.has(key));
  return { fields: Object.fromEntries(fields.map(([key, item]) => [
    key, { type: item === null ? "null" : Array.isArray(item) ? "array" : typeof item,
      length: typeof item === "string" || Array.isArray(item) ? item.length : undefined },
  ])), unrecognizedFieldCount: Object.keys(value).length - fields.length };
}
function logProviderFailure(provider: string, error: unknown, response: unknown, content: unknown, finishReason?: unknown) {
  console.warn("AI intent provider failure", {
    provider, category: failureCategory(error), response: safeShape(response),
    content: safeShape(content),
    finishReason: typeof finishReason === "string" ? finishReason : undefined,
    issues: error instanceof z.ZodError ? error.issues.map((issue) => ({
      path: issue.path.join("."), code: issue.code, expected: "expected" in issue ? issue.expected : undefined,
    })) : undefined,
  });
}
async function jsonFetch(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  requestSignal?: AbortSignal,
) {
  const controller = new AbortController();
  const timeoutMs = Math.max(
    2000,
    Math.min(20000, Number(process.env.AI_REQUEST_TIMEOUT_MS) || 12000),
  );
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: requestSignal ? AbortSignal.any([controller.signal, requestSignal]) : controller.signal,
    });
    if (!response.ok) throw new Error(`AI HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
function parse(content: unknown, query: string) {
  if (content === undefined || content === null) throw new SyntaxError("AI response has no content");
  const value =
    typeof content === "string"
      ? JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""))
      : content;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SyntaxError("AI response must be an object");
  const obj = value as Record<string, unknown>;
  const category = typeof obj.category === "string" ? obj.category.trim().toLowerCase() : obj.category;
  const categories: Record<string, string> = {
    "running shoe": "running shoes", "shoes": "running shoes", "sneakers": "running shoes",
    "backpacks": "backpack", "desk lamps": "desk lamp", "lamp": "desk lamp", "tote bags": "tote bag",
  };
  return requirementsSchema.parse({
    ...obj,
    category: typeof category === "string" ? categories[category] || category : category,
    color: obj.color === null || obj.color === "" ? undefined : obj.color,
    size: obj.size === null || obj.size === "" ? undefined : typeof obj.size === "number" ? String(obj.size) : obj.size,
    maxBudgetCents: obj.maxBudgetCents === null ? undefined : obj.maxBudgetCents,
    maxDeliveryDays: obj.maxDeliveryDays === null ? undefined : obj.maxDeliveryDays,
    query,
  });
}
export async function extractIntent(query: string, signal?: AbortSignal): Promise<IntentResult> {
  if (process.env.AI_MODE === "fixture")
    return {
      requirements: fixtureIntent(query),
      provider: "deterministic fixture",
      tokens: null,
      mode: "fixture",
      attemptedProviders: [],
      failures: [],
    };
  const attemptedProviders: string[] = [];
  const failures: string[] = [];
  const account = process.env.CLOUDFLARE_ACCOUNT_ID,
    token = process.env.CLOUDFLARE_API_TOKEN;
  if (account && token) {
    attemptedProviders.push("Cloudflare Workers AI");
    let data: unknown;
    let content: unknown;
    try {
      const model =
        process.env.CLOUDFLARE_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct";
      data = await jsonFetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`,
        { authorization: `Bearer ${token}` },
        {
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: query },
          ],
          max_tokens: 350,
          response_format: { type: "json_schema", json_schema: intentJsonSchema },
        },
        signal,
      );
      const result = (data as { result?: { response?: unknown; choices?: { message?: { content?: unknown } }[]; usage?: { total_tokens?: number } } }).result;
      content = result?.response ?? result?.choices?.[0]?.message?.content;
      return {
        requirements: validateIntent(query, parse(content, query)),
        provider: "Cloudflare Workers AI",
        tokens: result?.usage?.total_tokens ?? null,
        mode: "inference",
        attemptedProviders,
        failures,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      logProviderFailure("Cloudflare Workers AI", error, data, content);
      failures.push(`Cloudflare Workers AI ${failureCategory(error)}`);
    }
  }
  const gemini = process.env.GEMINI_API_KEY;
  if (gemini) {
    attemptedProviders.push("Gemini");
    let data: unknown;
    let content: unknown;
    try {
      const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
      data = await jsonFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": gemini },
        {
          contents: [
            { parts: [{ text: `${instructions}\nRequest: ${query}` }] },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema: intentJsonSchema,
            maxOutputTokens: 768,
          },
        },
        signal,
      );
      const response = data as { candidates?: { content?: { parts?: { text?: unknown }[] }; finishReason?: string }[]; usageMetadata?: { totalTokenCount?: number } };
      content = response.candidates?.[0]?.content?.parts?.[0]?.text;
      return {
        requirements: validateIntent(query, parse(content, query)),
        provider: "Gemini",
        tokens: response.usageMetadata?.totalTokenCount ?? null,
        mode: "inference",
        attemptedProviders,
        failures,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      logProviderFailure("Gemini", error, data, content, (data as { candidates?: { finishReason?: string }[] } | undefined)?.candidates?.[0]?.finishReason);
      failures.push(`Gemini ${failureCategory(error)}`);
    }
  }
  if (attemptedProviders.length)
    throw new AIProvidersUnavailableError(attemptedProviders, failures);
  return {
    requirements: fixtureIntent(query),
    provider: "deterministic fixture",
    tokens: null,
    mode: "fixture",
    attemptedProviders,
    failures,
  };
}
