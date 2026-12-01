import { NextResponse } from "next/server";

// DeepFace scoring on the AI service can take several seconds per pair (Vercel Hobby max: 60s).
export const maxDuration = 60;
import {
  checkHardFilters,
  computeWeightedMatch,
  rankCandidatesForReport,
  passesReviewCutoff,
  eligibleCandidates,
  FACE_MODEL,
  FACIAL_WEIGHT,
  TEXT_WEIGHT,
  SCAN_MIN_CONFIDENCE,
  TIER_HIGH_MIN,
  TIER_REVIEW_MIN,
  FISWG_TIERS,
  FISWG_FEATURES,
} from "@/lib/aiMatcher";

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
// DeepFace downloads and embeds both photos on CPU (plus cold starts on hosted containers).
const MATCH_TIMEOUT_MS = Number(process.env.AI_MATCH_TIMEOUT_MS) || 45000;
const HEALTH_TIMEOUT_MS = 15000;

async function wakeAiService() {
  if (!AI_SERVICE_URL) return { reachable: false, deepfaceAvailable: false, reason: "unconfigured" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${AI_SERVICE_URL.replace(/\/$/, "")}/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return { reachable: false, deepfaceAvailable: false, reason: `http_${res.status}` };
    const data = await res.json().catch(() => ({}));
    return {
      reachable: true,
      deepfaceAvailable: data?.deepface !== false,
      reason: data?.deepface === false ? "deepface_not_installed" : "ok",
    };
  } catch (err) {
    return {
      reachable: false,
      deepfaceAvailable: false,
      reason: err?.name === "AbortError" ? "timeout" : "network_error",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function tryFastApiMatch(missingReport, sightingReport, attempt = 1) {
  if (!AI_SERVICE_URL) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MATCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${AI_SERVICE_URL.replace(/\/$/, "")}/match`, {
      method: "POST",
      headers: serviceHeaders(),
      body: JSON.stringify({ missingReport, sightingReport }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Retry once if container is waking up (502/503/504)
      if (attempt < 2 && [502, 503, 504].includes(res.status)) {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 1500));
        return tryFastApiMatch(missingReport, sightingReport, attempt + 1);
      }
      return { _error: `http_${res.status}` };
    }
    return await res.json();
  } catch (err) {
    if (attempt < 2) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, 1000));
      return tryFastApiMatch(missingReport, sightingReport, attempt + 1);
    }
    return { _error: err?.name === "AbortError" ? "timeout" : "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  return NextResponse.json({
    status: "ok",
    pipeline: "Gender filter -> DeepFace FaceNet (80%) + description matching (20%) -> name check -> human review",
    aiServiceConfigured: Boolean(AI_SERVICE_URL),
    faceModel: FACE_MODEL,
    formula: "0.80 * Facial similarity + 0.20 * Description similarity (then name check)",
    weights: { facial: FACIAL_WEIGHT, text: TEXT_WEIGHT },
    review: {
      high: `>= ${TIER_HIGH_MIN}%`,
      needs_review: `${SCAN_MIN_CONFIDENCE}% - ${TIER_HIGH_MIN - 1}% (or text-only / reporter-linked)`,
      reviewCutoffDefault: TIER_REVIEW_MIN,
    },
    fiswgTiers: FISWG_TIERS,
    fiswgFeatures: FISWG_FEATURES,
  });
}

export async function POST(request) {
  try {
    const body = await request.json();

    if (body.targetReport && Array.isArray(body.candidateReports)) {
      const minConfidence = Math.max(
        TIER_REVIEW_MIN,
        typeof body.minConfidence === "number" ? body.minConfidence : TIER_REVIEW_MIN
      );

      if (AI_SERVICE_URL) {
        const targetType = body.targetReport.type === "sighting" ? "sighting" : "missing";
        const eligible = eligibleCandidates(body.targetReport, body.candidateReports);

        // Pre-warm the DeepFace container so cold starts don't drop the first pair.
        const health = await wakeAiService();
        let serviceReachable = health.reachable;
        let tryService = true;
        let scoredPairs = 0;
        let lastError = health.reachable ? null : health.reason;
        const matches = [];

        for (const candidate of eligible) {
          const missing = targetType === "missing" ? body.targetReport : candidate;
          const sighting = targetType === "sighting" ? body.targetReport : candidate;

          if (!checkHardFilters(missing, sighting).passed) continue;

          // The AI service supplies the DeepFace facial similarity; the combined 80/20
          // score, name check and review rules are applied in one place (lib/aiMatcher).
          let facialScore = null;
          if (tryService) {
            const svc = await tryFastApiMatch(missing, sighting);
            if (!svc || svc._error) {
              lastError = svc?._error || "unreachable";
              if (svc?._error === "http_401" || svc?._error === "network_error") {
                serviceReachable = false;
                tryService = false;
              }
            } else {
              serviceReachable = true;
              if (typeof svc.facialScore === "number" && svc.faceScored !== false) {
                facialScore = svc.facialScore;
                scoredPairs += 1;
              }
            }
          }
          const result = computeWeightedMatch(missing, sighting, facialScore);

          if (passesReviewCutoff(result, minConfidence)) {
            matches.push({
              ...result,
              missingReport: missing,
              sightingReport: sighting,
            });
          }
        }

        matches.sort((a, b) => b.overallConfidence - a.overallConfidence);
        return NextResponse.json({
          success: true,
          count: matches.length,
          matches,
          deepface: {
            configured: true,
            active: serviceReachable && health.deepfaceAvailable !== false,
            scoredPairs,
            error: serviceReachable ? null : lastError,
          },
        });
      }

      const matches = rankCandidatesForReport(
        body.targetReport,
        body.candidateReports,
        minConfidence
      );
      const scoredPairs = matches.filter((m) => m.faceVerified === true).length;
      return NextResponse.json({
        success: true,
        count: matches.length,
        matches,
        deepface: {
          configured: scoredPairs > 0,
          active: scoredPairs > 0,
          source: scoredPairs > 0 ? "stored_embeddings" : "none",
          scoredPairs,
          error: scoredPairs > 0 ? null : "No stored DeepFace embeddings on one or both reports",
        },
      });
    }

    const { missingReport, sightingReport } = body;
    if (!missingReport || !sightingReport) {
      return NextResponse.json(
        { error: "Provide { missingReport, sightingReport } or { targetReport, candidateReports }" },
        { status: 400 }
      );
    }

    const svc = await tryFastApiMatch(missingReport, sightingReport);
    const facialScore =
      svc && typeof svc.facialScore === "number" && svc.faceScored !== false ? svc.facialScore : null;
    const result = computeWeightedMatch(missingReport, sightingReport, facialScore);
    return NextResponse.json({
      success: true,
      result: {
        ...result,
        engine: facialScore !== null ? "fastapi-deepface-80-20" : "nextjs-80-20-text-only",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || "AI matching failed" },
      { status: 500 }
    );
  }
}
