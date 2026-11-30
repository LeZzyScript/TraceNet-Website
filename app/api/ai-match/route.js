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

const AI_SERVICE_URL = (process.env.NEXT_PUBLIC_AI_SERVICE_URL || "").trim();
// Server-only shared secret (never NEXT_PUBLIC_): the AI service rejects requests without it.
const AI_SERVICE_KEY = (process.env.AI_SERVICE_KEY || "").trim();
const serviceHeaders = () => ({
  "Content-Type": "application/json",
  ...(AI_SERVICE_KEY ? { "X-TraceNet-Key": AI_SERVICE_KEY } : {}),
});
// DeepFace downloads and embeds both photos on CPU (several seconds), so allow time.
const MATCH_TIMEOUT_MS = Number(process.env.AI_MATCH_TIMEOUT_MS) || 25000;

async function tryFastApiMatch(missingReport, sightingReport) {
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
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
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

        let serviceReachable = true;
        const matches = [];
        for (const candidate of eligible) {
          const missing = targetType === "missing" ? body.targetReport : candidate;
          const sighting = targetType === "sighting" ? body.targetReport : candidate;

          if (!checkHardFilters(missing, sighting).passed) continue;

          // The AI service supplies the DeepFace facial similarity; the combined 80/20
          // score, name check and review rules are applied in one place (lib/aiMatcher).
          let facialScore = null;
          if (serviceReachable) {
            const svc = await tryFastApiMatch(missing, sighting);
            if (!svc) serviceReachable = false;
            else if (typeof svc.facialScore === "number" && svc.faceScored !== false) {
              facialScore = svc.facialScore;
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
        });
      }

      const matches = rankCandidatesForReport(
        body.targetReport,
        body.candidateReports,
        minConfidence
      );
      return NextResponse.json({
        success: true,
        count: matches.length,
        matches,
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
