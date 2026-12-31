import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const name = "commerce_demo_viewer";
export function viewerFor(request: NextRequest) {
  const existing = request.cookies.get(name)?.value;
  return existing && /^[a-f0-9]{48}$/.test(existing) ? existing : randomBytes(24).toString("hex");
}
export function withViewerCookie<T>(response: NextResponse<T>, request: NextRequest, viewerId: string) {
  if (request.cookies.get(name)?.value === viewerId) return response;
  response.cookies.set(name, viewerId, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(request.url).protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}
