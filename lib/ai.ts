import { fixtureIntent, requirementsSchema, type Requirements } from "./domain";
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
  "Extract a shopping request into JSON only. Fields: category, query, color, size, maxBudgetCents, maxDeliveryDays, quantity, preferences. Money is USD cents. Never invent product prices, inventory, merchants or offers. Use only stated constraints. Use quantity 1 if absent.";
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
  const value =
    typeof content === "string"
      ? JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""))
      : content;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SyntaxError("AI response must be an object");
  const obj = value as Record<string, unknown>;
  return requirementsSchema.parse({
    ...obj,
    size: typeof obj.size === "number" ? String(obj.size) : obj.size,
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
    try {
      const model =
        process.env.CLOUDFLARE_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct";
      const data = await jsonFetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`,
        { authorization: `Bearer ${token}` },
        {
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: query },
          ],
          max_tokens: 350,
        },
        signal,
      );
      return {
        requirements: parse(
          data.result.response ?? data.result.choices?.[0]?.message?.content,
          query,
        ),
        provider: "Cloudflare Workers AI",
        tokens: data.result.usage?.total_tokens ?? null,
        mode: "inference",
        attemptedProviders,
        failures,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      failures.push(`Cloudflare Workers AI ${failureCategory(error)}`);
    }
  }
  const gemini = process.env.GEMINI_API_KEY;
  if (gemini) {
    attemptedProviders.push("Gemini");
    try {
      const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
      const data = await jsonFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": gemini },
        {
          contents: [
            { parts: [{ text: `${instructions}\nRequest: ${query}` }] },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            maxOutputTokens: 350,
          },
        },
        signal,
      );
      return {
        requirements: parse(data.candidates[0].content.parts[0].text, query),
        provider: "Gemini",
        tokens: data.usageMetadata?.totalTokenCount ?? null,
        mode: "inference",
        attemptedProviders,
        failures,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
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
