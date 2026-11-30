"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { reviewMatch, submitCitizenMatchFeedback } from "@/lib/liveData";
import {
  computeWeightedMatch,
  FISWG_FEATURES,
  FISWG_TIERS,
  recommendFiswgTier,
} from "@/lib/aiMatcher";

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
  const { user, role } = useAuth();
  const { live, loading, allReports, matches } = useLiveCases();

  const isOfficial = OFFICIAL_ROLES.includes(role);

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
  const physicalScore =
    liveBundle?.match?.physicalScore ?? computed.physicalScore ?? liveBundle?.match?.textScore ?? 0;
  const contextScore = liveBundle?.match?.contextScore ?? computed.contextScore ?? 0;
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
      ? "High Confidence (≥85%)"
      : matchTier === "needs_review"
        ? liveBundle?.match?.matchMode === "reporter_linked"
          ? "Needs Review · Linked by reporter, face not verified"
          : "Needs Review"
        : "Hidden (<70%)";

  const matchedAttributes = liveBundle?.match?.matchedAttributes?.length
    ? liveBundle.match.matchedAttributes
    : computed.matchedAttributes;

  const defaultTier =
    liveBundle?.match?.fiswgTier || recommendFiswgTier(weightedOverall).tier;

  const [selectedTier, setSelectedTier] = useState(defaultTier);
  const [checkedFeatures, setCheckedFeatures] = useState([
    "craniofacial",
    "ocular",
    "marks",
  ]);
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [citizenNote, setCitizenNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [officialResult, setOfficialResult] = useState(null);
  const [citizenResult, setCitizenResult] = useState(null);

  function toggleFeature(featureId) {
    setCheckedFeatures((prev) =>
      prev.includes(featureId)
        ? prev.filter((id) => id !== featureId)
        : [...prev, featureId]
    );
  }

  async function handleOfficialDecision(decision) {
    if (!isOfficial || !liveBundle?.match?.id || !user) return;
    setSubmitting(true);
    setActionError("");
    try {
      await reviewMatch(liveBundle.match.id, decision, user, {
        fiswgTier: selectedTier,
        fiswgFeatures: checkedFeatures,
        reviewerNotes: reviewerNotes.trim(),
      });
      setOfficialResult(decision);
    } catch {
      setActionError("Could not save verification decision. Please try again.");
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

  const activeTierObj =
    FISWG_TIERS.find((t) => t.tier === selectedTier) || FISWG_TIERS[3];

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-8 text-center text-sm text-ink-500">
          Loading AI match details...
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
            <Button href="/dashboard" variant="outline">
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
        <Link href="/alerts" className="text-xs font-bold text-ink-500 hover:text-navy-900">
          ← Back to Alerts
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
            Match Officially Confirmed ({activeTierObj.label})
          </h2>
          <p className="text-sm text-ink-500 max-w-md mx-auto">
            You confirmed the match for{" "}
            <strong>
              {missingReport.name} (Case {missingReport.caseCode})
            </strong>{" "}
            with <strong>{checkedFeatures.length} FISWG morphological landmarks</strong>{" "}
            verified. Family and CCPO have been notified.
          </p>
          <div className="pt-4">
            <Button href={`/case-status?id=${liveBundle.missing.id}`} variant="primary">
              View Case Progress Timeline
            </Button>
          </div>
        </Card>
      ) : officialResult === "needs_review" ? (
        <Card className="p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-slate-100 text-ink-400 text-3xl mx-auto flex items-center justify-center">
            ✕
          </div>
          <h2 className="font-head font-extrabold text-xl text-navy-900">
            Flagged / Dismissed ({activeTierObj.label})
          </h2>
          <p className="text-sm text-ink-500 max-w-md mx-auto">
            This candidate match has been logged under <strong>{activeTierObj.label}</strong>.
          </p>
          <div className="pt-4">
            <Button href="/dashboard" variant="outline">
              Return to Dashboard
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
                    Gated AI Similarity Breakdown (65 / 20 / 15)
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
                  <span className="text-navy-900">Facial Similarity — DeepFace Gate (65% weight)</span>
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
                  <span className="text-navy-900">Physical Attributes — Build, Hair, Marks (20% weight)</span>
                  <span className="text-brand-600 font-mono">{physicalScore.toFixed(1)}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-brand-600 rounded-full transition-all"
                    style={{ width: `${Math.min(100, physicalScore)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs font-bold mb-1">
                  <span className="text-navy-900">Context — Distance &amp; Days Apart (15% weight)</span>
                  <span className="text-indigo-600 font-mono">{contextScore.toFixed(1)}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full transition-all"
                    style={{ width: `${Math.min(100, contextScore)}%` }}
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

              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="font-head font-extrabold text-base text-navy-900">
                    FISWG Morphological Evaluation Rubric
                  </h2>
                  <p className="text-xs text-ink-500">
                    Authorized Barangay / CCPO verification required before confirming match
                  </p>
                </div>
                <span
                  className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full border ${activeTierObj.badgeClass}`}
                >
                  {activeTierObj.label}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
                {FISWG_FEATURES.map((feat) => {
                  const checked = checkedFeatures.includes(feat.id);
                  return (
                    <label
                      key={feat.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? "bg-brand-50/60 border-brand-600/40"
                          : "bg-paper border-line hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFeature(feat.id)}
                        className="mt-0.5 rounded border-line text-brand-600 focus:ring-brand-600"
                      />
                      <div>
                        <div className="text-xs font-bold text-navy-900">{feat.label}</div>
                        <div className="text-[11px] text-ink-400 leading-snug">{feat.hint}</div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="mb-4">
                <div className="text-xs font-bold text-navy-900 mb-2">
                  Select FISWG Forensic Conclusion Tier (1–5)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                  {FISWG_TIERS.map((t) => {
                    const active = selectedTier === t.tier;
                    return (
                      <button
                        key={t.tier}
                        type="button"
                        onClick={() => setSelectedTier(t.tier)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          active
                            ? "bg-navy-900 text-white border-navy-900 shadow-sm"
                            : "bg-paper text-ink-700 border-line hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold">Tier {t.tier}</span>
                          <span
                            className={`text-[10px] font-mono ${
                              active ? "text-teal-300" : "text-ink-400"
                            }`}
                          >
                            {t.range}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-1 line-clamp-1 ${
                            active ? "text-white/90" : "text-navy-900"
                          }`}
                        >
                          {t.label.replace(/^Tier \d — /, "")}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-ink-500 mt-2 bg-slate-50 border border-line rounded px-3 py-2">
                  <strong>{activeTierObj.label}:</strong> {activeTierObj.description}
                </p>
              </div>

              <div className="mb-5">
                <label className="block text-xs font-bold text-navy-900 mb-1">
                  Morphological Verification Remarks (Optional)
                </label>
                <textarea
                  rows={2}
                  value={reviewerNotes}
                  onChange={(e) => setReviewerNotes(e.target.value)}
                  placeholder="Note matching ocular spacing, eyeglasses frame, or clothing correspondence..."
                  className="w-full rounded-md border border-line bg-paper px-3 py-2 text-xs text-navy-900 focus:outline-none focus:border-brand-600"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  type="button"
                  onClick={() => handleOfficialDecision("confirmed")}
                  variant="primary"
                  className="flex-1 text-sm py-3"
                  disabled={submitting}
                >
                  {submitting ? "Saving Verification..." : "✓ Confirm Match"}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleOfficialDecision("needs_review")}
                  variant="outline"
                  className="flex-1 text-sm py-3 !text-ink-700 hover:!bg-red-50 hover:!border-danger hover:!text-danger"
                  disabled={submitting}
                >
                  Dismiss / Flag for Manual Review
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
    <DashboardShell>
      <Suspense
        fallback={
          <div className="text-sm text-ink-500 text-center py-10">
            Loading AI Match Alert...
          </div>
        }
      >
        <MatchAlertInner />
      </Suspense>
    </DashboardShell>
  );
}
