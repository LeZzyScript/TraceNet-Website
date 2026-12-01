"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import RoleShell from "@/components/RoleShell";
import { portalOf } from "@/lib/portalLinks";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { dismissMatch, reviewMatch, submitCitizenMatchFeedback } from "@/lib/liveData";
import { computeWeightedMatch } from "@/lib/aiMatcher";

const OFFICIAL_ROLES = [
  "barangay_official",
  "barangay_admin",
  "ccpo_officer",
  "ccpo_admin",
  "admin",
];

function MatchAlertInner() {
  const searchParams = useSearchParams();
  const matchIdParam = searchParams.get("id");
  const { user, profile, role } = useAuth();
  const { live, loading, allReports, matches } = useLiveCases();

  const isOfficial = OFFICIAL_ROLES.includes(role);
  const portal = portalOf(role);

  const liveBundle = useMemo(() => {
    if (!live || !matches.length || !user) return null;

    const myReportIds = new Set(
      allReports.filter((r) => r.reportedByUid === user.uid).map((r) => r.id)
    );

    const eligibleMatches = isOfficial
      ? matches
      : matches.filter(
          (m) =>
            myReportIds.has(m.missingReportId) || myReportIds.has(m.sightingReportId)
        );

    if (!eligibleMatches.length) return null;

    const targetMatch = matchIdParam
      ? eligibleMatches.find((m) => m.id === matchIdParam)
      : eligibleMatches.find(
          (m) => m.status === "pending" || m.status === "pending_verification"
        ) || eligibleMatches[0];
    if (!targetMatch) return null;

    const missing = allReports.find((r) => r.id === targetMatch.missingReportId);
    const sighting = allReports.find((r) => r.id === targetMatch.sightingReportId);
    if (!missing || !sighting) return null;
    return { match: targetMatch, missing, sighting };
  }, [live, matches, allReports, matchIdParam, user, isOfficial]);

  const missingReport = liveBundle?.missing || {};
  const sightingReport = liveBundle?.sighting || {};

  const computed = useMemo(
    () =>
      computeWeightedMatch(
        missingReport,
        sightingReport,
        // With stored DeepFace faceData on both reports, recompute the ensemble verdict;
        // otherwise reuse the persisted facial score.
        missingReport?.faceData && sightingReport?.faceData
          ? null
          : liveBundle?.match?.facialScore ?? null
      ),
    [missingReport, sightingReport, liveBundle]
  );

  const isTextOnly =
    liveBundle?.match?.matchMode === "text_only_unverified" ||
    !missingReport?.photoUrl ||
    !sightingReport?.photoUrl;
  const facialScore = isTextOnly
    ? 0
    : liveBundle?.match?.facialScore ?? computed.facialScore ?? 0;
  const textScore = liveBundle?.match?.textScore ?? computed.textScore ?? 0;
  const nameConflict =
    liveBundle?.match?.nameConflict === true || computed.nameConflict === true;
  const nameCheckStatus =
    liveBundle?.match?.nameCheckStatus && liveBundle.match.nameCheckStatus !== "unknown"
      ? liveBundle.match.nameCheckStatus
      : computed.nameCheckStatus;
  const matchFlags =
    liveBundle?.match?.flags?.length
      ? liveBundle.match.flags
      : computed.flags || [];
  const weightedOverall =
    liveBundle?.match?.confidence != null
      ? Number(liveBundle.match.confidence)
      : computed.overallConfidence;
  const displayOverall = weightedOverall.toFixed(1);
  const matchTier =
    liveBundle?.match?.matchTier ||
    (weightedOverall >= 85 ? "high" : weightedOverall >= 70 ? "needs_review" : "hidden");
  const matchTierLabel =
    matchTier === "high"
      ? "High Likelihood (≥85%)"
      : matchTier === "needs_review"
        ? liveBundle?.match?.matchMode === "reporter_linked"
          ? "Possible Match · Linked by reporter, face not yet scored"
          : "Possible Match — needs official review"
        : "Unlikely";

  const matchedAttributes = liveBundle?.match?.matchedAttributes?.length
    ? liveBundle.match.matchedAttributes
    : computed.matchedAttributes;

  const [reviewerNotes, setReviewerNotes] = useState("");
  const [citizenNote, setCitizenNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [officialResult, setOfficialResult] = useState(null);
  const [citizenResult, setCitizenResult] = useState(null);

  const actor = user
    ? {
        uid: user.uid,
        name: profile?.name || user.displayName || user.email || "Official",
        station: profile?.station || "",
        barangay: profile?.barangay || "",
      }
    : null;

  async function handleConfirmMatch() {
    if (!isOfficial || !liveBundle?.match?.id || !user) return;
    setSubmitting(true);
    setActionError("");
    try {
      await reviewMatch(
        liveBundle.match.id,
        "confirmed",
        actor,
        { reviewerNotes: reviewerNotes.trim() },
        { missingReport, sightingReport }
      );
      setOfficialResult("confirmed");
    } catch (e) {
      setActionError(e?.message || "Could not confirm match. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDismissMatch() {
    if (!isOfficial || !liveBundle?.match?.id || !user) return;
    setSubmitting(true);
    setActionError("");
    try {
      await dismissMatch(liveBundle.match.id);
      setOfficialResult("dismissed");
    } catch (e) {
      setActionError(e?.message || "Could not dismiss match. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCitizenFeedback(feedback) {
    if (!liveBundle?.match?.id || !user) return;
    setSubmitting(true);
    setActionError("");
    try {
      await submitCitizenMatchFeedback(
        liveBundle.match.id,
        feedback,
        user,
        citizenNote
      );
      setCitizenResult(feedback);
    } catch {
      setActionError("Could not send your response to authorities. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-8 text-center text-sm text-ink-500">
          Loading AI match details...
        </Card>
      </div>
    );
  }

  if (officialResult === "dismissed") {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-slate-100 text-ink-400 text-3xl mx-auto flex items-center justify-center">
            ✕
          </div>
          <h2 className="font-head font-extrabold text-xl text-navy-900">
            Match Dismissed
          </h2>
          <p className="text-sm text-ink-500 max-w-md mx-auto">
            This candidate match has been dismissed and removed from active AI alerts.
          </p>
          <div className="pt-4">
            <Button href={portal.alerts.href} variant="outline">
              Back to {portal.alerts.label}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!liveBundle) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-8 text-center space-y-3">
          <div className="text-3xl">🤖</div>
          <h2 className="font-head font-extrabold text-xl text-navy-900">
            No Pending AI Match Alerts
          </h2>
          <p className="text-sm text-ink-500 max-w-md mx-auto">
            When the 80/20 AI matching engine detects a candidate pair for one of your
            reports, the side-by-side comparison will appear here.
          </p>
          <div className="pt-2">
            <Button href={portal.home} variant="outline">
              Return to Dashboard
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const recordedCitizenFeedback = citizenResult || liveBundle.match.citizenFeedback;

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4">
        <Link href={portal.alerts.href} className="text-xs font-bold text-ink-500 hover:text-navy-900">
          ← Back to {portal.alerts.label}
        </Link>
      </div>

      <div className="text-center mb-6">
        <h1 className="font-head font-extrabold text-2xl text-navy-900">
          {isOfficial ? "AI Match Alert & Forensic Verification" : "AI Match Alert"}
        </h1>
        <p className="text-sm text-ink-500 mt-1">
          80% Facial Recognition (FaceNet 512-d) + 20% NLP Description Matching (spaCy)
        </p>
      </div>

      {actionError && (
        <div className="mb-4 rounded-md bg-red-50 border border-[#F3C6C6] text-danger text-xs font-semibold px-4 py-3">
          {actionError}
        </div>
      )}

      {officialResult === "confirmed" ? (
        <Card className="p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-success text-3xl mx-auto flex items-center justify-center">
            ✓
          </div>
          <h2 className="font-head font-extrabold text-xl text-navy-900">
            Match Officially Confirmed
          </h2>
          <p className="text-sm text-ink-500 max-w-md mx-auto">
            You confirmed the match for{" "}
            <strong>
              {missingReport.name} (Case {missingReport.caseCode})
            </strong>
            . The reporter and authorities have been notified.
          </p>
          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <Button href={`/case-status?id=${liveBundle.missing.id}`} variant="primary">
              View Case Progress Timeline
            </Button>
            <Button href={portal.alerts.href} variant="outline">
              Back to {portal.alerts.label}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <div
                className={`inline-flex items-center gap-2 text-xs font-extrabold px-3.5 py-1.5 rounded-full ${
                  isTextOnly
                    ? "bg-amber-100 text-amber-800"
                    : "bg-teal-100 text-[#0E8FA3]"
                }`}
              >
                {isTextOnly
                  ? "⚠ Text-Only Preliminary Match — Photo Verification Required"
                  : `✨ AI Facial & Description Match — ${displayOverall}% Confidence`}
              </div>
              <span className="text-xs font-mono text-ink-400">
                Match #{liveBundle.match.id.slice(-4).toUpperCase()}
              </span>
            </div>

            {isTextOnly && (
              <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <strong>Photo Verification Required:</strong> One or both reports do not have
                a photo attached, so facial recognition was not run (0% facial score).
              </div>
            )}

            <div className="flex items-center gap-3 sm:gap-4 mb-6">
              <div className="flex-1 text-center p-3.5 rounded-lg bg-paper border border-line">
                {missingReport.photoUrl ? (
                  <img
                    src={missingReport.photoUrl}
                    alt={missingReport.name}
                    className="w-24 h-24 mx-auto rounded-md object-cover shadow-sm border border-brand-200"
                  />
                ) : (
                  <div className="w-24 h-24 mx-auto rounded-md bg-brand-100 flex items-center justify-center text-3xl text-brand-600 shadow-sm">
                    👤
                  </div>
                )}
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-brand-600 mt-2">
                  Missing Report
                </div>
                <div className="text-sm font-bold text-navy-900 mt-0.5">
                  {missingReport.name}
                </div>
                <div className="text-xs text-ink-400">{missingReport.location}</div>
              </div>

              <div className="text-brand-600 font-extrabold text-xl shrink-0">↔</div>

              <div className="flex-1 text-center p-3.5 rounded-lg bg-paper border border-line">
                {sightingReport.photoUrl ? (
                  <img
                    src={sightingReport.photoUrl}
                    alt={sightingReport.name}
                    className="w-24 h-24 mx-auto rounded-md object-cover shadow-sm border border-teal-200"
                  />
                ) : (
                  <div className="w-24 h-24 mx-auto rounded-md bg-teal-100 flex items-center justify-center text-3xl text-teal-700 shadow-sm">
                    ❔
                  </div>
                )}
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0E8FA3] mt-2">
                  Found / Sighting
                </div>
                <div className="text-sm font-bold text-navy-900 mt-0.5">
                  {sightingReport.name}
                </div>
                <div className="text-xs text-ink-400">{sightingReport.location}</div>
              </div>
            </div>

            <div className="bg-slate-50 border border-line rounded-lg p-4 mb-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-ink-500">
                    AI Similarity Breakdown (80% Face / 20% Description)
                  </span>
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                      matchTier === "high"
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : matchTier === "needs_review"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                  >
                    {matchTierLabel}
                  </span>
                </div>
                <span className="text-lg font-extrabold font-head text-brand-600">
                  {displayOverall}%
                </span>
              </div>

              {nameConflict && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-800">
                  ⚠ Name conflict – check: Both reports list clearly different names (score adjusted ×0.60 for verification).
                </div>
              )}

              {!nameConflict && nameCheckStatus === "similar" && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                  ✓ Name check bonus applied (+10%): Names match or share a compatible nickname.
                </div>
              )}

              {matchFlags.filter((f) => f !== "Name conflict – check").length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                  {matchFlags.filter((f) => f !== "Name conflict – check").join(" · ")}
                </div>
              )}

              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-navy-900">Facial Similarity — DeepFace FaceNet (80% weight)</span>
                  <span className="text-[#0E8FA3] font-mono">{facialScore.toFixed(1)}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-teal-500 rounded-full transition-all"
                    style={{ width: `${Math.min(100, facialScore)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-navy-900">Description Similarity — spaCy NLP (20% weight)</span>
                  <span className="text-brand-600 font-mono">{textScore.toFixed(1)}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-brand-600 rounded-full transition-all"
                    style={{ width: `${Math.min(100, textScore)}%` }}
                  />
                </div>
              </div>
            </div>

            {matchedAttributes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {matchedAttributes.map((attr) => (
                  <span
                    key={attr}
                    className="text-xs font-bold bg-paper border border-line rounded-full px-3 py-1.5 text-ink-700"
                  >
                    {attr}
                  </span>
                ))}
              </div>
            )}
          </Card>

          {!isOfficial ? (
            <Card className="p-6 space-y-4">
              <div>
                <h2 className="font-head font-extrabold text-base text-navy-900">
                  Your Assessment
                </h2>
                <p className="text-xs text-ink-500 mt-0.5 leading-relaxed">
                  AI similarity scores are recommendations only. Your response is sent directly
                  to Barangay officials and CCPO — only authorized personnel can officially
                  confirm or dismiss a match.
                </p>
              </div>

              {liveBundle.match.status === "confirmed" ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 font-semibold">
                  ✓ This match has been officially confirmed by authorized Barangay / CCPO
                  personnel.
                </div>
              ) : recordedCitizenFeedback ? (
                <div className="rounded-lg bg-brand-50 border border-brand-200 p-4 space-y-2">
                  <div className="text-xs font-extrabold text-navy-900">
                    {recordedCitizenFeedback === "possible_match"
                      ? "✓ Reported as Possible Match"
                      : "Marked as Not a Match"}
                  </div>
                  <p className="text-xs text-ink-600">
                    Your response has been forwarded to Barangay {missingReport.barangay} and
                    CCPO for official verification.
                  </p>
                  <div className="pt-1">
                    <Button href={`/case-status?id=${missingReport.id}`} variant="outline" className="!py-2 !px-4 !text-xs">
                      Track Case Status
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-navy-900 mb-1">
                      Additional note for Barangay / CCPO (optional)
                    </label>
                    <textarea
                      rows={2}
                      value={citizenNote}
                      onChange={(e) => setCitizenNote(e.target.value)}
                      placeholder="Share recognizing details such as clothing, eyeglasses, or distinguishing marks..."
                      className="w-full rounded-md border border-line bg-paper px-3 py-2 text-xs text-navy-900 focus:outline-none focus:border-brand-600"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <Button
                      type="button"
                      onClick={() => handleCitizenFeedback("possible_match")}
                      variant="primary"
                      className="flex-1 text-sm py-3"
                      disabled={submitting}
                    >
                      {submitting ? "Sending..." : "Report as Possible Match"}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleCitizenFeedback("not_a_match")}
                      variant="outline"
                      className="flex-1 text-sm py-3 !text-ink-700"
                      disabled={submitting}
                    >
                      Not a Match
                    </Button>
                  </div>
                </>
              )}

              <div className="pt-3 border-t border-line flex items-start gap-2 text-[11px] text-ink-400 leading-relaxed">
                <span className="text-sm shrink-0">🔒</span>
                <span>
                  <strong>RA 10173 (Data Privacy Act of 2012):</strong> Photographs and facial
                  embeddings are used solely for missing-person identification and are purged
                  upon case resolution.
                </span>
              </div>
            </Card>
          ) : (
            <Card className="p-6">
              {liveBundle.match.citizenFeedback && (
                <div className="mb-4 rounded-lg bg-brand-50 border border-brand-200 px-3.5 py-2.5 text-xs text-navy-900">
                  <strong>Citizen Response:</strong>{" "}
                  {liveBundle.match.citizenFeedback === "possible_match"
                    ? "Reported as Possible Match"
                    : "Marked as Not a Match"}
                  {liveBundle.match.citizenFeedbackNote
                    ? ` — "${liveBundle.match.citizenFeedbackNote}"`
                    : ""}
                </div>
              )}

              <div className="mb-4">
                <h2 className="font-head font-extrabold text-base text-navy-900">
                  Official Match Verification
                </h2>
                <p className="text-xs text-ink-500 mt-0.5">
                  Confirm this match to notify the reporter, or dismiss it if the reports do not match.
                </p>
              </div>

              {liveBundle.match.status === "confirmed" && (
                <div className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                  ✓ This match is already confirmed.
                </div>
              )}

              {!(liveBundle.match.faceVerified === true && Number(facialScore || 0) > 0) &&
                liveBundle.match.status !== "confirmed" && (
                  <div className="mb-4 rounded-lg bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                    ⚠ DeepFace facial score is 0% (AI facial verification not completed yet). Match
                    confirmation is locked until DeepFace scores both photos.
                  </div>
                )}

              <div className="mb-5">
                <label className="block text-xs font-bold text-navy-900 mb-1">
                  Verification Remarks (Optional)
                </label>
                <textarea
                  rows={2}
                  value={reviewerNotes}
                  onChange={(e) => setReviewerNotes(e.target.value)}
                  placeholder="Add verification notes for the case record..."
                  className="w-full rounded-md border border-line bg-paper px-3 py-2 text-xs text-navy-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  type="button"
                  onClick={handleConfirmMatch}
                  variant="primary"
                  className="flex-1 text-sm py-3"
                  disabled={
                    submitting ||
                    liveBundle.match.status === "confirmed" ||
                    !(liveBundle.match.faceVerified === true && Number(facialScore || 0) > 0)
                  }
                >
                  {submitting
                    ? "Saving Verification..."
                    : liveBundle.match.status === "confirmed"
                    ? "✓ Match Confirmed"
                    : "✓ Confirm Match"}
                </Button>
                <Button
                  type="button"
                  onClick={handleDismissMatch}
                  variant="outline"
                  className="flex-1 text-sm py-3 !text-ink-700 hover:!bg-red-50 hover:!border-danger hover:!text-danger"
                  disabled={submitting}
                >
                  {submitting ? "Dismissing..." : "✕ Dismiss Match"}
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export default function MatchAlertPage() {
  return (
    <RoleShell
      barangayNav="alerts"
      title="AI Match Comparison"
      subtitle="80% DeepFace face + 20% description · side-by-side verification"
    >
      <Suspense
        fallback={
          <div className="text-sm text-ink-500 text-center py-10">
            Loading AI Match Alert...
          </div>
        }
      >
        <MatchAlertInner />
      </Suspense>
    </RoleShell>
  );
}
