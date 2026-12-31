import { createHash } from "crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { requestRateLimits } from "@/db/schema";
export async function checkRateLimit(
  request: Request,
  scope: string,
  limit: number,
  globalLimit = limit * 20,
): Promise<boolean> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  async function increment(identity: string) {
    const key = createHash("sha256")
      .update(`${scope}:${identity}`)
      .digest("hex");
    const [row] = await db
      .insert(requestRateLimits)
      .values({ key, count: 1, windowStart: new Date() })
      .onConflictDoUpdate({
        target: requestRateLimits.key,
        set: {
          count: sql`case when ${requestRateLimits.windowStart} < now() - interval '1 minute' then 1 else ${requestRateLimits.count} + 1 end`,
          windowStart: sql`case when ${requestRateLimits.windowStart} < now() - interval '1 minute' then now() else ${requestRateLimits.windowStart} end`,
        },
      })
      .returning({ count: requestRateLimits.count });
    return row.count;
  }
  const [perClient, global] = await Promise.all([
    increment(`client:${ip}`),
    increment("global"),
  ]);
  return perClient <= limit && global <= globalLimit;
}
