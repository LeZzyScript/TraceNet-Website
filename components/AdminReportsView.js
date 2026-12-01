"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import {
  approveReport,
  deleteReport,
  flagReport,
  forwardReport,
  resolveReport,
  setReportStatus,
} from "@/lib/liveData";
import { formatStation, stationForBarangay } from "@/lib/ccpoStations";
import { relativeTime } from "@/lib/reportMapper";

const WORKFLOW_STATUS_OPTIONS = [
  { value: "submitted", label: "Submitted (Pending Verify)" },
  { value: "pending_verification", label: "Pending Verification" },
  { value: "verified", label: "Verified" },
  { value: "forwarded", label: "Forwarded to CCPO" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed / Cancelled" },
];

const STATUS_BADGE = {
  submitted: { label: "Pending Verify", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  pending_verification: {
    label: "Pending Verification",
    cls: "bg-amber-50 text-amber-800 border-amber-300",
  },
  verified: { label: "✓ Verified", cls: "bg-blue-50 text-[#1967D2] border-blue-200" },
  forwarded: { label: "Forwarded to CCPO", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  resolved: { label: "✓ Resolved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  dismissed: {
    label: "Dismissed",
    cls: "bg-slate-100 text-slate-500 border-slate-200 line-through",
  },
};

const WORKFLOW_STEPS = [
  { key: "submitted", label: "Submitted" },
  { key: "verified", label: "Verified" },
  { key: "forwarded", label: "Forwarded to CCPO" },
  { key: "resolved", label: "Resolved" },
];

function stepIndexForStatus(status) {
  if (status === "resolved") return 3;
  if (status === "forwarded") return 2;
  if (status === "verified") return 1;
  if (status === "submitted" || status === "pending_verification") return 0;
  return -1;
}

function getPhotos(report) {
  if (!report) return [];
  if (Array.isArray(report.photoUrls) && report.photoUrls.length > 0) {
    return report.photoUrls.filter(Boolean);
  }
  return report.photoUrl ? [report.photoUrl] : [];
}

function getInitials(name) {
  return (
    String(name || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("") || "?"
  );
}

function fmtDateTime(d) {
  if (!d) return "—";
  try {
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

export default function AdminReportsView({ reports = [], actor, onToast }) {
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [statusDraft, setStatusDraft] = useState({ status: "submitted", flagged: false, note: "" });
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState("");

  const counts = useMemo(() => {
    const missing = reports.filter((r) => r.type !== "sighting").length;
    const sighting = reports.filter((r) => r.type === "sighting").length;
    const flagged = reports.filter((r) => r.flagged).length;
    return { all: reports.length, missing, sighting, flagged };
  }, [reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (typeFilter === "missing" && r.type === "sighting") return false;
      if (typeFilter === "sighting" && r.type !== "sighting") return false;
      if (statusFilter === "flagged") {
        if (!r.flagged) return false;
      } else if (statusFilter !== "all" && r.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.name} ${r.caseCode} ${r.barangay} ${r.location} ${r.reportedByName} ${r.description}`
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, typeFilter, statusFilter, search]);

  const selected = useMemo(() => {
    if (!filtered.length) return null;
    return filtered.find((r) => r.id === selectedId) || filtered[0];
  }, [filtered, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setStatusDraft({
      status: selected.status || "submitted",
      flagged: Boolean(selected.flagged),
      note: selected.statusNote || "",
    });
  }, [selected?.id, selected?.status, selected?.flagged, selected?.statusNote]);

  async function exec(fn, successMsg) {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      onToast?.(successMsg);
      return true;
    } catch (e) {
      onToast?.(
        e?.code === "tracenet/invalid-input"
          ? e.message
          : e?.code === "permission-denied"
          ? "Firestore denied this report update."
          : e?.message || "Could not update report."
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm() {
    if (!confirm) return;
    if (confirm.kind === "flag") {
      const ok = await exec(
        () => flagReport(confirm.report.id, reason.trim() || "Flagged by System Admin", actor),
        `Flagged report ${confirm.report.caseCode}.`
      );
      if (ok) setConfirm(null);
      return;
    }
    if (confirm.kind === "delete") {
      const targetId = confirm.report.id;
      const ok = await exec(
        () => deleteReport(targetId),
        `Permanently deleted report ${confirm.report.caseCode} and its linked matches.`
      );
      if (ok) {
        setConfirm(null);
        if (selectedId === targetId) setSelectedId(null);
      }
    }
  }

  const selectedPhotos = getPhotos(selected);
  const routedStation = selected ? stationForBarangay(selected.barangay || selected.location) : null;
  const assignedStation = selected?.assignedStation
    ? formatStation(selected.assignedStation)
    : null;
  const stepIdx = selected ? stepIndexForStatus(selected.status) : -1;

  const isClosed = selected?.status === "resolved" || selected?.status === "dismissed";
  const isVerified =
    selected?.status === "verified" ||
    selected?.status === "forwarded" ||
    selected?.status === "resolved";
  const isForwarded = selected?.status === "forwarded" || selected?.status === "resolved";

  return (
    <div className="space-y-5">
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        confirmLabel={confirm?.label}
        tone={confirm?.tone || "danger"}
        busy={busy}
        reasonLabel={confirm?.needsReason ? "Reason" : ""}
        reasonRequired={confirm?.needsReason}
        reason={reason}
        onReasonChange={setReason}
        onConfirm={handleConfirm}
        onCancel={() => setConfirm(null)}
      >
        <p>{confirm?.body}</p>
      </ConfirmDialog>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-slate-900 font-bold text-sm shadow-lg cursor-pointer"
              aria-label="Close preview"
            >
              ✕
            </button>
            <img
              src={lightboxUrl}
              alt="Report photo preview"
              className="max-h-[85vh] max-w-full rounded-2xl object-contain bg-slate-900 shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "all", label: `All Reports (${counts.all})` },
            { id: "missing", label: `Missing (${counts.missing})` },
            { id: "sighting", label: `Found / Sighting (${counts.sighting})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                typeFilter === tab.id
                  ? "bg-[#1967D2] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              {tab.label}
            </button>
          ))}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:border-[#1967D2]"
          >
            <option value="all">Status: All</option>
            <option value="submitted">Submitted</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="verified">Verified</option>
            <option value="forwarded">Forwarded to CCPO</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
            <option value="flagged">Flagged ({counts.flagged})</option>
          </select>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔍 Search name, case ID, barangay, reporter..."
          className="w-full lg:w-72 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#1967D2]"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-sm">
          <div className="text-2xl">📄</div>
          <div className="font-bold text-sm text-[#0B2240]">No reports match these filters</div>
          <p className="text-xs text-slate-500">
            Try switching between Missing and Found reports or clearing your search.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: Report list with photo preview on every card */}
          <div className="lg:col-span-5 space-y-2.5 max-h-[720px] overflow-y-auto pr-1">
            {filtered.map((r) => {
              const active = selected?.id === r.id;
              const isSighting = r.type === "sighting";
              const badge = r.flagged
                ? { label: "⚑ Flagged", cls: "bg-rose-50 text-rose-700 border-rose-200" }
                : STATUS_BADGE[r.status] || STATUS_BADGE.submitted;
              const thumb = getPhotos(r)[0] || null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={`w-full text-left bg-white rounded-2xl border p-3.5 shadow-sm transition-all cursor-pointer ${
                    active
                      ? "border-[#1967D2] ring-2 ring-blue-100"
                      : "border-slate-200/80 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Picture preview thumbnail */}
                    <div className="w-14 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex flex-col items-center justify-center">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={r.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <span className="font-extrabold text-xs text-[#0B2240]">
                            {getInitials(r.name)}
                          </span>
                          <span className="text-[9px] text-slate-400">No photo</span>
                        </>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                                isSighting
                                  ? "bg-teal-50 text-teal-700 border border-teal-200"
                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                              }`}
                            >
                              {isSighting ? "Found" : "Missing"}
                            </span>
                            <span className="font-mono text-[10px] font-bold text-slate-400">
                              {r.caseCode}
                            </span>
                          </div>
                          <div className="font-bold text-xs text-[#0B2240] truncate mt-0.5">
                            {r.name}
                            {r.age ? `, ${r.age}` : ""}
                          </div>
                        </div>
                        <span
                          className={`border text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 truncate">
                        Brgy. {r.barangay || "Cebu City"} · {r.location || "No location specified"}
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center justify-between gap-2">
                        <span className="truncate">By {r.reportedByName || "Citizen"}</span>
                        <span className="shrink-0">{relativeTime(r.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Selected report details, photo preview & workflow controls */}
          <div className="lg:col-span-7">
            {selected && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-5">
                {/* Header & Photo Preview */}
                <div className="flex flex-col sm:flex-row gap-5">
                  <div className="shrink-0 mx-auto sm:mx-0 space-y-2">
                    <div
                      onClick={() => selectedPhotos[0] && setLightboxUrl(selectedPhotos[0])}
                      className={`w-36 h-40 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex flex-col items-center justify-center ${
                        selectedPhotos[0] ? "cursor-zoom-in hover:ring-2 hover:ring-[#1967D2]" : ""
                      }`}
                    >
                      {selectedPhotos[0] ? (
                        <img
                          src={selectedPhotos[0]}
                          alt={selected.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <div className="w-14 h-14 rounded-full bg-blue-100 flex items-center justify-center text-[#0B2240] font-extrabold text-xl">
                            {getInitials(selected.name)}
                          </div>
                          <span className="text-[10px] font-bold text-slate-400 mt-2">
                            No photo uploaded
                          </span>
                        </>
                      )}
                    </div>
                    {selectedPhotos.length > 1 && (
                      <div className="flex items-center gap-1.5 justify-center">
                        {selectedPhotos.map((url, idx) => (
                          <button
                            key={url + idx}
                            type="button"
                            onClick={() => setLightboxUrl(url)}
                            className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 hover:border-[#1967D2] cursor-pointer"
                          >
                            <img src={url} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                    {selectedPhotos[0] && (
                      <div className="text-[10px] text-center text-slate-400">
                        Click photo to enlarge
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              selected.type === "sighting"
                                ? "bg-teal-50 text-teal-700 border border-teal-200"
                                : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {selected.type === "sighting" ? "Found / Sighting" : "Missing Person"}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-slate-400">
                            {selected.caseCode}
                          </span>
                        </div>
                        <h3 className="text-lg font-head font-extrabold text-[#0B2240] mt-1">
                          {selected.name}
                        </h3>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`border text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            (STATUS_BADGE[selected.status] || STATUS_BADGE.submitted).cls
                          }`}
                        >
                          {(STATUS_BADGE[selected.status] || STATUS_BADGE.submitted).label}
                        </span>
                        {selected.flagged && (
                          <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            ⚑ Flagged
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                      <div>
                        <span className="text-slate-400 font-medium">Age / Sex: </span>
                        <span className="font-bold text-slate-800">
                          {selected.age || "Unknown"} · {selected.sex || "Unspecified"}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Barangay: </span>
                        <span className="font-bold text-slate-800">
                          Brgy. {selected.barangay || "Cebu City"}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-400 font-medium">Location: </span>
                        <span className="font-bold text-slate-800">{selected.location || "—"}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Event Date: </span>
                        <span className="font-bold text-slate-800">
                          {selected.eventDate || selected.dateMissing || "—"}
                          {selected.eventTime || selected.timeMissing
                            ? ` · ${selected.eventTime || selected.timeMissing}`
                            : ""}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Submitted: </span>
                        <span className="font-bold text-slate-800">
                          {fmtDateTime(selected.createdAt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Reporter: </span>
                        <span className="font-bold text-slate-800">
                          {selected.reportedByName || "Guest Reporter"}
                          {selected.relationship ? ` (${selected.relationship})` : ""}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium">Contact: </span>
                        <span className="font-bold text-slate-800">
                          {selected.contactNumber || "—"}
                        </span>
                      </div>
                      {(selected.height || selected.bodyBuild || selected.hair) && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-400 font-medium">Physical: </span>
                          <span className="font-bold text-slate-800">
                            {[
                              selected.height ? `${selected.height} cm` : null,
                              selected.bodyBuild || null,
                              selected.hair ? `Hair: ${selected.hair}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      )}
                      {selected.distinguishingMarks && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-400 font-medium">Distinguishing Marks: </span>
                          <span className="font-bold text-slate-800">
                            {selected.distinguishingMarks}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Description & Station Routing */}
                <div className="space-y-2.5 text-xs">
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-slate-700 leading-relaxed">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Description &amp; Circumstances
                    </div>
                    {selected.description || selected.circumstances || "No additional description provided."}
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-700">CCPO Jurisdiction: </span>
                      {assignedStation ? (
                        <span>
                          Forwarded to <strong>{assignedStation.short}</strong> · {assignedStation.street}
                        </span>
                      ) : routedStation ? (
                        <span>
                          Routes to <strong>{routedStation.station.short}</strong> ·{" "}
                          {routedStation.station.street}
                        </span>
                      ) : (
                        <span className="text-rose-600">No Cebu City barangay assigned</span>
                      )}
                    </div>
                    <Link
                      href={`/case-status?id=${selected.id}`}
                      className="text-[#1967D2] font-bold hover:underline"
                    >
                      Open Case Page →
                    </Link>
                  </div>

                  {selected.flagged && selected.flagReason && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-[11px] text-rose-700 font-semibold">
                      ⚑ Flag reason: {selected.flagReason}
                    </div>
                  )}
                </div>

                {/* Workflow Stepper */}
                <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2.5">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Report Workflow Progress
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {WORKFLOW_STEPS.map((step, i) => {
                      const done = stepIdx >= i;
                      return (
                        <div key={step.key} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              selected.status === "dismissed"
                                ? "bg-slate-200"
                                : done
                                ? "bg-[#1967D2]"
                                : "bg-slate-200"
                            }`}
                          />
                          <div
                            className={`text-[10px] font-bold truncate ${
                              done && selected.status !== "dismissed"
                                ? "text-[#0B2240]"
                                : "text-slate-400"
                            }`}
                          >
                            {step.label}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick Workflow Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy || isVerified || isClosed}
                      onClick={() =>
                        exec(
                          () => approveReport(selected.id, actor),
                          `Approved & verified ${selected.caseCode}.`
                        )
                      }
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isVerified ? "✓ Verified" : "✓ Approve"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || selected.flagged || isClosed}
                      onClick={() => {
                        setReason("");
                        setConfirm({
                          kind: "flag",
                          report: selected,
                          title: `Flag report ${selected.caseCode}?`,
                          body: "Flagging marks this report for closer review and pauses public visibility.",
                          label: "Flag Report",
                          tone: "danger",
                          needsReason: true,
                        });
                      }}
                      className="bg-rose-50 hover:bg-rose-100 disabled:bg-slate-100 disabled:text-slate-400 text-rose-700 border border-rose-200 disabled:border-slate-200 font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                    >
                      {selected.flagged ? "⚑ Flagged" : "⚑ Flag"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !isVerified || isForwarded || selected.flagged || isClosed}
                      onClick={() =>
                        exec(
                          () => forwardReport(selected.id, actor, selected),
                          `Forwarded ${selected.caseCode} to CCPO.`
                        )
                      }
                      className="bg-[#0B2240] hover:bg-[#16355D] disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isForwarded ? "✓ Forwarded" : "Forward CCPO →"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || isClosed}
                      onClick={() =>
                        exec(
                          () => resolveReport(selected.id, actor),
                          `Marked ${selected.caseCode} as resolved.`
                        )
                      }
                      className="bg-blue-50 hover:bg-blue-100 disabled:bg-slate-100 disabled:text-slate-400 text-[#1967D2] border border-blue-200 disabled:border-slate-200 font-bold text-[11px] py-2 px-2.5 rounded-xl cursor-pointer disabled:cursor-not-allowed"
                    >
                      {selected.status === "resolved" ? "✓ Resolved" : "✓ Resolve"}
                    </button>
                  </div>
                </div>

                {/* Direct Status Modification & Delete (Admin Control) */}
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-[#0B2240]">
                      Modify Report Status (Admin Override)
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setReason("");
                        setConfirm({
                          kind: "delete",
                          report: selected,
                          title: `Delete report ${selected.caseCode}?`,
                          body: `This permanently deletes ${selected.name}'s report and all linked AI matches from Firestore. This cannot be undone.`,
                          label: "Delete Report",
                          tone: "danger",
                          needsReason: false,
                        });
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      🗑 Delete Report
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Workflow Status
                      </label>
                      <select
                        value={statusDraft.status}
                        onChange={(e) =>
                          setStatusDraft((prev) => ({ ...prev, status: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                      >
                        {WORKFLOW_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Status Note (optional)
                      </label>
                      <input
                        type="text"
                        value={statusDraft.note}
                        onChange={(e) =>
                          setStatusDraft((prev) => ({ ...prev, note: e.target.value }))
                        }
                        placeholder="Ex. Verified by System Admin"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={statusDraft.flagged}
                        onChange={(e) =>
                          setStatusDraft((prev) => ({ ...prev, flagged: e.target.checked }))
                        }
                        className="rounded border-slate-300"
                      />
                      Mark report as Flagged
                    </label>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        exec(
                          () =>
                            setReportStatus(
                              selected.id,
                              {
                                status: statusDraft.status,
                                flagged: statusDraft.flagged,
                                note: statusDraft.note,
                              },
                              actor,
                              selected
                            ),
                          `Updated status for ${selected.caseCode} to ${statusDraft.status}.`
                        )
                      }
                      className="px-4 py-2 rounded-xl bg-[#1967D2] hover:bg-[#1557B0] disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
                    >
                      Save Status Change
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
