"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  dispatchInterAgencyAlert,
  resolveReport,
  subscribeCcpoStaff,
  updateReportDetails,
} from "@/lib/liveData";
import { toCcpoRow } from "@/lib/reportMapper";
import { formatStation, isReportForStation } from "@/lib/ccpoStations";

export default function CCPOCasesPage() {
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
  } = useLiveCases(["ccpo_admin", "ccpo_officer"]);

  const myStation = formatStation(profile?.station, "");
  const hasStation = myStation.number != null;
  const [scope, setScope] = useState("citywide");
  const [stationPriorityOnly, setStationPriorityOnly] = useState(false);
  const [stationOfficers, setStationOfficers] = useState([]);
  const [previewPhoto, setPreviewPhoto] = useState(null);

  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedCase, setSelectedCase] = useState(null);
  const [editOfficer, setEditOfficer] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [toast, setToast] = useState("");
  const [showBlotter, setShowBlotter] = useState(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (!live || !profile?.station) {
      setStationOfficers([]);
      return undefined;
    }
    return subscribeCcpoStaff(
      profile.station,
      (rows) => {
        const eligible = rows.filter((u) => {
          const r = String(u.role || "").toLowerCase();
          const active = String(u.status || "active").toLowerCase() !== "suspended";
          const addedByAdmin = Boolean(u.createdByUid || u.createdByName);
          return r === "ccpo_officer" && active && addedByAdmin;
        });
        setStationOfficers(eligible);
      },
      () => setStationOfficers([])
    );
  }, [live, profile?.station]);

  const officerOptions = useMemo(
    () =>
      stationOfficers.map((u) => {
        const label = [u.rank, u.name || u.email].filter(Boolean).join(" ");
        return u.badgeNumber ? `${label} (#${u.badgeNumber})` : label;
      }),
    [stationOfficers]
  );

  function openCaseModal(c) {
    setSelectedCase(c);
    const current = c.officer && c.officer !== "Unassigned" ? c.officer : "";
    setEditOfficer(current || officerOptions[0] || "");
    setEditNotes(c.notes || "");
    setShowBlotter(false);
  }

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function handleSaveCaseUpdate(c) {
    setActionError("");
    if (!live || !c.docId) {
      setActionError("Sign in with a CCPO account to update live cases.");
      return;
    }
    try {
      await updateReportDetails(
        c.docId,
        {
          assignedOfficer: editOfficer,
          description: editNotes,
        },
        { uid: user?.uid, name: user?.displayName || user?.email }
      );
    } catch {
      setActionError("Could not save officer/notes update.");
      return;
    }
    setSelectedCase((prev) =>
      prev ? { ...prev, officer: editOfficer, notes: editNotes } : null
    );
    showToast(`Updated Officer (${editOfficer}) & Investigation Notes for ${c.id}.`);
  }

  async function handleBroadcastAlert(c) {
    setActionError("");
    if (!live) {
      setActionError("Sign in with a CCPO account to broadcast inter-agency alerts.");
      return;
    }
    const targetBrgy = String(c.barangay || "").replace(/^Brgy\.\s*/i, "").trim();
    try {
      await dispatchInterAgencyAlert(
        {
          title: `Inter-Agency Alert — ${c.name} (${c.id})`,
          body: `Immediate coordination requested for ${c.name} (${c.id}) last seen in ${c.barangay}. Assigned Officer: ${c.officer}.`,
          caseRef: c.id,
          targetBarangays: targetBrgy ? [targetBrgy, "ALL"] : ["ALL"],
          sourceStation: profile?.station || "CCPO Headquarters",
        },
        { uid: user?.uid, name: profile?.name || user?.displayName || user?.email }
      );
      showToast(
        `📢 Inter-Agency Alert dispatched for ${c.name} (${c.id}) to CCPO Stations & Barangays!`
      );
    } catch {
      setActionError("Could not broadcast inter-agency alert. Please try again.");
    }
  }

  // Station Priority overrides all scope/tab filters to show only the designated station's cases.
  const cases = useMemo(() => {
    if (!live) return [];
    const scoped =
      hasStation && (stationPriorityOnly || scope === "station")
        ? liveReports.filter((r) =>
            isReportForStation(r, profile?.station, { includeJurisdiction: true })
          )
        : liveReports;
    return scoped.map((r) => toCcpoRow(r, matchByReport.get(r.id)));
  }, [live, liveReports, matchByReport, hasStation, scope, stationPriorityOnly, profile?.station]);

  const counts = {
    active: cases.filter((c) => c.category === "active").length,
    escalated: cases.filter((c) => c.category === "escalated").length,
    resolved: cases.filter((c) => c.category === "resolved").length,
  };
  const totalCases = cases.length;

  const filtered = cases.filter((c) => {
    const matchesTab =
      activeTab === "all"
        ? true
        : activeTab === "active"
        ? c.category === "active"
        : activeTab === "escalated"
        ? c.category === "escalated"
        : c.category === "resolved";

    const matchesSearch =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.id.toLowerCase().includes(search.toLowerCase()) ||
      c.barangay.toLowerCase().includes(search.toLowerCase());

    return matchesTab && matchesSearch;
  });

  async function handleResolveCase(c) {
    setActionError("");
    if (!live || !c.docId) {
      setActionError("Sign in with a CCPO account to resolve live cases.");
      return;
    }
    try {
      await resolveReport(c.docId, {
        uid: user?.uid,
        name: user?.displayName || user?.email,
      });
    } catch (e) {
      setActionError(
        e?.code === "permission-denied"
          ? "Action blocked: Firestore denied the write for this account."
          : "Could not resolve the case. Please try again."
      );
      return;
    }
    setSelectedCase(null);
  }

  return (
    <CCPOShell title="Case Management">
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
      {actionError && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {actionError}
        </div>
      )}
      {hasStation && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setStationPriorityOnly((v) => !v)}
            className={`px-3.5 py-2 rounded-xl font-extrabold border transition-colors cursor-pointer ${
              stationPriorityOnly
                ? "bg-amber-500 text-white border-amber-600 shadow-xs"
                : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
            }`}
          >
            {stationPriorityOnly
              ? `★ Station Priority ON (${myStation.short} Only)`
              : `☆ Station Priority (${myStation.short} Only)`}
          </button>
          {!stationPriorityOnly && (
            <div className="inline-flex bg-slate-100/80 p-1 rounded-xl">
              {[
                { id: "citywide", label: "Citywide (All Cases)" },
                { id: "station", label: `${myStation.short} inbox` },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScope(s.id)}
                  className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer ${
                    scope === s.id ? "bg-[#0B2240] text-white" : "text-slate-600 hover:bg-white/60"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <span className="text-slate-500">
            {stationPriorityOnly
              ? `Priority lock active — only ${myStation.short} (${myStation.street}) cases appear regardless of filter.`
              : scope === "station"
              ? `Cases routed to ${myStation.short} (${myStation.street}) by jurisdiction.`
              : "All reports across Cebu City."}
          </span>
        </div>
      )}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 mb-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          {[
            { id: "all", label: "All Cases" },
            { id: "active", label: `Active (${counts.active})` },
            { id: "escalated", label: `Escalated (${counts.escalated})` },
            { id: "resolved", label: `Resolved (${counts.resolved})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#1967D2] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">
            🔍
          </span>
          <input
            type="text"
            placeholder="Search cases, ID, barangay..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#1967D2]"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B2240] text-white text-[11px] uppercase font-bold tracking-wider">
              <tr>
                <th className="py-3.5 px-5">ID</th>
                <th className="py-3.5 px-5">Name / Age</th>
                <th className="py-3.5 px-5">Barangay</th>
                <th className="py-3.5 px-5">Status</th>
                <th className="py-3.5 px-5">AI Score</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c, idx) => (
                <tr
                  key={c.docId || c.id}
                  className={`${
                    idx % 2 === 1 ? "bg-slate-50/50" : "bg-white"
                  } hover:bg-blue-50/40 transition-colors`}
                >
                  <td className="py-3.5 px-5 font-mono font-bold text-slate-500">{c.id}</td>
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
                        <div className="font-bold text-[#0B2240]">{c.name}</div>
                        <div className="text-[11px] text-slate-400">Officer: {c.officer}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-slate-600">
                    {c.barangay}
                    {c.assignedStation && (
                      <span className="block text-[10px] font-bold text-[#1967D2]">
                        → {formatStation(c.assignedStation).short}
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5">
                    <span className={`inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded-full ${c.statusBadge}`}>
                      {c.status}
                    </span>
                    {(c.riskLevel === "high" || c.isTextOnlyMatch) && c.category !== "resolved" && (
                      <span className="ml-1.5 inline-flex items-center bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full">
                        ⚠ Verify (No Photo)
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5">
                    {c.scoreNum > 0 ? (
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                          <div
                            className="h-full bg-[#1967D2] rounded-full"
                            style={{ width: `${c.scoreNum}%` }}
                          />
                        </div>
                        <span className="font-extrabold text-[#1967D2]">{c.score}</span>
                      </div>
                    ) : (
                      <span className="text-slate-400 font-medium">{c.score}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => openCaseModal(c)}
                      className="text-xs font-bold text-[#1967D2] bg-blue-50 hover:bg-[#1967D2] hover:text-white border border-blue-200/80 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                    >
                      View →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 bg-slate-50/40">
          <span>
            {filtered.length === 0
              ? "No cases to show"
              : `Showing ${filtered.length} of ${totalCases} live case(s)`}
          </span>
        </div>
      </div>

      {selectedCase && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
              <div>
                <h3 className="font-head font-extrabold text-base text-[#0B2240]">
                  Case {selectedCase.id} — {selectedCase.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Origin: Brgy. {selectedCase.barangay} · Assigned: {selectedCase.officer}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCase(null);
                  setShowBlotter(false);
                }}
                className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-800 font-bold"
              >
                ✕
              </button>
            </div>

            {!showBlotter ? (
              <div className="space-y-4 text-xs">
                <div className="flex items-center gap-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                  {selectedCase.photoUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewPhoto({
                          url: selectedCase.photoUrl,
                          name: selectedCase.name,
                          id: selectedCase.id,
                        })
                      }
                      className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0 hover:ring-2 hover:ring-[#1967D2] cursor-pointer"
                      title="Click to enlarge photo"
                    >
                      <img
                        src={selectedCase.photoUrl}
                        alt={selectedCase.name}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-slate-200/70 border border-slate-200 flex flex-col items-center justify-center shrink-0">
                      <span className="font-extrabold text-sm text-[#0B2240]">
                        {selectedCase.initials}
                      </span>
                      <span className="text-[10px] text-slate-500 mt-0.5">No photo</span>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 flex-1">
                    <div>
                      <span className="text-slate-400 block mb-1">Current Status</span>
                      <span className="font-bold text-[#0B2240] text-sm">{selectedCase.status}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block mb-1">AI Match Score (80/20)</span>
                      <span className="font-extrabold text-[#1967D2] text-sm">{selectedCase.score}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1.5">
                    Assigned Investigating Officer (Admin-Added Station Officers)
                  </label>
                  {officerOptions.length === 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        No station officers added by your Station Admin yet.
                      </span>
                      {role === "ccpo_admin" && (
                        <Link href="/ccpo/staff" className="font-bold text-[#1967D2] underline">
                          Add Officers →
                        </Link>
                      )}
                    </div>
                  ) : (
                    <select
                      value={editOfficer}
                      onChange={(e) => setEditOfficer(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#0B2240]"
                    >
                      <option value="">Unassigned</option>
                      {officerOptions.map((off) => (
                        <option key={off} value={off}>
                          {off}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1.5">
                    Investigation Notes &amp; Field Log
                  </label>
                  <textarea
                    rows={3}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-slate-700 leading-relaxed focus:outline-none focus:border-[#1967D2]"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveCaseUpdate(selectedCase)}
                    className="px-3.5 py-2 rounded-xl bg-[#0B2240] text-white font-bold hover:bg-[#16355D] cursor-pointer"
                  >
                    💾 Save Officer &amp; Notes
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBroadcastAlert(selectedCase)}
                    className="px-3.5 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-bold hover:bg-amber-100 cursor-pointer"
                  >
                    📢 Broadcast Inter-Agency Alert
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={
                        selectedCase.matchId
                          ? `/ccpo/alerts?id=${selectedCase.matchId}`
                          : "/ccpo/alerts"
                      }
                      className="px-3.5 py-2 rounded-xl bg-blue-50 text-[#1967D2] border border-blue-200 font-bold hover:bg-blue-100"
                    >
                      🔍 FISWG Match Rubric
                    </Link>
                    <button
                      type="button"
                      onClick={() => setShowBlotter(true)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 text-[#0B2240] font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      📄 Digital Blotter
                    </button>
                  </div>

                  {selectedCase.category !== "resolved" && (
                    <button
                      type="button"
                      onClick={() => handleResolveCase(selectedCase)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 cursor-pointer"
                    >
                      ✓ Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="p-4 bg-slate-50 border border-slate-300 rounded-xl font-mono space-y-2">
                  <div className="text-center border-b border-slate-200 pb-2">
                    <div className="font-bold text-[#0B2240]">REPUBLIC OF THE PHILIPPINES</div>
                    <div className="font-bold text-[#0B2240]">CEBU CITY POLICE OFFICE (CCPO)</div>
                    <div className="text-[10px] text-slate-500">OFFICIAL DIGITAL BLOTTER EXTRACT</div>
                  </div>
                  <div><strong>BLOTTER ENTRY NO:</strong> CCPO-2026-{selectedCase.id.replace("#", "")}</div>
                  <div><strong>SUBJECT:</strong> {selectedCase.name} (Missing Person)</div>
                  <div><strong>JURISDICTION:</strong> Barangay {selectedCase.barangay}, Cebu City</div>
                  <div><strong>INVESTIGATING OFFICER:</strong> {selectedCase.officer}</div>
                  <div><strong>AI MATCH CONFIDENCE:</strong> {selectedCase.score} (80% Facial / 20% NLP)</div>
                  <div><strong>SUMMARY:</strong> {selectedCase.notes}</div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBlotter(false)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 font-bold"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-4 py-2 rounded-xl bg-[#1967D2] text-white font-bold"
                  >
                    🖨️ Print Blotter
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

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
    </CCPOShell>
  );
}
