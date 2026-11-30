"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import { reviewMatch, runAiScanAndPersistMatches } from "@/lib/liveData";
import { FISWG_FEATURES, FISWG_TIERS, matchLikelihoodStyle, recommendFiswgTier } from "@/lib/aiMatcher";
import { formatStation, isReportForStation } from "@/lib/ccpoStations";

function Avatar({ photoUrl, initials, className }) {
  if (photoUrl) {
    return <img src={photoUrl} alt="" className={`${className} object-cover`} />;
  }
  return <div className={className}>{initials}</div>;
}

function CCPOAlertsInner() {
  const searchParams = useSearchParams();
  const initialMatchId = searchParams.get("id");
  const {
    configured,
    authLoading,
    live,
    loading,
    error,
    user,
    profile,
    allReports,
    matches,
  } = useLiveCases(["ccpo_admin", "ccpo_officer"]);

  const myStation = formatStation(profile?.station, "");
  const hasStation = myStation.number != null;
  const [scope, setScope] = useState("station");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(initialMatchId);
  const [fiswgTier, setFiswgTier] = useState(null);
  const [selectedFeatures, setSelectedFeatures] = useState([]);
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const actor = user
    ? {
        uid: user.uid,
        name: profile?.name || user.displayName || user.email,
        station: profile?.station || "",
      }
    : null;

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  // "My station" inbox: matches a barangay sent to this station for FISWG review, plus
  // matches on reports the barangays forwarded to this station.
  const enriched = useMemo(() => {
    if (!live) return [];
    return matches
      .filter((m) => m.status === "confirmed" || m.matchTier !== "hidden" || (m.confidence || 0) >= 70)
      .map((m) => ({
        match: m,
        missing: allReports.find((r) => r.id === m.missingReportId) || null,
        sighting: allReports.find((r) => r.id === m.sightingReportId) || null,
      }))
      .filter((item) => {
        if (!hasStation || scope !== "station") return true;
        const m = item.match;
        if (m.escalatedToCcpo && m.escalatedToStationNumber != null) {
          return m.escalatedToStationNumber === myStation.number;
        }
        return (
          (item.missing && isReportForStation(item.missing, profile?.station)) ||
          (item.sighting && isReportForStation(item.sighting, profile?.station))
        );
      })
      .sort(
        (a, b) =>
          Number(b.match.escalatedToCcpo && b.match.status !== "confirmed") -
            Number(a.match.escalatedToCcpo && a.match.status !== "confirmed") ||
          (b.match.confidence || 0) - (a.match.confidence || 0)
      );
  }, [live, matches, allReports, hasStation, scope, myStation.number, profile?.station]);

  const filtered = useMemo(() => {
    return enriched.filter(({ match }) => {
      if (filter === "pending") {
        return match.status === "pending" || match.status === "pending_verification";
      }
      if (filter === "confirmed") return match.status === "confirmed";
      if (filter === "review") return match.status === "needs_review";
      return true;
    });
  }, [enriched, filter]);

  const activeItem =
    filtered.find((item) => item.match.id === selectedId) ||
    enriched.find((item) => item.match.id === selectedId) ||
    filtered[0] ||
    null;

  const activeTier =
    fiswgTier ||
    activeItem?.match.fiswgTier ||
    (activeItem ? recommendFiswgTier(activeItem.match.confidence || 0).tier : 2);

  function selectMatch(item) {
    setSelectedId(item.match.id);
    setFiswgTier(item.match.fiswgTier || recommendFiswgTier(item.match.confidence || 0).tier);
    setSelectedFeatures(Array.isArray(item.match.fiswgFeatures) ? item.match.fiswgFeatures : []);
    setReviewerNotes(item.match.reviewerNotes || "");
  }

  function toggleFeature(feature) {
    setSelectedFeatures((prev) =>
      prev.includes(feature) ? prev.filter((f) => f !== feature) : [...prev, feature]
    );
  }

  async function handleReview(decision) {
    if (!activeItem || !live || busy) return;
    setBusy(true);
    try {
      await reviewMatch(
        activeItem.match.id,
        decision,
        actor,
        {
          fiswgTier: activeTier,
          fiswgFeatures: selectedFeatures,
          reviewerNotes,
        },
        {
          missingReport: activeItem.missing,
          sightingReport: activeItem.sighting,
        }
      );
      showToast(
        decision === "confirmed"
          ? "AI match officially confirmed — reporting user and barangay have been notified."
          : "AI match marked for manual field review."
      );
    } catch {
      showToast("Could not save match decision. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCitywideScan() {
    if (!live || busy || allReports.length === 0) return;
    setBusy(true);
    try {
      let createdTotal = 0;
      const existing = [...matches];
      for (const missing of allReports.filter((r) => r.type === "missing" && r.status !== "resolved" && r.status !== "dismissed")) {
        const created = await runAiScanAndPersistMatches(missing, allReports, existing, 70);
        createdTotal += created.length;
        for (const c of created) {
          existing.push({
            missingReportId: c.missingReportId,
            sightingReportId: c.sightingReportId,
          });
        }
      }
      showToast(
        createdTotal > 0
          ? `Citywide AI Scan queued ${createdTotal} new candidate match(es) for review.`
          : "Citywide AI Scan complete — no new candidate matches."
      );
    } catch {
      showToast("AI Scan failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CCPOShell
      title="AI Match Alerts & FISWG Verification"
      subtitle="Cebu City Police Office · 80% DeepFace Facial + 20% spaCy NLP Candidate Review"
    >
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#1967D2]">
          ✓ {toast}
        </div>
      )}

      <DataModeBanner
        live={live}
        loading={loading}
        error={error}
        configured={configured}
        authLoading={authLoading}
        loginHref="/ccpo/login"
      />

      {hasStation && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3 mb-3 flex flex-wrap items-center gap-2 shadow-xs">
          <div className="flex gap-1 bg-slate-100/80 p-1 rounded-xl">
            {[
              { id: "station", label: `${myStation.short} inbox` },
              { id: "city", label: "Citywide" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  scope === t.id ? "bg-[#0B2240] text-white shadow-xs" : "text-slate-600 hover:bg-white/60"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            {scope === "station"
              ? "Matches barangays sent to your station for FISWG review, and matches on cases forwarded to you."
              : "All AI match candidates across Cebu City."}
          </span>
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 mb-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          {[
            { id: "all", label: `All Alerts (${enriched.length})` },
            {
              id: "pending",
              label: `Pending (${
                enriched.filter(
                  (x) => x.match.status === "pending" || x.match.status === "pending_verification"
                ).length
              })`,
            },
            {
              id: "confirmed",
              label: `Confirmed (${enriched.filter((x) => x.match.status === "confirmed").length})`,
            },
            {
              id: "review",
              label: `Manual Review (${enriched.filter((x) => x.match.status === "needs_review").length})`,
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                filter === t.id
                  ? "bg-[#1967D2] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={busy || !live || allReports.length === 0}
          onClick={handleCitywideScan}
          className="px-4 py-2 rounded-xl bg-[#0B2240] hover:bg-[#16355D] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
        >
          {busy ? "Scanning…" : "✨ Run Citywide 80/20 AI Scan"}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-xs">
          <div className="text-2xl">🔔</div>
          <div className="font-bold text-sm text-[#0B2240]">No AI match alerts in this filter</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {loading
              ? "Loading live AI match candidates..."
              : "Candidate pairs generated by the 80/20 DeepFace + spaCy matching pipeline will appear here for FISWG verification."}
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
            {filtered.map((item) => {
              const { match, missing, sighting } = item;
              const active = activeItem?.match.id === match.id;
              return (
                <button
                  key={match.id}
                  type="button"
                  onClick={() => selectMatch(item)}
                  className={`w-full text-left bg-white rounded-2xl border p-4 shadow-xs transition-all cursor-pointer ${
                    active
                      ? "border-[#1967D2] ring-2 ring-blue-100"
                      : "border-slate-200/80 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-extrabold text-[#1967D2]">
                      {match.confidence}% Weighted Match
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        match.status === "confirmed"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : match.status === "needs_review"
                          ? "bg-slate-100 text-slate-600"
                          : "bg-amber-50 text-amber-700 border border-amber-200"
                      }`}
                    >
                      {match.status === "confirmed"
                        ? "Confirmed"
                        : match.status === "needs_review"
                        ? "Manual Review"
                        : "Pending"}
                    </span>
                  </div>
                  <div className="font-bold text-xs text-[#0B2240] truncate">
                    {missing?.name || "Missing Person"} ↔ {sighting?.name || "Sighting Report"}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    Brgy. {missing?.barangay || "Unassigned"} · Sighted at{" "}
                    {sighting?.location || sighting?.barangay || "Cebu City"}
                  </div>
                  {match.escalatedToCcpo && (
                    <div className="mt-2 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#0B2240] text-white">
                      Sent by Brgy. {match.escalatedFromBarangay || "—"} for FISWG review
                    </div>
                  )}
                  {match.citizenFeedback && (
                    <div className="mt-2 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#1967D2] border border-blue-200">
                      Citizen feedback:{" "}
                      {match.citizenFeedback === "possible_match"
                        ? "Reported Possible Match"
                        : "Marked Not a Match"}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7">
            {activeItem && (() => {
              const style = matchLikelihoodStyle(activeItem.match.confidence, activeItem.match.status);
              return (
              <div className="space-y-4">
                <div className={`${style.banner} border rounded-2xl px-5 py-4 flex items-center justify-between shadow-xs`}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`${style.title} font-extrabold text-xs sm:text-sm`}>
                        AI Candidate Match (80% Face + 20% Description)
                      </span>
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${style.badge}`}
                      >
                        {style.label}
                      </span>
                      {activeItem.match.nameConflict && (
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300">
                          ⚠ Name conflict – check
                        </span>
                      )}
                    </div>
                    <div className={`text-[11px] ${style.sub} mt-0.5`}>
                      {activeItem.match.formula ||
                        `0.80 × ${activeItem.match.facialScore ?? 0}% (Face) + 0.20 × ${activeItem.match.textScore ?? 0}% (Description)`}
                    </div>
                  </div>
                  <div className={`text-2xl font-head font-extrabold ${style.scoreText}`}>
                    {activeItem.match.confidence}%
                  </div>
                </div>

                {activeItem.match.escalatedToCcpo && (
                  <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 text-xs text-[#0B2240] space-y-1">
                    <div className="font-bold">
                      Sent by Brgy. {activeItem.match.escalatedFromBarangay || "—"} to{" "}
                      {formatStation(activeItem.match.escalatedToStation).short || "CCPO"}
                      {activeItem.match.escalatedAt
                        ? ` · ${activeItem.match.escalatedAt.toLocaleString()}`
                        : ""}
                    </div>
                    <div className="text-slate-600">
                      The barangay couldn&apos;t settle this match. Compare the faces with the FISWG
                      rubric below, then confirm or mark for field review.
                    </div>
                    {activeItem.match.escalationNote && (
                      <div className="italic text-slate-600">
                        &ldquo;{activeItem.match.escalationNote}&rdquo;
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-center">
                      <span className="inline-block text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-blue-100 text-[#1967D2] mb-2.5">
                        Missing Person
                      </span>
                      <Avatar
                        photoUrl={activeItem.missing?.photoUrl}
                        initials={(activeItem.missing?.name || "MP").slice(0, 2).toUpperCase()}
                        className="w-16 h-16 rounded-full bg-blue-100 border border-blue-200 mx-auto mb-2.5 flex items-center justify-center text-lg font-extrabold text-[#0B2240]"
                      />
                      <div className="font-bold text-sm text-[#0B2240]">
                        {activeItem.missing?.name || "Unknown"}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {activeItem.missing?.location || "Cebu City"}
                      </div>
                      {activeItem.missing?.id && (
                        <Link
                          href={`/case-status?id=${activeItem.missing.id}`}
                          className="mt-2 inline-block text-[11px] font-bold text-[#1967D2] hover:underline"
                        >
                          View Case →
                        </Link>
                      )}
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-center">
                      <span className="inline-block text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 mb-2.5">
                        Found / Sighting
                      </span>
                      <Avatar
                        photoUrl={activeItem.sighting?.photoUrl}
                        initials={(activeItem.sighting?.name || "UF").slice(0, 2).toUpperCase()}
                        className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-200 mx-auto mb-2.5 flex items-center justify-center text-lg font-extrabold text-emerald-800"
                      />
                      <div className="font-bold text-sm text-[#0B2240]">
                        {activeItem.sighting?.name || "Unidentified Person"}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {activeItem.sighting?.location || "Cebu City"}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 text-xs">
                    <div className="font-extrabold text-[#0B2240]">
                      FISWG Morphological Verification Rubric (Police Investigator)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {FISWG_TIERS.map((t) => (
                        <button
                          key={t.tier}
                          type="button"
                          onClick={() => setFiswgTier(t.tier)}
                          className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            activeTier === t.tier
                              ? "bg-[#0B2240] text-white border-[#0B2240]"
                              : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                          }`}
                        >
                          <div className="font-extrabold text-[11px]">Tier {t.tier}</div>
                          <div className="text-[10px] opacity-80 truncate">{t.label}</div>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {FISWG_FEATURES.map((feat) => {
                        const checked = selectedFeatures.includes(feat.id);
                        return (
                          <button
                            key={feat.id}
                            type="button"
                            title={feat.hint}
                            onClick={() => toggleFeature(feat.id)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                              checked
                                ? "bg-blue-50 text-[#1967D2] border-[#1967D2]"
                                : "bg-white text-slate-600 border-slate-200"
                            }`}
                          >
                            {checked ? "✓ " : ""}
                            {feat.label}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      rows={2}
                      value={reviewerNotes}
                      onChange={(e) => setReviewerNotes(e.target.value)}
                      placeholder="Investigator verification notes..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#1967D2]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={busy || !live}
                      onClick={() => handleReview("confirmed")}
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl shadow-xs cursor-pointer"
                    >
                      ✓ Confirm Official Match &amp; Notify
                    </button>
                    <button
                      type="button"
                      disabled={busy || !live}
                      onClick={() => handleReview("needs_review")}
                      className="bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-bold text-xs py-3 rounded-xl cursor-pointer"
                    >
                      Send for Manual Field Review
                    </button>
                  </div>
                </div>
              </div>
              );
            })()}
          </div>
        </div>
      )}
    </CCPOShell>
  );
}

export default function CCPOAlertsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F4F7FB]" />}>
      <CCPOAlertsInner />
    </Suspense>
  );
}
