import postgres from "postgres";
import { spawnSync } from "child_process";
async function main() {
  const source = process.env.DATABASE_URL;
  if (!source) throw new Error("DATABASE_URL is required");
  const url = new URL(source);
  if (!["localhost", "127.0.0.1"].includes(url.hostname))
    throw new Error("Integration tests only run against local PostgreSQL");
  const admin = postgres(source, { max: 1 });
  try {
    await admin.unsafe("DROP DATABASE IF EXISTS commerce_test WITH (FORCE)");
    await admin.unsafe("CREATE DATABASE commerce_test");
  } finally {
    await admin.end();
  }
  url.pathname = "/commerce_test";
  const env = { ...process.env, DATABASE_URL: url.toString() };
  for (const args of [
    ["db:push"],
    ["db:seed"],
    ["exec", "vitest", "run", "--config", "vitest.integration.config.ts"],
  ]) {
    const result = spawnSync("pnpm", args, { env, stdio: "inherit" });
    if (result.status !== 0) process.exit(result.status || 1);
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
