import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AIProvidersUnavailableError, extractIntent } from "@/lib/ai";
import {
  searchLiveOffers,
  type MerchantExecution,
} from "@/lib/merchant-search";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { viewerFor, withViewerCookie } from "@/lib/viewer";
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(req, "search", 12, 48)))
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  try {
    const raw = await req.text();
    if (raw.length > 8000)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const { query } = z
      .object({ query: z.string().trim().min(3).max(500) })
      .parse(JSON.parse(raw));
    const viewerId = viewerFor(req);
    const start = performance.now();
    const intent = await extractIntent(query, req.signal);
    const intentMs = Math.round(performance.now() - start);
    const requirements = intent.requirements;
    const [record] = await db
      .insert(s.shoppingRequests)
      .values({ query, requirements, viewerId })
      .returning();
    const merchantStart = performance.now();
    const merchantExecutions: MerchantExecution[] = [];
    let rankingMs = 0;
    const offers = await searchLiveOffers(requirements, (execution) =>
      merchantExecutions.push(execution),
      (duration) => { rankingMs = duration; },
    );
    const merchantMs = Math.round(performance.now() - merchantStart);
    for (const offer of offers)
      await db.insert(s.merchantOffers).values({
        requestId: record.id,
        merchantId: offer.merchantId,
        productId: offer.productId,
        variantId: offer.variantId,
        snapshot: offer,
      });
    const wallDurationMs = Math.round(performance.now() - start);
    const completed = [...merchantExecutions].sort((a, b) => a.endOffsetMs - b.endOffsetMs);
    const offset = intent.failures.length ? 1 : 0;
    await db.insert(s.agentExecutionLogs).values([
      ...(intent.failures.length ? [{ requestId: record.id, stage: "provider_fallback", sequence: 1, durationMs: 0, provider: intent.provider, details: { attemptedProviders: intent.attemptedProviders, failureCategories: intent.failures, durationNotSeparatelyMeasured: true } }] : []),
      {
        requestId: record.id,
        stage: "intent_extracted",
        sequence: 1 + offset,
        durationMs: intentMs,
        provider: intent.provider,
        details: {
          mode: intent.mode,
          tokens: intent.tokens,
          attemptedProviders: intent.attemptedProviders,
          failures: intent.failures,
        },
      },
      {
        requestId: record.id,
        stage: "merchant_search_started",
        sequence: 2 + offset,
        durationMs: 0,
        provider: "Mastra catalog tools",
        details: { merchantCount: 3, concurrency: "parallel" },
      },
      ...completed.map((execution, index) => ({
        requestId: record.id,
        stage: "merchant_catalog_tool",
        sequence: index + 3 + offset,
        durationMs: execution.durationMs,
        provider: "Mastra catalog tool",
        details: execution,
      })),
      {
        requestId: record.id,
        stage: "merchant_offers_ranked",
        sequence: completed.length + 3 + offset,
        durationMs: Math.round(rankingMs),
        provider: "deterministic ranking",
        details: { merchantWallMs: merchantMs, offerCount: offers.length, measuredRankingMs: rankingMs },
      },
      {
        requestId: record.id,
        stage: "shopping_search_completed",
        sequence: completed.length + 4 + offset,
        durationMs: wallDurationMs,
        provider: intent.provider,
        details: { wallDurationMs, merchantWallMs: merchantMs, offerCount: offers.length },
      },
    ]);
    return withViewerCookie(NextResponse.json({
      requestId: record.id,
      requirements,
      offers,
      provider: intent.provider,
      durationMs: wallDurationMs,
      execution: {
        intentMs,
        merchantMs,
        merchantExecutions,
        rankingMs,
        mode: intent.mode,
        tokens: intent.tokens,
        fallbackReasons: intent.failures,
      },
    }), req, viewerId);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Search failed" },
      { status: error instanceof AIProvidersUnavailableError ? 503 : 400 },
    );
  }
}
