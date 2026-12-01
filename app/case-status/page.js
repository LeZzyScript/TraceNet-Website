"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import RoleShell from "@/components/RoleShell";
import { portalOf } from "@/lib/portalLinks";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  cancelReportWithReason,
  forwardReport,
  subscribePublicVerifiedReports,
  updateReportDetails,
} from "@/lib/liveData";
import { findBestMatchForReport } from "@/lib/reportMapper";

const CANCEL_REASONS = [
  "Missing person returned home safely",
  "Located with family member / hospital",
  "Duplicate report filed",
  "Entered incorrect report details",
  "Other reason",
];

const OFFICIAL_ROLES = [
  "barangay_official",
  "barangay_admin",
  "ccpo_officer",
  "ccpo_admin",
  "admin",
];

const dotStyle = {
  done: "bg-success text-white",
  active: "bg-brand-600 text-white ring-4 ring-brand-100",
  pending: "bg-[#E8ECF4] text-ink-400",
};

function buildLiveStages(report, match) {
  const statusRank = {
    submitted: 1,
    pending_verification: 1,
    verified: 2,
    forwarded: 4,
    resolved: 5,
  };
  const rank = statusRank[report.status] || 1;
  const submittedStr = report.createdAt ? report.createdAt.toLocaleString() : "Submitted";
  const verifiedStr = report.verifiedAt ? report.verifiedAt.toLocaleString() : null;
  const forwardedStr = report.forwardedAt ? report.forwardedAt.toLocaleString() : null;
  const resolvedStr = report.resolvedAt ? report.resolvedAt.toLocaleString() : null;

  return [
    {
      title: "Report submitted",
      meta: submittedStr,
      state: "done",
    },
    {
      title: "Verified by barangay",
      meta:
        rank >= 2
          ? `Brgy. ${report.barangay} — Verified${verifiedStr ? ` (${verifiedStr})` : ""}`
          : `Awaiting Brgy. ${report.barangay} desk verification`,
      state: rank >= 2 ? "done" : rank === 1 ? "active" : "pending",
    },
    {
      title: "AI matching in progress",
      meta: match
        ? `${match.confidence}% AI candidate match found (${match.status})`
        : report.aiScan?.scannedAt
        ? "AI scan completed against active Cebu City reports"
        : rank >= 2
        ? "Scanning against active Cebu City reports"
        : "Starts once barangay verification completes",
      state:
        rank >= 4 || Boolean(report.aiScan?.scannedAt) || Boolean(match)
          ? "done"
          : rank === 2
          ? "active"
          : "pending",
    },
    {
      title: "Forwarded to CCPO",
      meta:
        rank >= 4
          ? `Escalated to Cebu City Police Office${forwardedStr ? ` (${forwardedStr})` : ""}`
          : "Pending",
      state: rank >= 5 ? "done" : rank === 4 ? "active" : "pending",
    },
    {
      title: "Case resolved",
      meta:
        rank >= 5
          ? `Resolved & closed${resolvedStr ? ` (${resolvedStr})` : ""}`
          : "Pending",
      state: rank >= 5 ? "done" : "pending",
    },
  ];
}

