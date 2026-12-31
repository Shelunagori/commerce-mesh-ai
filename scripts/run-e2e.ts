import postgres from "postgres";
import { spawnSync } from "node:child_process";

async function main() {
  const source = process.env.DATABASE_URL;
  if (!source) throw Error("DATABASE_URL is required for E2E tests");
  const url = new URL(source);
  if (!["localhost", "127.0.0.1"].includes(url.hostname))
    throw Error("E2E setup only runs against local PostgreSQL");
  const admin = postgres(source, { max: 1 });
  try {
    await admin.unsafe("DROP DATABASE IF EXISTS commerce_e2e WITH (FORCE)");
    await admin.unsafe("CREATE DATABASE commerce_e2e");
  } finally {
    await admin.end();
  }
  url.pathname = "/commerce_e2e";
  const env = {
    ...process.env,
    DATABASE_URL: url.toString(),
    E2E_ISOLATED_DB: "1",
    AI_MODE: "fixture",
  };
  for (const args of [
    ["db:push"],
    ["db:seed"],
    ["exec", "playwright", "test"],
  ]) {
    const result = spawnSync("pnpm", args, { env, stdio: "inherit" });
    if (result.status !== 0) throw Error(`E2E step failed: ${args.join(" ")}`);
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "E2E setup failed");
  process.exitCode = 1;
});
