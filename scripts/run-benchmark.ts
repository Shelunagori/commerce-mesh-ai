import postgres from "postgres";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";

async function main() {
  const source = process.env.DATABASE_URL;
  if (!source) throw Error("DATABASE_URL is required");
  const url = new URL(source);
  if (!["localhost", "127.0.0.1"].includes(url.hostname))
    throw Error("Benchmark only runs against local PostgreSQL");
  const admin = postgres(source, { max: 1 });
  try {
    await admin.unsafe(
      "DROP DATABASE IF EXISTS commerce_benchmark WITH (FORCE)",
    );
    await admin.unsafe("CREATE DATABASE commerce_benchmark");
  } finally {
    await admin.end();
  }
  url.pathname = "/commerce_benchmark";
  const env = {
    ...process.env,
    DATABASE_URL: url.toString(),
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    AI_MODE: "fixture",
  };
  for (const args of [["db:push"], ["db:seed"]]) {
    const result = spawnSync("pnpm", args, { env, stdio: "inherit" });
    if (result.status !== 0)
      throw Error(`Benchmark setup failed at ${args.join(" ")}`);
  }
  const server = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "start", "-p", "3000"],
    { env, stdio: "ignore" },
  );
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      if (server.exitCode !== null)
        throw Error("Benchmark server exited before readiness");
      try {
        const response = await fetch("http://localhost:3000/");
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await pause(500);
    }
    if (!ready) throw Error("Benchmark server did not become ready");
    const result = spawnSync(
      "node",
      ["--import", "tsx", "scripts/benchmark-routes.ts"],
      { env, stdio: "inherit", timeout: 300000 },
    );
    if (result.status !== 0)
      throw Error(
        `Benchmark runner failed (${result.status || result.signal})`,
      );
  } finally {
    server.kill("SIGTERM");
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Benchmark failed");
  process.exitCode = 1;
});