function CaseStatusInner() {
  const searchParams = useSearchParams();
  const reportId = searchParams.get("id");
  const { user, role } = useAuth();
  const { live, loading, allReports, matches } = useLiveCases();
  const [publicReports, setPublicReports] = useState([]);
  const [publicLoading, setPublicLoading] = useState(false);

  const isSignedIn = Boolean(user && !user.isAnonymous);
  const isOfficial = OFFICIAL_ROLES.includes(role);
  const portal = portalOf(role);

  useEffect(() => {
    if (live || !isFirebaseConfigured) return undefined;
    setPublicLoading(true);
    const unsub = subscribePublicVerifiedReports(
      (rows) => {
        setPublicReports(rows);
        setPublicLoading(false);
      },
      () => {
        setPublicReports([]);
        setPublicLoading(false);
      }
    );
    return () => unsub();
  }, [live]);

  const pool = live ? allReports : publicReports;

  const liveReport = useMemo(() => {
    if (!pool.length) return null;
    if (reportId) return pool.find((r) => r.id === reportId) || null;
    if (isSignedIn) {
      return pool.find((r) => r.reportedByUid === user.uid) || null;
    }
    return null;
  }, [pool, reportId, isSignedIn, user]);

  const isOwner = Boolean(isSignedIn && liveReport && liveReport.reportedByUid === user.uid);
  const isPubliclyVisible =
    liveReport && (liveReport.status === "verified" || liveReport.status === "forwarded");
  const canView = Boolean(liveReport && (isOwner || isOfficial || isPubliclyVisible));

  const liveMatch = useMemo(() => {
    if (!liveReport || (!isOwner && !isOfficial)) return null;
    return findBestMatchForReport(matches, liveReport.id);
  }, [liveReport, isOwner, isOfficial, matches]);

  const [showEditModal, setShowEditModal] = useState(false);
  const [confirmingEdit, setConfirmingEdit] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [editLocation, setEditLocation] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [customCancelReason, setCustomCancelReason] = useState("");
  const [toast, setToast] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  function notify(msg) {
    setActionError("");
    setToast(msg);
    setTimeout(() => setToast(""), 4000);
  }

  const stages = useMemo(() => {
    if (!liveReport) return [];
    return buildLiveStages(liveReport, liveMatch);
  }, [liveReport, liveMatch]);

  if (loading || publicLoading) {
    return (
      <div className="max-w-lg mx-auto">
        <Card className="p-8 text-center text-sm text-ink-500">
          Loading case progress...
        </Card>
      </div>
    );
  }

  if (!liveReport || !canView) {
    return (
      <div className="max-w-lg mx-auto">
        <Card className="p-8 text-center space-y-3">
          <h2 className="font-head font-extrabold text-xl text-navy-900">
            {liveReport && !canView ? "Restricted Case Record" : "No Case Selected"}
          </h2>
          <p className="text-sm text-ink-500">
            {liveReport && !canView
              ? "Unverified reports are private to the reporting citizen and authorized barangay/CCPO personnel until verified."
              : isSignedIn
              ? "Select a report from My Cases or submit a new report to view its live progress timeline."
              : "Sign in to track your submitted reports, or browse verified cases on the Sightings Map."}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            {isSignedIn ? (
              <Button href={portal.cases.href} variant="outline">
                View {portal.cases.label}
              </Button>
            ) : (
              <>
                <Button href="/sign-in" variant="primary">Sign in</Button>
                <Button href="/map" variant="outline">Open Sightings Map</Button>
              </>
            )}
          </div>
        </Card>
      </div>
    );
  }

  const caseTitle = `Case ${liveReport.caseCode}`;
  const isDismissed = liveReport.status === "dismissed";
  const isResolved = liveReport.status === "resolved";
  const isClosed = isResolved || isDismissed;
  const isEscalated = liveReport.status === "forwarded" || isResolved;

  const details = [
    [
      "Report type",
      liveReport.type === "sighting" ? "Found / Sighting Report" : "Missing Person Report",
    ],
    [
      "Name",
      [liveReport.name, liveReport.age, liveReport.sex].filter(Boolean).join(", "),
    ],
    [liveReport.type === "sighting" ? "Found at" : "Last seen", liveReport.location || "—"],
    ["Description", liveReport.description || "—"],
    ...(isOwner || isOfficial
      ? [["Reported by", liveReport.reportedByName || "Citizen"]]
      : []),
    ["Assigned to", `Brgy. ${liveReport.barangay} + CCPO`],
  ];

  function openEdit() {
    setEditLocation(liveReport.location || "");
    setEditDescription(liveReport.description || "");
    setConfirmingEdit(false);
    setActionError("");
    setShowEditModal(true);
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!isOwner || !user) return;
    if (!confirmingEdit) {
      setConfirmingEdit(true);
      return;
    }
    setBusy(true);
    setActionError("");
    try {
      await updateReportDetails(
        liveReport.id,
        {
          location: editLocation.trim(),
          description: editDescription.trim(),
        },
        { uid: user.uid, name: user.displayName || user.email }
      );
      setShowEditModal(false);
      setConfirmingEdit(false);
      notify("Report details updated and synced with barangay officials.");
    } catch {
      setActionError("Could not update report details. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmCancel(e) {
    e.preventDefault();
    if (!isOwner || !user) return;
    const finalReason =
      cancelReason === "Other reason"
        ? customCancelReason.trim() || "Withdrawn by reporter"
        : cancelReason;
    setBusy(true);
    setActionError("");
    try {
      await cancelReportWithReason(liveReport.id, finalReason, {
        uid: user.uid,
        name: user.displayName || user.email,
      });
      setShowCancelModal(false);
      setCustomCancelReason("");
      notify(`Report closed (${finalReason}). Authorities notified.`);
    } catch {
      setActionError("Could not cancel this report. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEscalate() {
    if (!isOwner || !user || isEscalated) return;
    setBusy(true);
    setActionError("");
    try {
      await forwardReport(liveReport.id, {
        uid: user.uid,
        name: user.displayName || user.email,
      });
      notify("Case escalated directly to Cebu City Police Office (CCPO) Command Center.");
    } catch {
      setActionError("Could not escalate this case right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto">
      <div className="mb-4">
        <Link
          href={isSignedIn ? portal.cases.href : "/map"}
          className="text-xs font-bold text-ink-500 hover:text-navy-900"
        >
          ← Back to {isSignedIn ? portal.cases.label : "Sightings Map"}
        </Link>
      </div>

      {toast && (
        <div className="mb-4 rounded-md bg-navy-900 text-white text-xs font-bold px-4 py-3 shadow-md">
          ✓ {toast}
        </div>
      )}

      {actionError && (
        <div className="mb-4 rounded-md bg-red-50 border border-[#F3C6C6] text-danger text-xs font-semibold px-4 py-3">
          {actionError}
        </div>
      )}

      <div className="flex items-center justify-between mb-1">
        <h1 className="font-head font-extrabold text-2xl text-navy-900">{caseTitle}</h1>
        <span
          className={`text-xs font-bold ${
            isClosed ? "text-ink-500" : "text-success"
          }`}
        >
          ● {isDismissed ? "Cancelled / Dismissed" : isResolved ? "Resolved / Closed" : "Active"}
        </span>
      </div>
      <p className="text-sm text-ink-500 mb-6">
        {liveReport.createdAt
          ? `Submitted ${liveReport.createdAt.toLocaleString()}`
          : "Case record"}
      </p>

      {isDismissed ? (
        <div className="mb-8 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-ink-600">
          This report was withdrawn or dismissed
          {liveReport.cancelReason ? `: ${liveReport.cancelReason}` : "."}
        </div>
      ) : (
        <div className="mb-8">
          {stages.map((s, i) => (
            <div key={s.title} className="flex gap-3.5 relative pb-6 last:pb-0">
              {i < stages.length - 1 && (
                <div className="absolute left-[13px] top-7 bottom-0 w-0.5 bg-line" />
              )}
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 z-10 ${dotStyle[s.state]}`}
              >
                {s.state === "done" ? "✓" : s.state === "active" ? "●" : i + 1}
              </div>
              <div>
                <div
                  className={`text-sm font-bold ${
                    s.state === "pending" ? "text-ink-400" : "text-navy-900"
                  }`}
                >
                  {s.title}
                </div>
                <div className="text-xs text-ink-400">{s.meta}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {(liveReport.photoUrls?.length > 0 ||
        liveReport.height ||
        liveReport.bodyBuild ||
        liveReport.hair ||
        liveReport.distinguishingMarks ||
        liveReport.eventDate) && (
        <Card className="p-5 mb-6 space-y-3">
          {liveReport.photoUrls?.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {liveReport.photoUrls.slice(0, 3).map((url, idx) => (
                <img
                  key={url + idx}
                  src={url}
                  alt={`Report photo ${idx + 1}`}
                  className="w-full h-24 object-cover rounded-lg border border-line"
                />
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-ink-600">
            {liveReport.height && (
              <div><strong className="text-navy-900">Height:</strong> {liveReport.height} cm</div>
            )}
            {liveReport.bodyBuild && (
              <div><strong className="text-navy-900">Body Build:</strong> {liveReport.bodyBuild}</div>
            )}
            {liveReport.hair && (
              <div><strong className="text-navy-900">Hair:</strong> {liveReport.hair}</div>
            )}
            {liveReport.eventDate && (
              <div>
                <strong className="text-navy-900">Date/Time:</strong> {liveReport.eventDate}
                {liveReport.eventTime ? ` · ${liveReport.eventTime}` : ""}
              </div>
            )}
          </div>
          {liveReport.distinguishingMarks && (
            <div className="text-xs text-ink-600">
              <strong className="text-navy-900">Distinguishing Marks:</strong> {liveReport.distinguishingMarks}
            </div>
          )}
        </Card>
      )}

      <Card className="p-4 mb-5">
        {details.map(([label, value]) => (
          <div
            key={label}
            className="flex justify-between gap-4 text-sm py-2 border-b border-dashed border-line last:border-none"
          >
            <span className="text-ink-400 shrink-0">{label}</span>
            <span className="font-semibold text-navy-900 text-right">{value}</span>
          </div>
        ))}
      </Card>

      {liveMatch && (isOwner || isOfficial) && (
        <Button
          href={`/match-alert?id=${liveMatch.id}`}
          variant="primary"
          className="w-full mb-3"
        >
          View AI Match Alert ({liveMatch.confidence}% confidence)
        </Button>
      )}

      {isOwner && !isClosed && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={openEdit}
              className="py-2.5 px-3 rounded-md border border-line bg-white hover:bg-slate-50 text-xs font-bold text-navy-900 transition-colors cursor-pointer"
            >
              ✏️ Edit Report Details
            </button>
            <button
              type="button"
              onClick={() => {
                setActionError("");
                setShowCancelModal(true);
              }}
              className="py-2.5 px-3 rounded-md border border-line bg-white hover:bg-slate-50 text-xs font-bold text-ink-600 transition-colors cursor-pointer"
            >
              ✕ Withdraw / Cancel Report
            </button>
          </div>

          <Button
            type="button"
            onClick={handleEscalate}
            disabled={busy || isEscalated}
            variant="outline"
            className="w-full !border-danger !text-danger disabled:opacity-60"
          >
            {isEscalated
              ? "✓ Escalated to CCPO Command"
              : "🚨 Escalate to CCPO directly"}
          </Button>
        </div>
      )}

      {!isOwner && !isOfficial && !isClosed && (
        <Card className="p-4 bg-slate-50 text-xs text-ink-600 flex items-center justify-between gap-3">
          <span>Have you seen this person? Submit a verified sighting lead to help authorities.</span>
          <Button href="/report-found" variant="primary" className="!py-2 !px-3.5 !text-xs shrink-0">
            Report Sighting
          </Button>
        </Card>
      )}

      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-line shadow-xl">
            <h3 className="font-head font-extrabold text-base text-navy-900 mb-1">
              {confirmingEdit ? "Confirm Updated Details" : "Edit Report Details"}
            </h3>
            <p className="text-xs text-ink-500 mb-4">
              {confirmingEdit
                ? "Please review your changes before saving to your active case record."
                : "Update location or physical descriptors to keep officials informed."}
            </p>
            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              {!confirmingEdit ? (
                <>
                  <div>
                    <label className="block font-bold text-navy-900 mb-1">
                      {liveReport.type === "sighting" ? "Location Found" : "Last Seen Location"}
                    </label>
                    <input
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full rounded-md border border-line px-3 py-2 text-xs text-navy-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-navy-900 mb-1">
                      Clothing &amp; Physical Description
                    </label>
                    <textarea
                      rows={3}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full rounded-md border border-line px-3 py-2 text-xs text-navy-900"
                      required
                    />
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-line bg-paper p-3.5 space-y-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-ink-400">Location</div>
                    <div className="font-semibold text-navy-900">{editLocation.trim()}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-ink-400">Description</div>
                    <div className="font-semibold text-navy-900">{editDescription.trim()}</div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (confirmingEdit) setConfirmingEdit(false);
                    else setShowEditModal(false);
                  }}
                  className="px-3.5 py-2 rounded-md border border-line font-bold text-ink-600 cursor-pointer"
                >
                  {confirmingEdit ? "Back to Edit" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-md bg-brand-600 text-white font-bold cursor-pointer"
                >
                  {busy
                    ? "Saving..."
                    : confirmingEdit
                    ? "Confirm & Save"
                    : "Review Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCancelModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-line shadow-xl">
            <h3 className="font-head font-extrabold text-base text-navy-900 mb-1">
              Withdraw / Cancel Report
            </h3>
            <p className="text-xs text-ink-500 mb-4">
              State your reason for closing this report. Barangay officials and CCPO will be notified.
            </p>
            <form onSubmit={handleConfirmCancel} className="space-y-3 text-xs">
              <div className="space-y-2">
                {CANCEL_REASONS.map((r) => (
                  <label
                    key={r}
                    className="flex items-center gap-2.5 p-2.5 rounded-md border border-line bg-paper cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="cancelReason"
                      checked={cancelReason === r}
                      onChange={() => setCancelReason(r)}
                    />
                    <span className="font-semibold text-navy-900">{r}</span>
                  </label>
                ))}
              </div>
              {cancelReason === "Other reason" && (
                <input
                  type="text"
                  value={customCancelReason}
                  onChange={(e) => setCustomCancelReason(e.target.value)}
                  placeholder="Please state your reason..."
                  className="w-full rounded-md border border-line px-3 py-2 text-xs text-navy-900"
                  required
                />
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  className="px-3.5 py-2 rounded-md border border-line font-bold text-ink-600 cursor-pointer"
                >
                  Keep Active
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-md bg-danger text-white font-bold cursor-pointer"
                >
                  {busy ? "Closing..." : "Confirm Withdrawal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CaseStatusPage() {
  return (
    <RoleShell
      barangayNav="cases"
      title="Case Details"
      subtitle="Report timeline, AI match status and CCPO routing"
    >
      <Suspense fallback={<div className="text-sm text-ink-500">Loading case status...</div>}>
        <CaseStatusInner />
      </Suspense>
    </RoleShell>
  );
}
