"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import RecipientSelect from "@/components/ui/RecipientSelect";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  acknowledgeInterAgencyAlert,
  approveReport,
  dispatchInterAgencyAlert,
  flagReport,
  forwardReport,
  rerunDeepFaceForMatch,
  resolveReport,
  runAiScanAndPersistMatches,
  subscribeInterAgencyAlerts,
} from "@/lib/liveData";
import { matchLikelihoodStyle } from "@/lib/aiMatcher";
import { ccpoMetrics, relativeTime, toCcpoRow } from "@/lib/reportMapper";
import { formatStation, isReportForStation } from "@/lib/ccpoStations";

export default function CCPODashboardView({ mode = "officer" }) {
  const router = useRouter();
  const isAdminPortal = mode === "admin";
  const {
    configured,
    authLoading,
    live,
    loading,
    error,
    user,
    profile,
    role,
    reports: liveReports,
    allReports,
    matches,
    matchByReport,
  } = useLiveCases(isAdminPortal ? ["ccpo_admin"] : ["ccpo_admin", "ccpo_officer"]);

  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [inspectId, setInspectId] = useState(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [stationPriorityOnly, setStationPriorityOnly] = useState(false);
  const [toast, setToast] = useState("");
  const [coordination, setCoordination] = useState([]);
  const [previewAlert, setPreviewAlert] = useState(null);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [targetRecipients, setTargetRecipients] = useState(["ALL"]);
  const [caseRef, setCaseRef] = useState("");
  const [alertMessage, setAlertMessage] = useState(
    "Deploy patrol unit and coordinate with barangay desk for immediate verification."
  );

  const actor = user
    ? { uid: user.uid, name: profile?.name || user.displayName || user.email, station: profile?.station || "" }
    : null;

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  useEffect(() => {
    if (!isAdminPortal && configured && !authLoading && role === "ccpo_admin") {
      router.replace("/ccpo/admin");
    }
  }, [isAdminPortal, configured, authLoading, role, router]);

  const inspectedReport = useMemo(() => {
    if (!inspectId) return null;
    return (allReports || liveReports || []).find((r) => r.id === inspectId) || null;
  }, [inspectId, allReports, liveReports]);

  const inspectedMatches = useMemo(() => {
    if (!inspectedReport) return [];
    const pool = allReports || liveReports || [];
    return (matches || [])
      .filter(
        (m) =>
          (m.missingReportId === inspectedReport.id ||
            m.sightingReportId === inspectedReport.id) &&
          (m.status === "confirmed" || m.matchTier !== "hidden" || (m.confidence || 0) >= 70)
      )
      .map((m) => ({
        match: m,
        other:
          pool.find(
            (r) =>
              r.id ===
              (m.missingReportId === inspectedReport.id
                ? m.sightingReportId
                : m.missingReportId)
          ) || null,
      }))
      .sort((a, b) => (b.match.confidence || 0) - (a.match.confidence || 0));
  }, [inspectedReport, matches, allReports, liveReports]);

  async function runInspectAction(fn, successMsg) {
    if (inspectBusy) return;
    setInspectBusy(true);
    try {
      await fn();
      showToast(successMsg);
    } catch (e) {
      showToast(e?.message || "Could not update report.");
    } finally {
      setInspectBusy(false);
    }
  }

  const station = formatStation(profile?.station);
  const hasStation = station.number != null;

  const liveRows = useMemo(() => {
    if (!live) return [];
    const scoped =
      hasStation && stationPriorityOnly
        ? liveReports.filter((r) =>
            isReportForStation(r, profile?.station, { includeJurisdiction: true })
          )
        : liveReports;
    return scoped.map((r) => toCcpoRow(r, matchByReport.get(r.id)));
  }, [live, liveReports, matchByReport, hasStation, stationPriorityOnly, profile?.station]);

  const metrics = useMemo(() => ccpoMetrics(liveRows), [liveRows]);
  const liveCases = liveRows.slice(0, 6);

  const overdue = useMemo(() => {
    if (!live) return null;
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const stale = liveReports
      .filter((r) => r.status !== "resolved" && r.status !== "dismissed" && r.createdAt && r.createdAt.getTime() < cutoff)
      .sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!stale) return null;
    return {
      id: stale.shortId,
      name: stale.age != null ? `${stale.name}, ${stale.age}` : stale.name,
      barangay: stale.barangay,
      hours: Math.floor((Date.now() - stale.createdAt.getTime()) / 3600000),
    };
  }, [live, liveReports]);

  useEffect(() => {
    if (!live) {
      setCoordination([]);
      return undefined;
    }
    return subscribeInterAgencyAlerts(
      (rows) => setCoordination(rows),
      () => setCoordination([])
    );
  }, [live]);

  // Alerts addressed to this CCPO station (or ALL) so officers/admins see & preview them above Live Case Feed.
  const incomingStationAlerts = useMemo(() => {
    if (!coordination.length) return [];
    return coordination.filter((a) => {
      const targets = Array.isArray(a.targetBarangays) ? a.targetBarangays : [];
      return targets.some((t) => {
        const tv = String(t || "").trim();
        if (tv.toLowerCase() === "all") return true;
        if (!hasStation) return true;
        const parsed = formatStation(tv, "");
        return parsed.number != null && parsed.number === station.number;
      });
    });
  }, [coordination, hasStation, station.number]);

  async function handleDispatchAlert(e) {
    e.preventDefault();
    if (!live || dispatchBusy) return;
    if (!targetRecipients.length) {
      showToast("Select at least one barangay, CCPO station, or ALL.");
      return;
    }
    setDispatchBusy(true);
    try {
      const cleanedTargets = targetRecipients
        .map((t) => String(t || "").replace(/^Brgy\.\s*/i, "").trim())
        .filter(Boolean);
      await dispatchInterAgencyAlert(
        {
          title: caseRef ? `CCPO Alert — Case ${caseRef}` : "CCPO Inter-Agency Coordination Alert",
          body: alertMessage,
          caseRef,
          targetBarangays: cleanedTargets.length ? cleanedTargets : ["ALL"],
          sourceStation: profile?.station || "CCPO Headquarters",
        },
        { uid: user?.uid, name: profile?.name || user?.displayName || user?.email }
      );
      setCaseRef("");
      setTargetRecipients(["ALL"]);
      setShowDispatchModal(false);
      showToast("Inter-agency alert dispatched to selected recipients.");
    } finally {
      setDispatchBusy(false);
    }
  }

  if (!isAdminPortal && configured && !authLoading && role === "ccpo_admin") {
    return (
      <div className="min-h-screen bg-[#0E2646] flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-2">
          <div className="text-sm font-extrabold text-[#0B2240]">
            Opening CCPO Station Admin Console…
          </div>
          <p className="text-xs text-slate-500">
            Redirecting your CCPO Station Admin account to its dedicated portal.
          </p>
        </div>
      </div>
    );
  }

  const stationPlace = [station.street, station.area].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");

  return (
    <CCPOShell
      requireAdmin={isAdminPortal}
      title={isAdminPortal ? `${station.short} — Station Admin Dashboard` : "CCPO Officer Dashboard"}
      subtitle={
        isAdminPortal
          ? `${stationPlace ? `${stationPlace} · ` : ""}Citywide Case Oversight, AI Verification & Station Officer Governance`
          : "Cebu City Police Office · Real-Time Missing Persons Operations"
      }
    >
      <DataModeBanner
        live={live}
        loading={loading}
        error={error}
        configured={configured}
        authLoading={authLoading}
        loginHref="/ccpo/login"
      />

      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 right-5 z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#1967D2] max-w-[90vw]">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Link
          href="/ccpo/cases"
          className="bg-white border border-slate-200/80 hover:border-rose-300 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500">Active Cases</span>
            <span className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center text-sm">
              🚨
            </span>
          </div>
          <div className="text-3xl font-head font-extrabold tracking-tight mb-2 text-rose-600">
            {metrics.active}
          </div>
          <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-slate-50 text-slate-500 border-slate-200">
            Open missing person cases
          </span>
        </Link>

        <Link
          href="/ccpo/alerts"
          className="bg-white border border-slate-200/80 hover:border-amber-300 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500">AI Matches Pending</span>
            <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-sm">
              🤖
            </span>
          </div>
          <div className="text-3xl font-head font-extrabold tracking-tight mb-2 text-amber-600">
            {metrics.aiMatchesPending}
          </div>
          <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-slate-50 text-slate-500 border-slate-200">
            Awaiting official review
          </span>
        </Link>

        <Link
          href="/ccpo/cases"
          className="bg-white border border-slate-200/80 hover:border-rose-300 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500">Escalated Cases</span>
            <span className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center text-sm">
              ⚡
            </span>
          </div>
          <div className="text-3xl font-head font-extrabold tracking-tight mb-2 text-rose-600">
            {metrics.escalated}
          </div>
          <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-slate-50 text-slate-500 border-slate-200">
            Forwarded to CCPO
          </span>
        </Link>

        <Link
          href="/ccpo/cases"
          className="bg-white border border-slate-200/80 hover:border-emerald-300 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500">Resolved</span>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-sm">
              ✅
            </span>
          </div>
          <div className="text-3xl font-head font-extrabold tracking-tight mb-2 text-emerald-600">
            {metrics.resolved}
          </div>
          <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-slate-50 text-slate-500 border-slate-200">
            Closed cases
          </span>
        </Link>
      </div>

      {live && overdue && (
        <div className="bg-gradient-to-r from-rose-50 via-red-50/80 to-white border border-rose-200 rounded-2xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <span className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center text-sm shrink-0 shadow-xs">
              🚨
            </span>
            <div>
              <div className="text-xs sm:text-sm font-extrabold text-rose-900">
                Escalation — Case {overdue.id} ({overdue.name}) unresolved {overdue.hours} hrs.{" "}
                {overdue.barangay === "Unassigned"
                  ? "Barangay unassigned."
                  : `Brgy. ${overdue.barangay}.`}{" "}
                Action required.
              </div>
              <div className="text-[11px] text-rose-600/80 font-medium mt-0.5">
                48-hour threshold exceeded for an unresolved case
              </div>
            </div>
          </div>
          <Link
            href="/ccpo/cases"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
          >
            Review Case →
          </Link>
        </div>
      )}

      {live && incomingStationAlerts.length > 0 && (
        <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-4 mb-6 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0B2240] flex items-center gap-2">
              <span>📡</span> Incoming Inter-Agency Alerts for {hasStation ? station.short : "CCPO"} ({incomingStationAlerts.length})
            </div>
          </div>
          <div className="space-y-2">
            {incomingStationAlerts.slice(0, 3).map((a) => {
              const myLabel = hasStation ? station.short : "CCPO HQ";
              const acked = (a.acknowledgedBy || []).some(
                (x) => String(x.barangay || "").toLowerCase() === myLabel.toLowerCase()
              );
              return (
                <div
                  key={a.id}
                  className="bg-white rounded-xl border border-blue-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-[#0B2240]">{a.title}</span>
                      {a.caseRef && (
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {a.caseRef}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-600 mt-0.5 line-clamp-2">{a.body}</div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      From {a.sourceStation || "CCPO Command"} · {relativeTime(a.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewAlert(a)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2240] text-xs font-bold cursor-pointer"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      disabled={inspectBusy || acked}
                      onClick={() =>
                        runInspectAction(
                          () =>
                            acknowledgeInterAgencyAlert(
                              a.id,
                              a.acknowledgedBy,
                              myLabel,
                              actor
                            ),
                          `Acknowledged alert for ${myLabel}.`
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                        acked
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                          : "bg-[#1967D2] hover:bg-[#1454B0] text-white"
                      }`}
                    >
                      {acked ? "✓ Acknowledged" : "✓ Acknowledge"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden mb-6">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0B2240]">Live Case Feed</h2>
            <p className="text-[11px] text-slate-400">
              Real-time missing person reports &amp; 80/20 AI similarity scores across Cebu City
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {hasStation && (
              <button
                type="button"
                onClick={() => setStationPriorityOnly((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-colors cursor-pointer ${
                  stationPriorityOnly
                    ? "bg-amber-500 text-white border-amber-600 shadow-xs"
                    : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                }`}
              >
                {stationPriorityOnly
                  ? `★ Priority: ${station.short} Only`
                  : `☆ Station Priority (${station.short})`}
              </button>
            )}
            <Link
              href="/report-missing"
              className="px-3 py-1.5 rounded-lg bg-[#1967D2] hover:bg-[#1454B0] text-white text-xs font-bold shadow-xs"
            >
              + Report Missing
            </Link>
            <Link
              href="/ccpo/cases"
              className="text-xs font-bold text-[#1967D2] hover:text-[#1454B0] inline-flex items-center gap-1"
            >
              View All {liveRows.length} Cases →
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-[11px] uppercase font-bold text-slate-400 border-b border-slate-200/70">
              <tr>
                <th className="py-3.5 px-5">Name / Age</th>
                <th className="py-3.5 px-5">Barangay</th>
                <th className="py-3.5 px-5">Status</th>
                <th className="py-3.5 px-5">Match Score (80/20)</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {liveCases.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 px-5 text-center text-sm text-slate-500">
                    {loading
                      ? "Loading live reports…"
                      : "No active cases yet. Reports from the mobile app and website will appear here instantly."}
                  </td>
                </tr>
              )}
              {liveCases.map((c) => (
                <tr key={c.docId || c.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3">
                      {c.photoUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewPhoto({ url: c.photoUrl, name: c.name, id: c.id })}
                          className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0 hover:ring-2 hover:ring-[#1967D2] transition-all cursor-pointer"
                          title="Preview photo"
                        >
                          <img src={c.photoUrl} alt={c.name} className="w-full h-full object-cover" />
                        </button>
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-[11px] text-[#0B2240] shrink-0">
                          {c.initials}
                        </div>
                      )}
                      <div>
                        <button
                          type="button"
                          onClick={() => setInspectId(c.docId)}
                          className="font-bold text-slate-900 hover:text-[#1967D2] block text-left cursor-pointer"
                        >
                          {c.name}{" "}
                          <span className="text-slate-400 font-normal text-[11px]">({c.id})</span>
                        </button>
                        <span className="text-[11px] text-slate-400">{c.subtext}</span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-slate-600">
                    📍 Brgy. {c.barangay}
                  </td>
                  <td className="py-3.5 px-5">
                    <span
                      className={`inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded-full ${c.statusBadge}`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-5">
                    {c.scoreNum > 0 ? (
                      <div className="flex items-center gap-2.5">
                        <div className="w-20 h-2 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                          <div
                            className="h-full bg-[#1967D2] rounded-full"
                            style={{ width: `${c.scoreNum}%` }}
                          />
                        </div>
                        <span className="font-extrabold text-[#1967D2] text-xs">{c.score}</span>
                      </div>
                    ) : (
                      <span className="text-slate-400 font-medium">{c.score}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => setInspectId(c.docId)}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-[#1967D2] text-slate-700 hover:text-white font-bold text-xs transition-colors cursor-pointer"
                    >
                      Inspect →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
          <div>
            <h2 className="text-sm font-extrabold text-[#0B2240]">
              Cross-Barangay Coordination Log
            </h2>
            <p className="text-[11px] text-slate-400">
              Dispatch operational directives to Cebu City barangays and police stations
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDispatchModal(true)}
            className="bg-[#1967D2] hover:bg-[#1454B0] text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>🔔</span> + Dispatch Alert
          </button>
        </div>

        {coordination.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-200 text-xs text-slate-500 text-center">
            No inter-agency alerts dispatched yet. Click <strong>+ Dispatch Alert</strong> to send a
            live coordination directive to Cebu City barangays.
          </div>
        ) : (
          <div className="space-y-2.5">
            {coordination.slice(0, 8).map((item) => {
              const ackCount = Array.isArray(item.acknowledgedBy) ? item.acknowledgedBy.length : 0;
              const targetLabel = (item.targetBarangays || []).includes("ALL")
                ? "All 80 Barangays & 13 CCPO Stations"
                : (item.targetBarangays || [])
                    .map((b) => (/^station\s+\d+/i.test(b) ? b : `Brgy. ${b}`))
                    .join(", ");
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start sm:items-center gap-3 text-slate-700">
                    <span className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                      📡
                    </span>
                    <div>
                      <div className="font-bold text-slate-900">
                        {item.title} <span className="font-normal text-slate-500">→ {targetLabel}</span>
                      </div>
                      <div className="text-slate-700 mt-0.5">{item.body}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {item.sourceStation || "CCPO"} · {relativeTime(item.createdAt)}
                        {ackCount > 0
                          ? ` · Acknowledged by ${item.acknowledgedBy.map((a) => a.barangay).join(", ")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`self-start sm:self-center text-[11px] font-bold px-3 py-1 rounded-full shrink-0 border ${
                      ackCount > 0
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-blue-50 text-[#1967D2] border-blue-200"
                    }`}
                  >
                    {ackCount > 0 ? `✓ Ack (${ackCount})` : "Dispatched"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <div className="text-xs font-extrabold text-[#0B2240] truncate">
                {previewPhoto.name} ({previewPhoto.id})
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[70vh]">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.name}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {inspectedReport && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setInspectId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-5 sm:p-6 border border-slate-200 space-y-5 my-8 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                      inspectedReport.type === "sighting"
                        ? "bg-teal-50 text-teal-700 border border-teal-200"
                        : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}
                  >
                    {inspectedReport.type === "sighting" ? "Found / Sighting" : "Missing Person"}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-400">
                    {inspectedReport.caseCode}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {inspectedReport.status}
                  </span>
                  {inspectedReport.flagged && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                      ⚑ Flagged
                    </span>
                  )}
                </div>
                <h3 className="font-head font-extrabold text-lg text-[#0B2240] mt-1">
                  {inspectedReport.name}
                  {inspectedReport.age ? `, ${inspectedReport.age}` : ""}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectId(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-5">
              <div className="w-32 h-36 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 mx-auto sm:mx-0 flex items-center justify-center">
                {inspectedReport.photoUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPhoto({
                        url: inspectedReport.photoUrl,
                        name: inspectedReport.name,
                        id: inspectedReport.caseCode,
                      })
                    }
                    className="w-full h-full cursor-zoom-in"
                    title="Click to enlarge photo"
                  >
                    <img
                      src={inspectedReport.photoUrl}
                      alt={inspectedReport.name}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <span className="text-xs font-bold text-slate-400">No photo</span>
                )}
              </div>

              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <span className="text-slate-400 font-medium">Age / Sex: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.age || "Unknown"} · {inspectedReport.sex || "Unspecified"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium">Barangay: </span>
                  <span className="font-bold text-slate-800">
                    Brgy. {inspectedReport.barangay || "Cebu City"}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400 font-medium">Location: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.location || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium">Event Date: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.eventDate || "—"}
                    {inspectedReport.eventTime ? ` · ${inspectedReport.eventTime}` : ""}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium">Reporter: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.reportedByName || "Citizen"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium">Contact: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.contactNumber || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium">Assigned Officer: </span>
                  <span className="font-bold text-slate-800">
                    {inspectedReport.assignedOfficer || "Unassigned"}
                  </span>
                </div>
                {inspectedReport.distinguishingMarks && (
                  <div className="sm:col-span-2">
                    <span className="text-slate-400 font-medium">Distinguishing Marks: </span>
                    <span className="font-bold text-slate-800">
                      {inspectedReport.distinguishingMarks}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 text-xs text-slate-700 leading-relaxed">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                Description &amp; Circumstances
              </div>
              {inspectedReport.description || inspectedReport.circumstances || "No description provided."}
            </div>

            {/* Quick Workflow Controls */}
            {(() => {
              const raw = inspectedReport.status;
              const isClosed = raw === "resolved" || raw === "dismissed";
              const isVerified = raw === "verified" || raw === "forwarded" || raw === "resolved";
              const isForwarded = raw === "forwarded" || raw === "resolved";
              return (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <button
                    type="button"
                    disabled={inspectBusy || isVerified || isClosed}
                    onClick={() =>
                      runInspectAction(
                        () => approveReport(inspectedReport.id, actor),
                        `Verified report ${inspectedReport.caseCode}.`
                      )
                    }
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isVerified ? "✓ Verified" : "✓ Approve"}
                  </button>
                  <button
                    type="button"
                    disabled={inspectBusy || inspectedReport.flagged || isClosed}
                    onClick={() =>
                      runInspectAction(
                        () => flagReport(inspectedReport.id, "Flagged by CCPO", actor),
                        `Flagged report ${inspectedReport.caseCode}.`
                      )
                    }
                    className="bg-rose-50 hover:bg-rose-100 disabled:bg-slate-100 disabled:text-slate-400 text-rose-700 border border-rose-200 disabled:border-slate-200 font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                  >
                    {inspectedReport.flagged ? "⚑ Flagged" : "⚑ Flag"}
                  </button>
                  <button
                    type="button"
                    disabled={inspectBusy || !isVerified || isForwarded || inspectedReport.flagged || isClosed}
                    onClick={() =>
                      runInspectAction(
                        () => forwardReport(inspectedReport.id, actor, inspectedReport),
                        `Forwarded ${inspectedReport.caseCode} to CCPO station.`
                      )
                    }
                    className="bg-[#0B2240] hover:bg-[#16355D] disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isForwarded ? "✓ Forwarded" : "Forward →"}
                  </button>
                  <button
                    type="button"
                    disabled={inspectBusy || isClosed}
                    onClick={() =>
                      runInspectAction(async () => {
                        const created = await runAiScanAndPersistMatches(
                          inspectedReport,
                          allReports || liveReports,
                          matches || [],
                          70
                        );
                        const up = created.updatedCount || 0;
                        showToast(
                          created.length || up
                            ? `AI Scan: ${created.length} new match(es)${up ? `, ${up} upgraded with DeepFace` : ""}.`
                            : "AI Scan complete — no new candidate matches."
                        );
                      }, "AI Scan finished.")
                    }
                    className="bg-blue-50 hover:bg-blue-100 disabled:bg-slate-100 disabled:text-slate-400 text-[#1967D2] border border-blue-200 disabled:border-slate-200 font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                  >
                    ✨ AI Scan
                  </button>
                  <button
                    type="button"
                    disabled={inspectBusy || isClosed}
                    onClick={() =>
                      runInspectAction(
                        () => resolveReport(inspectedReport.id, actor),
                        `Marked ${inspectedReport.caseCode} as resolved.`
                      )
                    }
                    className="bg-teal-600 hover:bg-teal-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                  >
                    {raw === "resolved" ? "✓ Resolved" : "✓ Resolve"}
                  </button>
                </div>
              );
            })()}

            {/* AI Match Details (matching Barangay Admin) */}
            <div className="rounded-xl border border-slate-200/80 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  AI Match Results &amp; Details ({inspectedMatches.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                    &lt;70% Low
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                    70–84% Possible
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    85%+ High
                  </span>
                </div>
              </div>

              {inspectedMatches.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {inspectBusy
                    ? "Scanning…"
                    : inspectedReport.aiScan?.scannedAt
                    ? "No likely match saved yet (candidates below 70% are hidden unless reporter-linked). Press ✨ AI Scan to re-check."
                    : "Not scanned yet. Press ✨ AI Scan above to compare this report with DeepFace (80/20)."}
                </p>
              ) : (
                <div className="space-y-3">
                  {inspectedMatches.map(({ match, other }) => {
                    const style = matchLikelihoodStyle(match.confidence, match.status);
                    const formula =
                      match.formula ||
                      `0.80 × ${match.facialScore ?? 0}% (Face) + 0.20 × ${match.textScore ?? 0}% (Description)`;
                    return (
                      <div key={match.id} className="space-y-2.5 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                        <div className={`${style.banner} border rounded-xl px-4 py-3 flex items-center justify-between gap-3`}>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-full ${style.dot} shrink-0`} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`${style.title} font-extrabold text-xs`}>
                                  AI Match (80% Face + 20% Description)
                                </span>
                                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${style.badge}`}>
                                  {style.label}
                                </span>
                                {match.nameConflict && (
                                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300">
                                    ⚠ Name conflict – check
                                  </span>
                                )}
                              </div>
                              <div className={`text-[11px] ${style.sub} mt-0.5 break-words`}>
                                {formula}
                              </div>
                            </div>
                          </div>
                          <div className={`text-xl font-head font-extrabold ${style.scoreText} shrink-0`}>
                            {match.confidence}%
                          </div>
                        </div>

                        {Array.isArray(match.matchedAttributes) && match.matchedAttributes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {match.matchedAttributes.map((attr, i) => (
                              <span
                                key={i}
                                className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200"
                              >
                                {attr}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {other?.photoUrl ? (
                              <img
                                src={other.photoUrl}
                                alt={other.name || "Match"}
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-[10px] text-[#0B2240] shrink-0">
                                {(other?.name || "??").slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0 text-xs">
                              <div className="font-bold text-[#0B2240] truncate">
                                {other?.name || "Unknown"}{" "}
                                <span className="font-medium text-slate-400">
                                  · {other?.type === "sighting" ? "Sighting" : "Missing"} report
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                Brgy. {other?.barangay || "Cebu City"} · {other?.location || "—"}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {match.faceVerified !== true &&
                              inspectedReport.status !== "resolved" && (
                                <button
                                  type="button"
                                  disabled={inspectBusy}
                                  onClick={() =>
                                    runInspectAction(async () => {
                                      const missingRep =
                                        inspectedReport.type === "missing" ? inspectedReport : other;
                                      const sightingRep =
                                        inspectedReport.type === "sighting" ? inspectedReport : other;
                                      const res = await rerunDeepFaceForMatch(
                                        match,
                                        missingRep,
                                        sightingRep
                                      );
                                      showToast(
                                        res.upgraded
                                          ? `✓ DeepFace 80/20 updated: ${res.confidence}% (${res.facialScore}% Face + ${res.textScore}% Text).`
                                          : `Re-checked pair (${res.confidence}% NLP) — ${res.flags?.[0] || "DeepFace embeddings not yet ready"}.`
                                      );
                                    }, "DeepFace re-check complete.")
                                  }
                                  className="text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 disabled:opacity-50 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                >
                                  🔄 Re-run AI (DeepFace)
                                </button>
                              )}
                            <Link
                              href={`/match-alert?id=${match.id}`}
                              className="text-xs font-bold text-white bg-[#1967D2] hover:bg-[#1454B0] px-3 py-1.5 rounded-lg transition-colors"
                            >
                              View AI Details →
                            </Link>
                            <Link
                              href="/ccpo/alerts"
                              className="text-xs font-bold text-[#0B2240] bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors"
                            >
                              CCPO Alerts
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex justify-end">
                <Link
                  href={`/case-status?id=${inspectedReport.id}`}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                >
                  Open Case Page →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {previewAlert && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewAlert(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#1967D2]">
                  Inter-Agency Coordination Alert
                </div>
                <h3 className="font-head font-extrabold text-base text-[#0B2240] mt-0.5">
                  {previewAlert.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAlert(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-slate-700 leading-relaxed whitespace-pre-line">
              {previewAlert.body}
            </p>
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1 text-[11px] text-slate-600">
              <div>
                <strong>From:</strong> {previewAlert.sourceStation || "CCPO Command"}
              </div>
              {previewAlert.caseRef && (
                <div>
                  <strong>Case Ref:</strong> {previewAlert.caseRef}
                </div>
              )}
              <div>
                <strong>Recipients:</strong>{" "}
                {(previewAlert.targetBarangays || []).includes("ALL")
                  ? "All 80 Barangays & 13 CCPO Stations"
                  : (previewAlert.targetBarangays || [])
                      .map((b) => (/^station\s+\d+/i.test(b) ? b : `Brgy. ${b}`))
                      .join(", ")}
              </div>
              <div>
                <strong>Sent:</strong> {relativeTime(previewAlert.createdAt)}
              </div>
            </div>
          </div>
        </div>
      )}

      {showDispatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200">
            <h3 className="font-head font-extrabold text-base text-[#0B2240] mb-1">
              Dispatch Cross-Barangay Alert
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Send an immediate coordination bulletin to Cebu City barangays and police stations.
            </p>
            <form onSubmit={handleDispatchAlert} className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Recipient Barangay / CCPO Station
                </label>
                <RecipientSelect
                  selected={targetRecipients}
                  onChange={setTargetRecipients}
                  placeholder="Type barangay (e.g. Talamban), Station (e.g. Station 8), or ALL..."
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Case Reference</label>
                <input
                  value={caseRef}
                  onChange={(e) => setCaseRef(e.target.value)}
                  placeholder="Ex. #a1b2c3"
                  className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Alert Directive</label>
                <textarea
                  rows={3}
                  value={alertMessage}
                  onChange={(e) => setAlertMessage(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDispatchModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold shadow-xs cursor-pointer"
                >
                  Send Alert
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </CCPOShell>
  );
}
