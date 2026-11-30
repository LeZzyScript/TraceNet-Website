"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  dispatchInterAgencyAlert,
  subscribeCcpoStaff,
  subscribeInterAgencyAlerts,
} from "@/lib/liveData";
import { ccpoMetrics, relativeTime, toCcpoRow } from "@/lib/reportMapper";
import { formatStation } from "@/lib/ccpoStations";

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
    matchByReport,
  } = useLiveCases(isAdminPortal ? ["ccpo_admin"] : ["ccpo_admin", "ccpo_officer"]);

  const [stationOfficers, setStationOfficers] = useState([]);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [coordination, setCoordination] = useState([]);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [targetBrgy, setTargetBrgy] = useState("ALL");
  const [caseRef, setCaseRef] = useState("");
  const [alertMessage, setAlertMessage] = useState(
    "Deploy patrol unit and coordinate with barangay desk for immediate verification."
  );

  useEffect(() => {
    if (!isAdminPortal && configured && !authLoading && role === "ccpo_admin") {
      router.replace("/ccpo/admin");
    }
  }, [isAdminPortal, configured, authLoading, role, router]);

  useEffect(() => {
    if (!live || !isAdminPortal || !profile?.station) {
      setStationOfficers([]);
      return undefined;
    }
    return subscribeCcpoStaff(
      profile.station,
      (rows) => setStationOfficers(rows),
      () => setStationOfficers([])
    );
  }, [live, isAdminPortal, profile?.station]);

  const liveRows = useMemo(
    () => (live ? liveReports.map((r) => toCcpoRow(r, matchByReport.get(r.id))) : []),
    [live, liveReports, matchByReport]
  );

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

  async function handleDispatchAlert(e) {
    e.preventDefault();
    if (!live || dispatchBusy) return;
    setDispatchBusy(true);
    try {
      const cleanedTarget = String(targetBrgy || "ALL")
        .replace(/^Brgy\.\s*/i, "")
        .trim();
      await dispatchInterAgencyAlert(
        {
          title: caseRef ? `CCPO Alert — Case ${caseRef}` : "CCPO Inter-Agency Coordination Alert",
          body: alertMessage,
          caseRef,
          targetBarangays: cleanedTarget ? [cleanedTarget] : ["ALL"],
          sourceStation: profile?.station || "CCPO Headquarters",
        },
        { uid: user?.uid, name: profile?.name || user?.displayName || user?.email }
      );
      setCaseRef("");
      setShowDispatchModal(false);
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

  const station = formatStation(profile?.station);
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

      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isAdminPortal ? "lg:grid-cols-5" : "lg:grid-cols-4"
        } gap-4 mb-6`}
      >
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
            Awaiting FISWG review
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

        {isAdminPortal && (
          <Link
            href="/ccpo/staff"
            className="bg-white border border-indigo-200/80 hover:border-indigo-400 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all block"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-500">Station Officers</span>
              <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-sm">
                👮
              </span>
            </div>
            <div className="text-3xl font-head font-extrabold tracking-tight mb-2 text-indigo-700">
              {stationOfficers.length}
            </div>
            <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-indigo-50 text-indigo-700 border-indigo-200">
              Manage officers →
            </span>
          </Link>
        )}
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

      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden mb-6">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0B2240]">Live Case Feed</h2>
            <p className="text-[11px] text-slate-400">
              Real-time missing person reports &amp; 80/20 AI similarity scores across Cebu City
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/report-missing"
              className="px-3 py-1.5 rounded-lg bg-[#1967D2] hover:bg-[#1454B0] text-white text-xs font-bold shadow-xs"
            >
              + Report Missing
            </Link>
            {isAdminPortal && (
              <Link
                href="/ccpo/staff"
                className="px-3 py-1.5 rounded-lg bg-[#0B2240] hover:bg-[#16355D] text-white text-xs font-bold"
              >
                + Manage Officers
              </Link>
            )}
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
                        <Link
                          href="/ccpo/cases"
                          className="font-bold text-slate-900 hover:text-[#1967D2] block"
                        >
                          {c.name}{" "}
                          <span className="text-slate-400 font-normal text-[11px]">({c.id})</span>
                        </Link>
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
                    <Link
                      href="/ccpo/cases"
                      className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-[#1967D2] text-slate-700 hover:text-white font-bold text-xs transition-colors"
                    >
                      Inspect →
                    </Link>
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
                ? "All 80 Barangays"
                : (item.targetBarangays || []).map((b) => `Brgy. ${b}`).join(", ");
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
                  Recipient Barangay / Station
                </label>
                <input
                  value={targetBrgy}
                  onChange={(e) => setTargetBrgy(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1967D2]"
                  required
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
