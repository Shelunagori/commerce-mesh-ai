import { writeFile } from "node:fs/promises";
import { extractIntent } from "../lib/ai";

const query =
  "Find comfortable black running shoes in size 9, under $120, within three days";
async function main() {
  const cloudflare = {
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
    model: process.env.CLOUDFLARE_AI_MODEL,
  };
  const gemini = {
    key: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL,
  };
  if (!cloudflare.account || !cloudflare.token || !gemini.key)
    throw new Error(
      "Both provider credentials are required for live verification",
    );
  delete process.env.AI_MODE;
  const results: Record<string, unknown>[] = [];
  async function check(name: string) {
    const started = performance.now();
    try {
      const result = await extractIntent(query);
      results.push({
        name,
        success: true,
        provider: result.provider,
        mode: result.mode,
        tokens: result.tokens,
        durationMs: Math.round(performance.now() - started),
        requirements: result.requirements,
        attemptedProviders: result.attemptedProviders,
      });
    } catch (error) {
      results.push({
        name,
        success: false,
        durationMs: Math.round(performance.now() - started),
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }
  delete process.env.GEMINI_API_KEY;
  await check("Cloudflare only");
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.GEMINI_API_KEY = gemini.key;
  await check("Gemini only");
  process.env.CLOUDFLARE_ACCOUNT_ID = cloudflare.account;
  process.env.CLOUDFLARE_API_TOKEN = cloudflare.token;
  process.env.CLOUDFLARE_AI_MODEL = "@cf/demo/invalid-model-for-fallback-check";
  await check("Cloudflare failure to Gemini fallback");
  if (cloudflare.model) process.env.CLOUDFLARE_AI_MODEL = cloudflare.model;
  if (gemini.model) process.env.GEMINI_MODEL = gemini.model;
  await writeFile(
    "docs/provider-verification.json",
    JSON.stringify(
      { recordedAt: new Date().toISOString(), query, results },
      null,
      2,
    ) + "\n",
  );
  for (const item of results)
    console.log(
      JSON.stringify({
        name: item.name,
        success: item.success,
        provider: item.provider,
        mode: item.mode,
        tokens: item.tokens,
        durationMs: item.durationMs,
        error: item.error,
      }),
    );
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Provider verification failed",
  );
  process.exitCode = 1;
});
