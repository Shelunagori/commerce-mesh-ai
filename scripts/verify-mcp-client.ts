import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

async function main() {
  const origin = "http://localhost:3000";
  const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3000"], { env: { ...process.env, AI_MODE: "fixture" }, stdio: "ignore" });
  const client = new Client({ name: "commercemesh-independent-verifier", version: "1.0.0" }, { capabilities: {} });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      if (server.exitCode !== null) throw Error("Production server exited before MCP verification");
      try { if ((await fetch(origin)).ok) { ready = true; break; } } catch {}
      await pause(500);
    }
    if (!ready) throw Error("Production server did not become ready");
    const transport = new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`));
    const started = performance.now();
    await client.connect(transport);
    const initializedMs = Math.round(performance.now() - started);
    const tools = await client.listTools();
    function parsed(value: unknown) {
      const result = value as { isError?: boolean; content?: { type: string; text?: string }[] };
      if (result.isError) throw Error("MCP tool returned an error");
      const content = result.content?.find((item) => item.type === "text");
      if (!content?.text) throw Error("MCP tool returned no text");
      return JSON.parse(content.text);
    }
    const merchants = parsed(await client.callTool({ name: "discover_merchants", arguments: {} }));
    const query = "Black running shoes in size 9 under $120";
    const search = parsed(await client.callTool({ name: "search_products", arguments: { query } }));
    const comparison = parsed(await client.callTool({ name: "compare_offers", arguments: { query } }));
    const checkout = parsed(await client.callTool({ name: "create_checkout", arguments: { productId: "stride-01", variantId: "s1-b-9", quantity: 1 } }));
    const status = parsed(await client.callTool({ name: "get_checkout_status", arguments: { checkoutId: checkout.id, accessToken: checkout.accessToken } }));
    let invalidInputRejected = false;
    try { invalidInputRejected = Boolean((await client.callTool({ name: "search_products", arguments: { query: "" } })).isError); }
    catch { invalidInputRejected = true; }
    const result = {
      recordedAt: new Date().toISOString(), transport: "Streamable HTTP", client: "official TypeScript MCP SDK",
      initializedMs, toolNames: tools.tools.map((tool) => tool.name), merchantCount: merchants.length,
      searchMode: search.mode, searchOfferCount: search.offers.length, comparisonOfferCount: comparison.offers.length,
      checkout: { created: Boolean(checkout.id), status: status.status, authorizationRequired: status.status === "pending_approval", paymentToolExposed: tools.tools.some((tool) => /pay|approve|purchase/i.test(tool.name)) },
      invalidInputRejected,
    };
    if (!result.checkout.authorizationRequired || result.checkout.paymentToolExposed || !result.invalidInputRejected) throw Error("MCP authorization boundary verification failed");
    await writeFile("docs/mcp-client-verification.json", JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result));
  } finally {
    await client.close().catch(() => {});
    server.kill("SIGTERM");
  }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "MCP verification failed"); process.exitCode = 1; });
