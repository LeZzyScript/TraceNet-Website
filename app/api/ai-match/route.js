import { NextResponse } from "next/server";
import {
  checkHardFilters,
  computeWeightedMatch,
  rankCandidatesForReport,
  passesReviewCutoff,
  eligibleCandidates,
  isReporterLinked,
  FACE_MODELS,
  FACE_WEIGHT,
  PHYSICAL_WEIGHT,
  CONTEXT_WEIGHT,
  TIER_HIGH_MIN,
  TIER_REVIEW_MIN,
  FISWG_TIERS,
  FISWG_FEATURES,
} from "@/lib/aiMatcher";

const AI_SERVICE_URL = (process.env.NEXT_PUBLIC_AI_SERVICE_URL || "").trim();
// Pairs with stored faceData compare in milliseconds; pairs without it make the service
// download and embed photos (several seconds on CPU), so allow a generous timeout.
const MATCH_TIMEOUT_MS = Number(process.env.AI_MATCH_TIMEOUT_MS) || 25000;

async function tryFastApiMatch(missingReport, sightingReport) {
  if (!AI_SERVICE_URL) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MATCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${AI_SERVICE_URL.replace(/\/$/, "")}/match`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    pipeline: "Hard Filters -> DeepFace Ensemble Face Gate -> 65/20/15 Score -> Name Check -> Tiers",
    aiServiceConfigured: Boolean(AI_SERVICE_URL),
    faceModels: FACE_MODELS,
    formula: "0.65 * Face + 0.20 * Physical + 0.15 * Context (then Name Check adjustment)",
    weights: { face: FACE_WEIGHT, physical: PHYSICAL_WEIGHT, context: CONTEXT_WEIGHT },
    tiers: {
      high: `>= ${TIER_HIGH_MIN}%`,
      needs_review: `${TIER_REVIEW_MIN}% - ${TIER_HIGH_MIN - 1}%`,
      hidden: `< ${TIER_REVIEW_MIN}%`,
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

          let result = null;
          if (serviceReachable) {
            result = await tryFastApiMatch(missing, sighting);
            if (!result) serviceReachable = false;
          }
          if (!result) {
            result = computeWeightedMatch(missing, sighting);
          } else if (
            result.rejected &&
            result.rejectedStage === "face_gate" &&
            isReporterLinked(missing, sighting)
          ) {
            // Service could not verify the faces of a pair the reporter linked in the
            // mobile app: keep it for human review instead of dropping it.
            result = computeWeightedMatch(missing, sighting, {
              verified: false,
              distance: typeof result.faceDistance === "number" ? result.faceDistance : null,
              threshold: result.faceThreshold,
              reason: result.rejectedReasons?.[0],
            });
          }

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

    const fastApiResult = await tryFastApiMatch(missingReport, sightingReport);
    if (fastApiResult) {
      return NextResponse.json({
        success: true,
        result: fastApiResult,
      });
    }

    const fallbackResult = computeWeightedMatch(missingReport, sightingReport);
    return NextResponse.json({
      success: true,
      result: {
        ...fallbackResult,
        engine: "nextjs-gated-65-20-15-engine",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || "AI matching failed" },
      { status: 500 }
    );
  }
}
