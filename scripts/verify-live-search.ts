import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

async function main() {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN)
    throw Error("Cloudflare AI credentials are required");
  const env = { ...process.env, AI_MODE: "" };
  const server = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "start", "-p", "3000"],
    { env, stdio: "ignore" },
  );
  try {
    let ready = false;
    for (let i = 0; i < 30; i++) {
      if (server.exitCode !== null)
        throw Error("Local production server exited");
      try {
        if ((await fetch("http://localhost:3000/")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await pause(500);
    }
    if (!ready) throw Error("Local production server did not become ready");
    const response = await fetch("http://localhost:3000/api/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query:
          "Find comfortable black running shoes in size 9, under $120, within three days",
      }),
    });
    const data = await response.json();
    const result = {
      recordedAt: new Date().toISOString(),
      httpStatus: response.status,
      provider: data.provider || null,
      fixtureMode: data.provider === "deterministic fixture",
      durationMs: data.durationMs || null,
      requirements: data.requirements || null,
      offerCount: Array.isArray(data.offers) ? data.offers.length : 0,
      error: response.ok ? null : data.error || "unknown",
    };
    await writeFile(
      "docs/live-search-verification.json",
      JSON.stringify(result, null, 2) + "\n",
    );
    console.log(
      JSON.stringify({
        httpStatus: result.httpStatus,
        provider: result.provider,
        fixtureMode: result.fixtureMode,
        durationMs: result.durationMs,
        offerCount: result.offerCount,
        error: result.error,
      }),
    );
    if (!response.ok || result.fixtureMode) process.exitCode = 1;
  } finally {
    server.kill("SIGTERM");
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Live search verification failed",
  );
  process.exitCode = 1;
});
