import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { viewerFor, withViewerCookie } from "@/lib/viewer";
export async function GET(req: NextRequest) {
  const viewerId = viewerFor(req);
  const requestId = req.nextUrl.searchParams.get("request");
  const sessionId = req.nextUrl.searchParams.get("session");
  const identifier = requestId || sessionId;
  if (identifier && !z.string().uuid().safeParse(identifier).success)
    return NextResponse.json({ error: "Invalid trace identifier" }, { status: 400 });
  const [requests, sessions] = await Promise.all([
    db.select({ id: s.shoppingRequests.id }).from(s.shoppingRequests).where(eq(s.shoppingRequests.viewerId, viewerId)).orderBy(desc(s.shoppingRequests.createdAt)).limit(100),
    db.select({ id: s.checkoutSessions.id }).from(s.checkoutSessions).where(eq(s.checkoutSessions.viewerId, viewerId)).orderBy(desc(s.checkoutSessions.createdAt)).limit(100),
  ]);
  const requestIds = requests.map((row) => row.id);
  const sessionIds = sessions.map((row) => row.id);
  if (requestId && !requestIds.includes(requestId) || sessionId && !sessionIds.includes(sessionId))
    return NextResponse.json({ error: "Trace not found for this demo session" }, { status: 404 });
  if (!requestIds.length && !sessionIds.length)
    return withViewerCookie(NextResponse.json({ logs: [] }), req, viewerId);
  const logs = await db
    .select()
    .from(s.agentExecutionLogs)
    .where(requestId ? eq(s.agentExecutionLogs.requestId, requestId) : sessionId ? eq(s.agentExecutionLogs.sessionId, sessionId) : or(requestIds.length ? inArray(s.agentExecutionLogs.requestId, requestIds) : undefined, sessionIds.length ? inArray(s.agentExecutionLogs.sessionId, sessionIds) : undefined))
    .orderBy(desc(s.agentExecutionLogs.createdAt))
    .limit(identifier ? 250 : 150);
  return withViewerCookie(NextResponse.json({ logs }), req, viewerId);
}
