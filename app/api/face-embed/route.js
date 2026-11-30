import { NextResponse } from "next/server";

const AI_SERVICE_URL = (process.env.NEXT_PUBLIC_AI_SERVICE_URL || "").trim();
const EMBED_TIMEOUT_MS = Number(process.env.AI_EMBED_TIMEOUT_MS) || 45000;

/**
 * Proxy to the AI service's POST /embed. Returns the `faceData` object to store on a report
 * (DeepFace ArcFace + Facenet512 embeddings, detector used, gender estimate), or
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
      headers: { "Content-Type": "application/json" },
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
