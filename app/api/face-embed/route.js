import { NextResponse } from "next/server";

// DeepFace scoring on the AI service can take several seconds per pair (Vercel Hobby max: 60s).
export const maxDuration = 60;

const AI_SERVICE_URL = (
  process.env.AI_SERVICE_URL ||
  process.env.NEXT_PUBLIC_AI_SERVICE_URL ||
  ""
).trim();
// Server-only shared secret (never NEXT_PUBLIC_): the AI service rejects requests without it.
const AI_SERVICE_KEY = (process.env.AI_SERVICE_KEY || "").trim();
const serviceHeaders = () => ({
  "Content-Type": "application/json",
  ...(AI_SERVICE_KEY ? { "X-TraceNet-Key": AI_SERVICE_KEY } : {}),
});
const EMBED_TIMEOUT_MS = Number(process.env.AI_EMBED_TIMEOUT_MS) || 45000;

/**
 * Proxy to the AI service's POST /embed. Returns the `faceData` object to store on a report
 * (DeepFace Facenet512 embeddings), or
 * { status: "unavailable" } when the AI service isn't configured or reachable.
 */
export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const photoUrls = (Array.isArray(body.photoUrls) ? body.photoUrls : [body.photoUrl])
    .filter((u) => typeof u === "string" && /^https?:\/\//i.test(u))
    .slice(0, 3);
  if (!photoUrls.length) {
    return NextResponse.json({ faceData: { status: "no_photo", faces: [] } });
  }
  if (!AI_SERVICE_URL) {
    return NextResponse.json({ faceData: null, status: "unavailable" });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMBED_TIMEOUT_MS);
  try {
    const res = await fetch(`${AI_SERVICE_URL.replace(/\/$/, "")}/embed`, {
      method: "POST",
      headers: serviceHeaders(),
      body: JSON.stringify({ photoUrls }),
      signal: controller.signal,
    });
    if (!res.ok) return NextResponse.json({ faceData: null, status: "unavailable" });
    return NextResponse.json({ faceData: await res.json() });
  } catch {
    return NextResponse.json({ faceData: null, status: "unavailable" });
  } finally {
    clearTimeout(timer);
  }
}
