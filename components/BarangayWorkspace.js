"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BarangayShell from "@/components/BarangayShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  BARANGAY_EMAIL_DOMAIN,
  createBarangayStaffAccount,
  friendlyAuthError,
  updateStaffCredentials,
} from "@/lib/auth";
import {
  acknowledgeInterAgencyAlert,
  approveReport,
  confirmPersonFoundFromMatch,
  deleteAnnouncement,
  deleteBarangayStaffAccount,
  deleteReport,
  escalateMatchToCcpo,
  flagReport,
  forwardReport,
  publishAnnouncement,
  rerunDeepFaceForMatch,
  reviewMatch,
  runAiScanAndPersistMatches,
  setReportStatus,
  subscribeAnnouncementsFrom,
  subscribeBarangayStaff,
  subscribeInterAgencyAlerts,
  updateBarangayStaffAccount,
} from "@/lib/liveData";
import { matchLikelihoodStyle } from "@/lib/aiMatcher";
import { barangayMetrics, toBarangayRow } from "@/lib/reportMapper";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import PasswordInput from "@/components/ui/PasswordInput";
import { EMPTY_NAME, composeFullName, nameParts, validateContact, validateNameParts } from "@/lib/validation";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import BarangaySelect, { CEBU_CITY_BARANGAYS } from "@/components/ui/BarangaySelect";
import { stationForBarangay, formatStation } from "@/lib/ccpoStations";

const STATUS_OPTIONS = [
  { value: "submitted", label: "Submitted (pending verify)" },
  { value: "pending_verification", label: "Pending verification" },
  { value: "verified", label: "Verified" },
  { value: "forwarded", label: "Forwarded to CCPO" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
];

/** Which workflow buttons are already done / unavailable for a report row. */
function reportActionState(r) {
  const raw = r?.rawStatus;
  const closed = raw === "resolved" || raw === "dismissed";
  const verified = raw === "verified" || raw === "forwarded" || raw === "resolved";
  const forwarded = raw === "forwarded" || raw === "resolved";
  const flagged = Boolean(r?.flagged);
  return {
    verified,
    forwarded,
    flagged,
    closed,
    canApprove: !verified && !flagged && !closed,
    canFlag: !flagged && !forwarded && !closed,
    canForward: verified && !forwarded && !flagged && !closed,
  };
}

function matchTierLabel(m) {
  if (m.status === "confirmed") return { text: "Confirmed", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" };
  if ((m.confidence || 0) >= 85) return { text: "High Likelihood", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" };
  return { text: "Possible Match", cls: "bg-amber-100 text-amber-800 border-amber-300" };
}

function matchStatusLabel(m) {
  if (m.status === "confirmed") return "Confirmed";
  if (m.escalatedToCcpo) return `With ${formatStation(m.escalatedToStation).short || "CCPO"}`;
  if (m.status === "needs_review") return "Needs Review";
  return "Pending Review";
}

function AiMatchBanner({ match, compact = false }) {
  const style = matchLikelihoodStyle(match.confidence, match.status);
  const formula =
    match.formula ||
    `0.80 × ${match.facialScore ?? 0}% (Face) + 0.20 × ${match.textScore ?? 0}% (Description)`;
  return (
    <div
      className={`${style.banner} border rounded-2xl flex items-center justify-between gap-3 shadow-xs ${
        compact ? "px-4 py-3" : "px-5 py-4"
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className={`w-3 h-3 rounded-full ${style.dot} animate-pulse shrink-0`} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${style.title} font-extrabold text-xs sm:text-sm`}>
              AI Match (80% Face + 20% Description)
            </span>
            <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${style.badge}`}>
              {style.label}
            </span>
            {match.faceVerified !== true && (
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                NLP Only · DeepFace Pending
              </span>
            )}
            {match.nameConflict && (
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300">
                ⚠ Name conflict – check
              </span>
            )}
          </div>
          <div className={`text-[11px] ${style.sub} mt-0.5 break-words`}>{formula}</div>
        </div>
      </div>
      <div className={`${compact ? "text-xl" : "text-2xl"} font-head font-extrabold ${style.scoreText} shrink-0`}>
        {match.confidence}%
      </div>
    </div>
  );
}

const GREYED =
  "disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 disabled:shadow-none disabled:cursor-not-allowed";

function Avatar({ photoUrl, initials, className }) {
  if (photoUrl) {
    return <img src={photoUrl} alt="" className={`${className} object-cover`} />;
  }
  return <div className={className}>{initials}</div>;
}

function StatusPill({ status }) {
  if (status === "New") {
    return (
      <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        Pending Verify
      </span>
    );
  }
  if (status === "Match") {
    return (
      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        ● AI Match
      </span>
    );
  }
  if (status === "Escalated") {
    return (
      <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        Escalated
      </span>
    );
  }
  if (status === "Verified") {
    return (
      <span className="bg-blue-50 text-[#1967D2] border border-blue-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        ✓ Verified
      </span>
    );
  }
  if (status === "Resolved") {
    return (
      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        ✓ Resolved
      </span>
    );
  }
  if (status === "Flagged") {
    return (
      <span className="bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
        ⚑ Flagged
      </span>
    );
  }
  if (status === "Dismissed") {
    return (
      <span className="bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap line-through">
        Dismissed
      </span>
    );
  }
  return (
    <span className="bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap">
      {status}
    </span>
  );
}

export default function BarangayWorkspace({ mode = "worker" }) {
  const router = useRouter();
  const isAdminPortal = mode === "admin";
  const allowedRoles = isAdminPortal
    ? ["barangay_admin"]
    : ["barangay_admin", "barangay_official"];

  const {
    configured,
    authLoading,
    live,
    loading,
    error,
    user,
    profile,
    role,
    allReports,
    matchByReport,
    matches,
  } = useLiveCases(allowedRoles);

  const isBarangayAdmin = role === "barangay_admin";
  const isBarangayWorker = role === "barangay_official";
  const isAuthorized = isAdminPortal
    ? Boolean(user && isBarangayAdmin)
    : Boolean(user && isBarangayWorker);
  const assignedBarangay = profile?.barangay || "";

  const [activeView, setActiveView] = useState("dashboard");
  const [dashTab, setDashTab] = useState("All");
  const [reportFilter, setReportFilter] = useState("all");
  const [reportSearch, setReportSearch] = useState("");
  const [caseFilter, setCaseFilter] = useState("all");
  const [caseSearch, setCaseSearch] = useState("");
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [selectedAlertId, setSelectedAlertId] = useState(null);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [announcements, setAnnouncements] = useState([]);
  const [ccpoAlerts, setCcpoAlerts] = useState([]);
  const [announcementTargets, setAnnouncementTargets] = useState([]);
  const [announcementPriority, setAnnouncementPriority] = useState("Normal");
  const [targetQuery, setTargetQuery] = useState("");

  const [staffList, setStaffList] = useState([]);
  const [staffForm, setStaffForm] = useState({
    ...EMPTY_NAME,
    email: "",
    password: "",
    position: "Barangay Desk Officer",
    contactNumber: "",
  });
  const [editingStaff, setEditingStaff] = useState(null);
  const [staffError, setStaffError] = useState("");
  const [confirmState, setConfirmState] = useState(null);
  const [confirmReason, setConfirmReason] = useState("");
  const [adminStatus, setAdminStatus] = useState({ status: "", flagged: false });

  useEffect(() => {
    if (!isAdminPortal && configured && !authLoading && isBarangayAdmin) {
      router.replace("/barangay/admin");
    }
  }, [isAdminPortal, configured, authLoading, isBarangayAdmin, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    const validViews = isAdminPortal
      ? ["dashboard", "reports", "cases", "alerts", "announcements", "staff"]
      : ["dashboard", "reports", "cases", "alerts", "announcements"];
    if (v && validViews.includes(v)) {
      setActiveView(v);
    }
  }, [isAdminPortal]);

  useEffect(() => {
    if (!live || !isAdminPortal || !isBarangayAdmin || !assignedBarangay) {
      setStaffList([]);
      return undefined;
    }
    return subscribeBarangayStaff(
      assignedBarangay,
      (rows) => setStaffList(rows),
      () => setStaffList([])
    );
  }, [live, isAdminPortal, isBarangayAdmin, assignedBarangay]);

  const actor = user
    ? {
        uid: user.uid,
        name: profile?.name || user.displayName || user.email,
        barangay: assignedBarangay,
      }
    : null;

  // Announcements published by this barangay (persisted; citizens of each target barangay see them).
  useEffect(() => {
    if (!live || !assignedBarangay) {
      setAnnouncements([]);
      return undefined;
    }
    return subscribeAnnouncementsFrom(
      assignedBarangay,
      (rows) => setAnnouncements(rows),
      () => setAnnouncements([])
    );
  }, [live, assignedBarangay]);

  const myStation = useMemo(() => stationForBarangay(assignedBarangay), [assignedBarangay]);
  const stationBarangays = useMemo(
    () =>
      myStation
        ? CEBU_CITY_BARANGAYS.filter(
            (b) => stationForBarangay(b)?.station.number === myStation.station.number
          )
        : [],
    [myStation]
  );

  useEffect(() => {
    if (assignedBarangay) setAnnouncementTargets((t) => (t.length ? t : [assignedBarangay]));
  }, [assignedBarangay]);

  useEffect(() => {
    if (!live) {
      setCcpoAlerts([]);
      return undefined;
    }
    return subscribeInterAgencyAlerts(
      (rows) => {
        const norm = String(assignedBarangay || "").trim().toLowerCase();
        const mine = rows.filter((a) => {
          const targets = Array.isArray(a.targetBarangays) ? a.targetBarangays : [];
          return targets.some((t) => {
            const tv = String(t || "")
              .replace(/^brgy\.?\s*/i, "")
              .trim()
              .toLowerCase();
            return tv === "all" || (norm && tv === norm);
          });
        });
        setCcpoAlerts(mine);
      },
      () => setCcpoAlerts([])
    );
  }, [live, assignedBarangay]);

  const scopedReports = useMemo(() => {
    if (!live) return [];
    // Barangay admins control the whole workflow, so they also see dismissed reports
    // (to restore them); workers only see the active queue.
    const activeOnly = isAdminPortal
      ? allReports
      : allReports.filter((r) => r.status !== "dismissed");
    if (!assignedBarangay) return activeOnly;
    const norm = assignedBarangay.trim().toLowerCase();
    return activeOnly.filter((r) => {
      const brgy = String(r.barangay || "").trim().toLowerCase();
      const loc = String(r.location || "").trim().toLowerCase();
      return brgy === norm || loc.includes(norm);
    });
  }, [live, allReports, assignedBarangay, isAdminPortal]);

  const rows = useMemo(
    () => scopedReports.map((r) => toBarangayRow(r, matchByReport.get(r.id))),
    [scopedReports, matchByReport]
  );

  const metrics = barangayMetrics(rows);

  const scopedReportIds = useMemo(
    () => new Set(scopedReports.map((r) => r.id)),
    [scopedReports]
  );

  const barangayMatches = useMemo(() => {
    if (!live) return [];
    return matches
      .filter(
        (m) =>
          (m.status === "confirmed" || m.matchTier !== "hidden" || (m.confidence || 0) >= 70) &&
          (scopedReportIds.has(m.missingReportId) ||
            scopedReportIds.has(m.sightingReportId))
      )
      .map((m) => {
        const missingReport = allReports.find((r) => r.id === m.missingReportId) || null;
        const sightingReport = allReports.find((r) => r.id === m.sightingReportId) || null;
        return { match: m, missingReport, sightingReport };
      })
      .sort((a, b) => (b.match.confidence || 0) - (a.match.confidence || 0));
  }, [live, matches, scopedReportIds, allReports]);

  const pendingAlertsCount = useMemo(
    () =>
      barangayMatches.filter(
        ({ match }) =>
          match.status === "pending" || match.status === "pending_verification"
      ).length,
    [barangayMatches]
  );

  const reportQueue = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (reportFilter === "pending" && r.status !== "New") return false;
      if (reportFilter === "missing" && r.type !== "missing") return false;
      if (reportFilter === "sighting" && r.type !== "sighting") return false;
      if (reportFilter === "flagged" && r.status !== "Flagged") return false;
      if (reportFilter === "dismissed") {
        if (r.status !== "Dismissed") return false;
      } else if (r.status === "Dismissed") {
        return false;
      }
      if (q) {
        const hay = `${r.id} ${r.personName} ${r.lastSeen} ${r.reporter} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, reportFilter, reportSearch]);

  const selectedReport =
    reportQueue.find((r) => r.docId === selectedReportId) ||
    rows.find((r) => r.docId === selectedReportId) ||
    reportQueue[0] ||
    null;

  useEffect(() => {
    setAdminStatus({
      status: selectedReport?.rawStatus || "submitted",
      flagged: Boolean(selectedReport?.flagged),
    });
  }, [selectedReport?.docId, selectedReport?.rawStatus, selectedReport?.flagged]);

  const casesList = useMemo(() => {
    const q = caseSearch.trim().toLowerCase();
    return rows.filter((r) => {
      const isCase =
        r.status === "Verified" ||
        r.status === "Escalated" ||
        r.status === "Match" ||
        r.status === "Resolved";
      if (!isCase) return false;
      if (caseFilter === "verified" && r.status !== "Verified" && r.status !== "Match") return false;
      if (caseFilter === "escalated" && r.status !== "Escalated") return false;
      if (caseFilter === "resolved" && r.status !== "Resolved") return false;
      if (q) {
        const hay = `${r.id} ${r.personName} ${r.lastSeen} ${r.reporter}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, caseFilter, caseSearch]);

  const selectedAlertItem =
    barangayMatches.find((item) => item.match.id === selectedAlertId) ||
    barangayMatches[0] ||
    null;

  const dashboardRows = useMemo(() => {
    if (dashTab === "Pending Verify") return rows.filter((r) => r.status === "New");
    if (dashTab === "AI Alerts") return rows.filter((r) => r.status === "Match" || r.scoreNum > 0);
    if (dashTab === "Verified") {
      return rows.filter((r) => r.status === "Verified" || r.status === "Escalated" || r.status === "Resolved");
    }
    return rows;
  }, [rows, dashTab]);

  function showNotification(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function runAction(liveFn, successMsg) {
    if (busy) return;
    if (!live) {
      showNotification("Sign in with an authorized Barangay account to perform live actions.");
      return;
    }
    setBusy(true);
    try {
      await liveFn();
      showNotification(successMsg);
    } catch (e) {
      showNotification(
        e?.code === "tracenet/invalid-input"
          ? e.message
          : e?.code === "permission-denied"
          ? "Action blocked: Firestore denied the write for this account."
          : "Action failed. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  function openReportInQueue(row) {
    setSelectedReportId(row.docId);
    setActiveView("reports");
  }

  // ---- Confirm-first workflow actions --------------------------------------
  function askConfirm(config) {
    setConfirmReason(config.defaultReason || "");
    setConfirmState(config);
  }

  async function runConfirmed() {
    if (!confirmState) return;
    const { run, success } = confirmState;
    const reason = confirmReason.trim();
    await runAction(() => run(reason), typeof success === "function" ? success(reason) : success);
    setConfirmState(null);
  }

  function handleApproveReport(r) {
    askConfirm({
      title: `Approve & verify ${r.id}?`,
      body: (
        <>
          <p>
            <strong>{r.personName}</strong> · {r.barangay}. Verifying confirms this report is valid
            for your jurisdiction. It can then be forwarded to the CCPO station.
          </p>
          <p className="text-slate-400">AI matching stays available at any time.</p>
        </>
      ),
      confirmLabel: "Yes, approve & verify",
      tone: "success",
      run: () => approveReport(r.docId, actor),
      success: `Report ${r.id} approved and verified.`,
    });
  }

  function handleFlagReport(r) {
    askConfirm({
      title: `Flag ${r.id}?`,
      body: (
        <p>
          Flagged reports are held back from CCPO forwarding until an admin restores them. State the
          reason so the reporter and other officials know what to fix.
        </p>
      ),
      reasonLabel: "Reason for flagging",
      reasonRequired: true,
      defaultReason: "Duplicate / incomplete report",
      confirmLabel: "Flag report",
      tone: "danger",
      run: (reason) => flagReport(r.docId, reason, actor),
      success: (reason) => `Report ${r.id} flagged: ${reason}`,
    });
  }

  function handleForwardToCCPO(r) {
    const routed = stationForBarangay(r.rawBarangay);
    if (!routed) {
      showNotification(`Report ${r.id} has no Cebu City barangay, so it can't be routed to a station.`);
      return;
    }
    askConfirm({
      title: `Forward ${r.id} to CCPO?`,
      body: (
        <>
          <p>
            Last seen in <strong>{r.barangay}</strong>, so this case goes to the station with
            jurisdiction:
          </p>
          <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 font-bold text-[#0B2240]">
            {routed.station.short}
            <span className="block font-medium text-slate-500">
              {routed.station.street} · {routed.station.area}
            </span>
          </p>
          {routed.source === "nearest" && (
            <p className="text-slate-400">
              Station assigned by nearest jurisdiction. Official mapping can be set in
              lib/ccpoStations.js.
            </p>
          )}
        </>
      ),
      confirmLabel: `Forward to ${routed.station.short}`,
      tone: "navy",
      run: () => forwardReport(r.docId, actor, { barangay: r.rawBarangay }),
      success: `Report ${r.id} forwarded to ${routed.station.short}.`,
    });
  }

  function handleSetStatus(r, nextStatus, nextFlagged) {
    const label = STATUS_OPTIONS.find((o) => o.value === nextStatus)?.label || nextStatus;
    askConfirm({
      title: `Update ${r.id} status?`,
      body: (
        <p>
          Change status to <strong>{label}</strong>
          {nextFlagged ? " (flagged)" : ""}. This overrides the current workflow stage.
        </p>
      ),
      reasonLabel: "Note (saved with the report)",
      confirmLabel: "Update status",
      tone: "primary",
      run: (note) =>
        setReportStatus(
          r.docId,
          { status: nextStatus, flagged: nextFlagged, note },
          actor,
          { barangay: r.rawBarangay, verifiedAt: r.verifiedAt }
        ),
      success: `Report ${r.id} set to ${label}.`,
    });
  }

  function handleDeleteReport(r) {
    askConfirm({
      title: `Delete ${r.id} permanently?`,
      body: (
        <p>
          This removes <strong>{r.personName}</strong>&apos;s report and its AI matches. It can&apos;t
          be undone. Prefer <em>Dismissed</em> if you may need it later.
        </p>
      ),
      confirmLabel: "Delete report",
      tone: "danger",
      run: async () => {
        await deleteReport(r.docId);
        setSelectedReportId(null);
      },
      success: `Report ${r.id} deleted.`,
    });
  }

  function handleConfirmPersonFound(item) {
    const personName = item.missingReport?.name || item.sightingReport?.name || "this person";
    const foundLoc =
      item.sightingReport?.location ||
      (item.sightingReport?.barangay ? `Brgy. ${item.sightingReport.barangay}` : "the reported location");
    askConfirm({
      title: `Confirm ${personName} was found?`,
      body: (
        <>
          <p>
            This confirms the AI match (<strong>{item.match.confidence}%</strong>) and marks{" "}
            <strong>{personName}</strong> as <strong>Found / Resolved</strong> directly at{" "}
            <strong>{brgyLabel}</strong> without escalating to CCPO.
          </p>
          <p className="text-slate-500">
            Found location: <strong>{foundLoc}</strong>. Both web and mobile reporters will be
            notified immediately.
          </p>
        </>
      ),
      reasonLabel: "Confirmation note (optional — shown to reporter)",
      defaultReason: "",
      confirmLabel: "✓ Confirm Person Found",
      tone: "success",
      run: (note) =>
        confirmPersonFoundFromMatch(
          item.match,
          item.missingReport,
          item.sightingReport,
          actor,
          note
        ),
      success: `${personName} confirmed found & resolved locally. Web & mobile reporters notified (not escalated to CCPO).`,
    });
  }

  function handleConfirmMatch(item) {
    const label = item.missingReport?.name || item.match.id;
    askConfirm({
      title: "Confirm this AI match?",
      body: (
        <>
          <p>
            <strong>{item.missingReport?.name || "Missing person"}</strong> ↔{" "}
            <strong>{item.sightingReport?.name || "Sighting"}</strong> · AI score{" "}
            <strong>{item.match.confidence}%</strong>.
          </p>
          <p>
            Only confirm if you are sure the photos show the same person. The reporter and CCPO will
            be notified.
          </p>
        </>
      ),
      confirmLabel: "Yes, confirm match",
      tone: "success",
      run: () => reviewMatch(item.match.id, "confirmed", actor),
      success: `AI match confirmed for ${label}. Reporter and CCPO can now see it.`,
    });
  }

  function handleEscalateMatch(item) {
    const routed =
      stationForBarangay(item.missingReport?.barangay) ||
      stationForBarangay(item.sightingReport?.barangay);
    if (!routed) {
      showNotification("Neither report has a Cebu City barangay, so this match can't be routed to a station.");
      return;
    }
    askConfirm({
      title: "Send this match to CCPO for review?",
      body: (
        <>
          <p>
            Use this when you can&apos;t tell for sure if it&apos;s the same person. CCPO officers at{" "}
            <strong>{routed.station.short}</strong> ({routed.station.street}) compare the faces
            feature-by-feature (FISWG) and confirm or reject the match.
          </p>
          <p className="text-slate-400">
            AI score {item.match.confidence}% · {item.missingReport?.name || "Missing person"} ↔{" "}
            {item.sightingReport?.name || "Sighting"}
          </p>
        </>
      ),
      reasonLabel: "Note for CCPO (optional)",
      defaultReason: "",
      confirmLabel: `Send to ${routed.station.short}`,
      tone: "primary",
      run: (note) =>
        escalateMatchToCcpo(item.match, item.missingReport, item.sightingReport, actor, note),
      success: `Match sent to ${routed.station.short} for FISWG review.`,
    });
  }

  async function handleRerunDeepFace(item) {
    if (!item?.match || !live || busy) return;
    setBusy(true);
    try {
      const res = await rerunDeepFaceForMatch(
        item.match,
        item.missingReport,
        item.sightingReport
      );
      showNotification(
        res.upgraded
          ? `✓ DeepFace 80/20 updated: ${res.confidence}% (${res.facialScore}% Face + ${res.textScore}% Text).`
          : `Re-checked pair (${res.confidence}% NLP) — ${res.flags?.[0] || "DeepFace embeddings not yet available on one of the photos"}.`
      );
    } catch (e) {
      showNotification(e?.message || "Could not re-run DeepFace right now.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAiScanForReport(docId) {
    const target = allReports.find((r) => r.id === docId);
    if (!target || !live) return;
    setBusy(true);
    try {
      const created = await runAiScanAndPersistMatches(target, allReports, matches, 70);
      const updated = created.updatedCount || 0;
      const df = created.deepface;
      const dfWarning =
        df && !df.active
          ? df.configured
            ? ` (DeepFace service unreachable: ${df.error || "waking up"} — try again in a moment)`
            : " (DeepFace AI_SERVICE_URL is not configured on Vercel — text-only fallback used)"
          : "";
      showNotification(
        created.length || updated
          ? `AI Scan: ${created.length} new match(es)${updated ? `, ${updated} upgraded with DeepFace` : ""}${dfWarning}`
          : `AI Scan complete — no new candidate matches.${dfWarning}`
      );
    } catch {
      showNotification("Could not complete AI Scan right now.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRunFullBarangayScan() {
    if (!live || scopedReports.length === 0) return;
    setBusy(true);
    try {
      let totalCreated = 0;
      let totalUpdated = 0;
      let lastDf = null;
      const existing = [...matches];
      // Scan both open missing reports AND open sightings in this barangay against
      // ALL open opposite-type reports citywide (regardless of barangay).
      const targets = scopedReports.filter(
        (r) => r.status !== "resolved" && r.status !== "dismissed"
      );
      if (targets.length === 0) {
        showNotification("No open reports to scan.");
        return;
      }
      for (const target of targets) {
        const created = await runAiScanAndPersistMatches(target, allReports, existing, 70);
        totalCreated += created.length;
        totalUpdated += created.updatedCount || 0;
        if (created.deepface) lastDf = created.deepface;
        for (const c of created) {
          existing.push({
            id: c.id,
            missingReportId: c.missingReportId,
            sightingReportId: c.sightingReportId,
            faceVerified: c.faceVerified === true,
          });
        }
      }
      const dfWarning =
        lastDf && !lastDf.active
          ? lastDf.configured
            ? ` (DeepFace service unreachable: ${lastDf.error || "waking up"} — try again in a moment)`
            : " (DeepFace AI_SERVICE_URL is not configured on Vercel — text-only fallback used)"
          : "";
      showNotification(
        totalCreated > 0 || totalUpdated > 0
          ? `AI Scan: ${totalCreated} new match(es)${totalUpdated ? `, ${totalUpdated} upgraded with DeepFace` : ""}.${dfWarning}`
          : `AI Scan complete — no new candidate matches.${dfWarning}`
      );
    } catch {
      showNotification("AI Scan failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateStaff(e) {
    e.preventDefault();
    if (!isAdminPortal || !isBarangayAdmin || !assignedBarangay) return;
    setStaffError("");
    const nameError = validateNameParts(staffForm, { label: "Worker's" });
    if (nameError) {
      setStaffError(nameError);
      return;
    }
    const contactError = validateContact(staffForm.contactNumber, { required: false });
    if (contactError) {
      setStaffError(contactError);
      return;
    }
    if (!staffForm.email.trim() || staffForm.password.length < 6) {
      setStaffError("Provide a username or email and a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      const created = await createBarangayStaffAccount({
        ...staffForm,
        barangay: assignedBarangay,
        createdByUid: user?.uid,
        createdByName: actor?.name,
      });
      setStaffForm({
        ...EMPTY_NAME,
        email: "",
        password: "",
        position: "Barangay Desk Officer",
        contactNumber: "",
      });
      showNotification(
        `Created Barangay Worker account (${created.email}) for Brgy. ${assignedBarangay}.`
      );
    } catch (err) {
      setStaffError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveStaffEdit(e) {
    e.preventDefault();
    if (!isAdminPortal || !isBarangayAdmin || !editingStaff?.uid) return;
    setStaffError("");
    const nameError = validateNameParts(editingStaff, { label: "Worker's" });
    if (nameError) {
      setStaffError(nameError);
      return;
    }
    const contactError = validateContact(editingStaff.contactNumber, { required: false });
    if (contactError) {
      setStaffError(contactError);
      return;
    }
    setBusy(true);
    try {
      const profilePatch = {
        firstName: editingStaff.firstName,
        middleName: editingStaff.middleName,
        lastName: editingStaff.lastName,
        name: composeFullName(editingStaff),
        position: editingStaff.position.trim(),
        contactNumber: editingStaff.contactNumber.trim(),
        status: editingStaff.status,
      };
      const credRes = await updateStaffCredentials({
        uid: editingStaff.uid,
        oldEmail: editingStaff.originalEmail || "",
        newEmail: editingStaff.email || "",
        newPassword: editingStaff.newPassword || "",
        profilePatch,
      });
      if (!credRes.migrated) {
        await updateBarangayStaffAccount(editingStaff.uid, profilePatch, actor);
      }
      showNotification(
        credRes.migrated
          ? `Updated ${composeFullName(editingStaff)} with new login (${credRes.email}) & password.`
          : credRes.resetEmailSent
          ? `Updated ${composeFullName(editingStaff)} and sent a password reset link to ${credRes.email}.`
          : `Updated account for ${composeFullName(editingStaff)}.`
      );
      setEditingStaff(null);
    } catch (err) {
      setStaffError(friendlyAuthError(err) || "Could not update staff account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStaff(member) {
    if (!isAdminPortal || !isBarangayAdmin || member.uid === user?.uid) return;
    if (!window.confirm(`Remove ${member.name || member.email} from Brgy. ${assignedBarangay}?`)) {
      return;
    }
    setBusy(true);
    try {
      await deleteBarangayStaffAccount(member.uid);
      showNotification(`Removed ${member.name || member.email} from Brgy. ${assignedBarangay}.`);
    } catch {
      setStaffError("Could not delete staff account.");
    } finally {
      setBusy(false);
    }
  }

  if (!isAdminPortal && configured && !authLoading && isBarangayAdmin) {
    return (
      <div className="min-h-screen bg-[#EEF2F7] flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-2">
          <div className="text-sm font-extrabold text-[#0B2240]">
            Opening Barangay Admin Portal…
          </div>
          <p className="text-xs text-slate-500">
            Redirecting your Barangay Admin account to its dedicated console.
          </p>
        </div>
      </div>
    );
  }

  if (configured && !authLoading && !isAuthorized) {
    return (
      <div className="min-h-screen bg-[#EEF2F7] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center text-xl">
            🔒
          </div>
          <h1 className="text-lg font-extrabold text-[#0B2240]">
            {isAdminPortal ? "Barangay Admin Access Restricted" : "Barangay Portal Access Restricted"}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {isAdminPortal ? (
              <>
                This dedicated console is restricted to designated{" "}
                <strong>Barangay Administrators</strong>. Regular Barangay Desk Workers use the
                Barangay Worker Dashboard.
              </>
            ) : (
              <>
                This web portal is restricted to authorized <strong>Barangay Admins</strong> and{" "}
                <strong>Barangay Desk Workers</strong>. Please sign in with your official Barangay
                account.
              </>
            )}
          </p>
          {isAdminPortal && isBarangayWorker ? (
            <Link
              href="/barangay/dashboard"
              className="inline-block w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs transition-colors"
            >
              Go to Barangay Worker Dashboard
            </Link>
          ) : (
            <Link
              href="/barangay/login"
              className="inline-block w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs transition-colors"
            >
              Go to Barangay Official Login
            </Link>
          )}
        </div>
      </div>
    );
  }

  const brgyLabel = assignedBarangay
    ? `Barangay ${assignedBarangay}`
    : isAdminPortal
    ? "Barangay Admin"
    : "Barangay Portal";

  const viewMeta = {
    dashboard: {
      title: `${brgyLabel} — ${isAdminPortal ? "Admin Dashboard" : "Desk Dashboard"}`,
      subtitle: `${
        isAdminPortal ? "Barangay Admin" : "Barangay Worker"
      } · Report Verification, Case Tracking & AI Alert Review`,
    },
    reports: {
      title: `${brgyLabel} — Incoming Reports & Verification`,
      subtitle: "Review citizen missing-person & sighting reports, verify accuracy, flag duplicates, or forward to CCPO",
    },
    cases: {
      title: `${brgyLabel} — Active & Escalated Cases`,
      subtitle: "Track verified cases, CCPO escalations, and resolved reports within your barangay jurisdiction",
    },
    alerts: {
      title: `${brgyLabel} — AI Match Alerts`,
      subtitle: "Review 80/20 DeepFace + spaCy AI candidate matches and citizen match feedback",
    },
    announcements: {
      title: `${brgyLabel} — Community Announcements`,
      subtitle: `Publish missing-person advisories and safety broadcasts for ${brgyLabel}`,
    },
    staff: {
      title: `${brgyLabel} — Barangay Staff Accounts`,
      subtitle: `Barangay Admin Only · Create, edit, suspend, and remove ${brgyLabel} desk worker accounts`,
    },
  };

  const currentMeta = viewMeta[activeView] || viewMeta.dashboard;

  return (
    <BarangayShell
      mode={isAdminPortal ? "admin" : "worker"}
      title={currentMeta.title}
      subtitle={currentMeta.subtitle}
      counts={{
        pendingVerify: metrics.pendingVerify,
        active: casesList.length,
        aiMatches: pendingAlertsCount,
        staffCount: staffList.length,
      }}
      activeNav={activeView}
      onSelectNav={(id) => setActiveView(id)}
    >
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#1967D2]"
        >
          {toast}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        busy={busy}
        reasonLabel={confirmState?.reasonLabel}
        reasonRequired={confirmState?.reasonRequired}
        reason={confirmReason}
        onReasonChange={setConfirmReason}
        onConfirm={runConfirmed}
        onCancel={() => setConfirmState(null)}
      >
        {confirmState?.body}
      </ConfirmDialog>

      <DataModeBanner
        live={live}
        loading={loading}
        error={error}
        configured={configured}
        authLoading={authLoading}
        loginHref="/barangay/login"
      />

      {activeView === "dashboard" && (
        <div className="space-y-6">
          {ccpoAlerts.length > 0 && (
            <div className="bg-rose-50/80 border border-rose-200 rounded-2xl p-4 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-rose-800 flex items-center gap-2">
                  <span>📡</span> CCPO Inter-Agency Alerts ({ccpoAlerts.length})
                </div>
              </div>
              {ccpoAlerts.slice(0, 3).map((a) => {
                const acked = (a.acknowledgedBy || []).some(
                  (x) =>
                    String(x.barangay || "").toLowerCase() ===
                    String(assignedBarangay || "").toLowerCase()
                );
                return (
                  <div
                    key={a.id}
                    className="bg-white rounded-xl border border-rose-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-[#0B2240]">{a.title}</div>
                      <div className="text-slate-600 mt-0.5">{a.body}</div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        From {a.sourceStation || "CCPO Command"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || acked}
                      onClick={() =>
                        runAction(
                          () =>
                            acknowledgeInterAgencyAlert(
                              a.id,
                              a.acknowledgedBy,
                              assignedBarangay || "Barangay Desk",
                              actor
                            ),
                          "Acknowledged CCPO inter-agency alert."
                        )
                      }
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer ${
                        acked
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                          : "bg-rose-600 hover:bg-rose-700 text-white"
                      }`}
                    >
                      {acked ? "✓ Acknowledged" : "✓ Acknowledge"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              isAdminPortal ? "lg:grid-cols-5" : "lg:grid-cols-4"
            } gap-4`}
          >
            <button
              type="button"
              onClick={() => setActiveView("cases")}
              className="text-left bg-blue-50/70 border border-blue-200/80 hover:border-[#1967D2] rounded-2xl p-5 shadow-xs transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600">Active Cases</span>
                <span className="w-8 h-8 rounded-xl bg-blue-100 text-[#1967D2] flex items-center justify-center text-sm">
                  📋
                </span>
              </div>
              <div className="text-3xl font-head font-extrabold text-[#1967D2]">
                {metrics.active}
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-1">
                {assignedBarangay ? `In Brgy. ${assignedBarangay}` : "Open barangay reports"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("reports")}
              className="text-left bg-amber-50/70 border border-amber-200/80 hover:border-amber-500 rounded-2xl p-5 shadow-xs transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600">Pending Verify</span>
                <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-sm">
                  ⏳
                </span>
              </div>
              <div className="text-3xl font-head font-extrabold text-amber-600">
                {metrics.pendingVerify}
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-1">
                Awaiting desk validation
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("alerts")}
              className="text-left bg-emerald-50/70 border border-emerald-200/80 hover:border-emerald-500 rounded-2xl p-5 shadow-xs transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600">AI Match Alerts</span>
                <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-sm">
                  🤖
                </span>
              </div>
              <div className="text-3xl font-head font-extrabold text-emerald-600">
                {pendingAlertsCount}
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-1">
                Awaiting review
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCaseFilter("escalated");
                setActiveView("cases");
              }}
              className="text-left bg-rose-50/70 border border-rose-200/80 hover:border-rose-500 rounded-2xl p-5 shadow-xs transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600">Escalated</span>
                <span className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center text-sm">
                  🚨
                </span>
              </div>
              <div className="text-3xl font-head font-extrabold text-rose-600">
                {metrics.escalated}
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-1">
                Forwarded to CCPO Station
              </div>
            </button>

            {isAdminPortal && (
              <button
                type="button"
                onClick={() => setActiveView("staff")}
                className="text-left bg-indigo-50/70 border border-indigo-200/80 hover:border-indigo-500 rounded-2xl p-5 shadow-xs transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-600">Desk Staff</span>
                  <span className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm">
                    👥
                  </span>
                </div>
                <div className="text-3xl font-head font-extrabold text-indigo-700">
                  {staffList.length}
                </div>
                <div className="text-[11px] text-slate-500 font-medium mt-1">
                  Manage worker accounts →
                </div>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/80 p-1.5 rounded-2xl shadow-xs">
              {["All", "Pending Verify", "AI Alerts", "Verified"].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDashTab(t)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    dashTab === t
                      ? "bg-[#1967D2] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  {t === "AI Alerts" ? `AI Alerts (${pendingAlertsCount})` : t}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/report-missing"
                className="px-3.5 py-2 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-xs font-bold text-white shadow-xs transition-colors"
              >
                + Report Missing
              </Link>
              <button
                type="button"
                onClick={() => setActiveView("reports")}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#1967D2] text-xs font-bold text-[#0B2240] cursor-pointer"
              >
                Open Reports Queue →
              </button>
              {isAdminPortal && (
                <button
                  type="button"
                  onClick={() => setActiveView("staff")}
                  className="px-3.5 py-2 rounded-xl bg-[#0B2240] hover:bg-[#16355D] text-xs font-bold text-white cursor-pointer"
                >
                  + Manage Staff
                </button>
              )}
            </div>
          </div>

          {dashboardRows.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-sm text-slate-500 shadow-xs">
              {loading
                ? "Loading live reports…"
                : `No reports for ${brgyLabel} yet. Reports filed from the mobile app or website will appear here in real time.`}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0B2240] text-white text-[11px] font-bold uppercase tracking-wider">
                      <th className="py-3.5 px-5">Report</th>
                      <th className="py-3.5 px-5">Name / Age</th>
                      <th className="py-3.5 px-5">Type</th>
                      <th className="py-3.5 px-5">Submitted</th>
                      <th className="py-3.5 px-5">Status</th>
                      <th className="py-3.5 px-5">AI Score</th>
                      <th className="py-3.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs divide-y divide-slate-100">
                    {dashboardRows.map((r, idx) => (
                      <tr
                        key={r.docId || r.id}
                        className={`${
                          idx % 2 === 1 ? "bg-slate-50/50" : "bg-white"
                        } hover:bg-blue-50/40 transition-colors`}
                      >
                        <td className="py-3.5 px-5 font-mono font-bold text-slate-600">{r.id}</td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <Avatar
                              photoUrl={r.photoUrl}
                              initials={r.initials}
                              className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-[11px] text-[#0B2240] shrink-0"
                            />
                            <div>
                              <div className="font-bold text-[#0B2240]">{r.name}</div>
                              <div className="text-[11px] text-slate-400">{r.lastSeen}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              r.type === "sighting"
                                ? "bg-teal-50 text-teal-700 border border-teal-200"
                                : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {r.type === "sighting" ? "Sighting" : "Missing"}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-slate-500 font-medium">{r.submitted}</td>
                        <td className="py-3.5 px-5">
                          <StatusPill status={r.status} />
                          {(r.riskLevel === "high" || r.isTextOnlyMatch) && r.status !== "Resolved" && (
                            <span className="ml-1.5 bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full">
                              ⚠ No Photo
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5">
                          {r.scoreNum > 0 ? (
                            <span className="font-extrabold text-[#1967D2]">{r.score}</span>
                          ) : (
                            <span className="text-slate-400 font-medium">{r.score}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => openReportInQueue(r)}
                            className="text-xs font-bold text-[#1967D2] bg-blue-50 hover:bg-[#1967D2] hover:text-white border border-blue-200/80 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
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
          )}
        </div>
      )}

      {activeView === "reports" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all", label: `All Reports (${rows.length})` },
                { id: "pending", label: `Pending Verify (${metrics.pendingVerify})` },
                { id: "missing", label: "Missing Persons" },
                { id: "sighting", label: "Found / Sightings" },
                { id: "flagged", label: "Flagged" },
                ...(isAdminPortal
                  ? [{ id: "dismissed", label: `Dismissed (${rows.filter((r) => r.status === "Dismissed").length})` }]
                  : []),
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReportFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    reportFilter === f.id
                      ? "bg-[#1967D2] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Search name, report ID, location..."
              className="w-full sm:w-64 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:outline-none focus:border-[#1967D2]"
            />
          </div>

          {reportQueue.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-xs">
              <div className="text-2xl">📄</div>
              <div className="font-bold text-sm text-[#0B2240]">
                No reports in this queue
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {loading
                  ? "Loading live reports..."
                  : `Incoming citizen missing-person and sighting reports filed under ${brgyLabel} will appear here for first-level verification.`}
              </p>
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
                {reportQueue.map((r) => {
                  const active = selectedReport?.docId === r.docId;
                  return (
                    <button
                      key={r.docId || r.id}
                      type="button"
                      onClick={() => setSelectedReportId(r.docId)}
                      className={`w-full text-left bg-white rounded-2xl border p-4 shadow-xs transition-all cursor-pointer ${
                        active
                          ? "border-[#1967D2] ring-2 ring-blue-100"
                          : "border-slate-200/80 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            photoUrl={r.photoUrl}
                            initials={r.initials}
                            className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-xs text-[#0B2240] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-[#0B2240] truncate">
                              {r.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {r.id} · {r.submitted}
                            </div>
                          </div>
                        </div>
                        <StatusPill status={r.status} />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate">{r.lastSeen}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            r.type === "sighting"
                              ? "bg-teal-50 text-teal-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {r.type === "sighting" ? "Sighting" : "Missing"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7">
                {selectedReport && (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-5">
                    <div className="flex flex-col sm:flex-row gap-5">
                      <div className="w-28 h-32 rounded-2xl bg-blue-50 border border-blue-200 flex flex-col items-center justify-center shrink-0 mx-auto sm:mx-0 overflow-hidden">
                        {selectedReport.photoUrl ? (
                          <img
                            src={selectedReport.photoUrl}
                            alt={selectedReport.personName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <>
                            <div className="w-14 h-14 rounded-full bg-blue-200/80 flex items-center justify-center text-[#0B2240] font-extrabold text-xl">
                              {selectedReport.initials}
                            </div>
                            <span className="text-[10px] font-bold text-[#1967D2] mt-2">
                              No photo
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex-1 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <div>
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                              Report {selectedReport.id} ·{" "}
                              {selectedReport.type === "sighting"
                                ? "Found / Sighting"
                                : "Missing Person"}
                            </span>
                            <h3 className="text-base font-head font-extrabold text-[#0B2240]">
                              {selectedReport.personName}
                            </h3>
                          </div>
                          <StatusPill status={selectedReport.status} />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-y-1.5">
                          <span className="text-slate-400 font-medium">Age / Gender:</span>
                          <span className="font-bold text-slate-800">{selectedReport.ageGender}</span>
                          <span className="text-slate-400 font-medium">Jurisdiction:</span>
                          <span className="font-bold text-slate-800">{selectedReport.barangay}</span>
                          <span className="text-slate-400 font-medium">Location:</span>
                          <span className="font-bold text-slate-800">{selectedReport.lastSeen}</span>
                          <span className="text-slate-400 font-medium">Reporter:</span>
                          <span className="font-bold text-slate-800">{selectedReport.reporter}</span>
                        </div>

                        <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-slate-600 italic text-xs">
                          {selectedReport.description}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const st = reportActionState(selectedReport);
                      const rawReport = allReports.find((x) => x.id === selectedReport.docId);
                      const hasScanned = Boolean(rawReport?.aiScan?.scannedAt);
                      const canScan = !st.closed;
                      const reportMatches = barangayMatches.filter(
                        ({ match }) =>
                          match.missingReportId === selectedReport.docId ||
                          match.sightingReportId === selectedReport.docId
                      );
                      const routed = stationForBarangay(selectedReport.rawBarangay);
                      const assigned = selectedReport.assignedStation
                        ? formatStation(selectedReport.assignedStation)
                        : null;
                      return (
                        <>
                          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-bold text-slate-700">CCPO station:</span>
                            {assigned ? (
                              <span>
                                Forwarded to <strong>{assigned.short}</strong> · {assigned.street}
                              </span>
                            ) : routed ? (
                              <span>
                                Will route to <strong>{routed.station.short}</strong> ·{" "}
                                {routed.station.street}
                              </span>
                            ) : (
                              <span className="text-rose-600">No Cebu City barangay on this report</span>
                            )}
                            {selectedReport.flagged && selectedReport.flagReason && (
                              <span className="basis-full text-rose-600">
                                ⚑ Flag reason: {selectedReport.flagReason}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              disabled={busy || !st.canApprove}
                              onClick={() => handleApproveReport(selectedReport)}
                              title={st.verified ? "Already verified" : st.flagged ? "Flagged reports can't be approved" : undefined}
                              className={`bg-emerald-600 hover:bg-emerald-700 text-white border border-transparent font-bold text-xs py-2.5 px-3 rounded-xl shadow-xs transition-colors cursor-pointer ${GREYED}`}
                            >
                              {st.verified ? "✓ Verified" : "✓ Approve & Verify"}
                            </button>
                            <button
                              type="button"
                              disabled={busy || !st.canFlag}
                              onClick={() => handleFlagReport(selectedReport)}
                              title={st.flagged ? "Already flagged" : st.forwarded ? "Already with CCPO" : undefined}
                              className={`bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold text-xs py-2.5 px-3 rounded-xl transition-colors cursor-pointer ${GREYED}`}
                            >
                              {st.flagged ? "⚑ Flagged" : "✕ Flag Report"}
                            </button>
                            <button
                              type="button"
                              disabled={busy || !st.canForward}
                              onClick={() => handleForwardToCCPO(selectedReport)}
                              title={
                                st.forwarded
                                  ? "Already forwarded"
                                  : !st.verified
                                  ? "Approve & verify the report first"
                                  : st.flagged
                                  ? "Flagged reports can't be forwarded"
                                  : undefined
                              }
                              className={`bg-[#0B2240] hover:bg-[#16355D] text-white border border-transparent font-bold text-xs py-2.5 px-3 rounded-xl shadow-xs transition-colors cursor-pointer ${GREYED}`}
                            >
                              {st.forwarded
                                ? `✓ With ${assigned?.short || "CCPO"}`
                                : "Forward to CCPO →"}
                            </button>
                            <button
                              type="button"
                              disabled={busy || !live || !canScan}
                              onClick={() => handleRunAiScanForReport(selectedReport.docId)}
                              title={
                                canScan
                                  ? "Compare this report against all open reports with DeepFace (80/20)"
                                  : "AI scan closes once the person is declared found / resolved"
                              }
                              className={`bg-blue-50 hover:bg-blue-100 text-[#1967D2] border border-blue-200 font-bold text-xs py-2.5 px-3 rounded-xl transition-colors cursor-pointer ${GREYED}`}
                            >
                              {canScan ? "✨ Run AI Scan" : "Case Closed"}
                            </button>
                          </div>
                          {!st.verified && !st.flagged && !st.closed && (
                            <p className="text-[11px] text-slate-400 -mt-2">
                              Workflow: approve &amp; verify → forward to the CCPO station.
                            </p>
                          )}

                          <div className="rounded-xl border border-slate-200/80 p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                AI match results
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
                            {reportMatches.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                {busy
                                  ? "Scanning…"
                                  : hasScanned
                                  ? "No likely match saved (candidates below 70% are not saved). AI Review remains active until declared found."
                                  : "Not scanned yet. Press Run AI Scan to compare this report with DeepFace (80/20)."}
                              </p>
                            ) : (
                              reportMatches.map((item) => {
                                const other =
                                  selectedReport.type === "sighting" ? item.missingReport : item.sightingReport;
                                return (
                                  <div key={item.match.id} className="space-y-2">
                                    <AiMatchBanner match={item.match} compact />
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <Avatar
                                          photoUrl={other?.photoUrl}
                                          initials={(other?.name || "??").slice(0, 2).toUpperCase()}
                                          className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-[11px] text-[#0B2240] shrink-0"
                                        />
                                        <div className="min-w-0 text-xs">
                                          <div className="font-bold text-[#0B2240] truncate">
                                            {other?.name || "Unknown"}{" "}
                                            <span className="font-medium text-slate-400">
                                              · {other?.type === "sighting" ? "Sighting" : "Missing"} report
                                            </span>
                                          </div>
                                          <div className="text-[11px] text-slate-400 truncate">
                                            {matchStatusLabel(item.match)} · {other?.location || "—"}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                                        {item.match.faceVerified !== true &&
                                          item.missingReport?.status !== "resolved" && (
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => handleRerunDeepFace(item)}
                                              title="Re-run AI (DeepFace 80/20) between this Missing and Sighting report"
                                              className="text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 disabled:opacity-50 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                            >
                                              🔄 Re-run AI (DeepFace)
                                            </button>
                                          )}
                                        {item.missingReport?.status !== "resolved" && (
                                          <button
                                            type="button"
                                            disabled={
                                              busy ||
                                              !(
                                                item.match.faceVerified === true &&
                                                Number(item.match.facialScore || 0) > 0
                                              )
                                            }
                                            title={
                                              !(
                                                item.match.faceVerified === true &&
                                                Number(item.match.facialScore || 0) > 0
                                              )
                                                ? "Cannot confirm while DeepFace facial score is 0% — run DeepFace first"
                                                : "Confirm person was found and notify web & mobile"
                                            }
                                            onClick={() => handleConfirmPersonFound(item)}
                                            className={`text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${GREYED}`}
                                          >
                                            ✓ Confirm Found
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedAlertId(item.match.id);
                                            setActiveView("alerts");
                                          }}
                                          className="text-xs font-bold text-[#1967D2] bg-blue-50 hover:bg-[#1967D2] hover:text-white border border-blue-200/80 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                        >
                                          Review in Alerts →
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeView === "cases" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all", label: `All Verified Cases (${casesList.length})` },
                { id: "verified", label: "Verified Active" },
                { id: "escalated", label: `Forwarded to CCPO (${metrics.escalated})` },
                { id: "resolved", label: "Resolved" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCaseFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    caseFilter === f.id
                      ? "bg-[#1967D2] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={caseSearch}
              onChange={(e) => setCaseSearch(e.target.value)}
              placeholder="Search case ID, person, location..."
              className="w-full sm:w-64 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:outline-none focus:border-[#1967D2]"
            />
          </div>

          {casesList.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-xs">
              <div className="text-2xl">🗂️</div>
              <div className="font-bold text-sm text-[#0B2240]">
                No active verified cases in this filter
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Once incoming reports are approved and verified in the Reports queue, they appear
                here as tracked barangay cases ready for AI matching and CCPO escalation.
              </p>
              <button
                type="button"
                onClick={() => setActiveView("reports")}
                className="mt-2 inline-flex items-center px-4 py-2 rounded-xl bg-[#1967D2] text-white text-xs font-bold cursor-pointer"
              >
                Review Incoming Reports →
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {casesList.map((c) => (
                <div
                  key={c.docId || c.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        photoUrl={c.photoUrl}
                        initials={c.initials}
                        className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-xs text-[#0B2240] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-500">
                            {c.id}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              c.type === "sighting"
                                ? "bg-teal-50 text-teal-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {c.type === "sighting" ? "Sighting" : "Missing"}
                          </span>
                        </div>
                        <div className="font-bold text-sm text-[#0B2240] truncate">{c.name}</div>
                        <div className="text-[11px] text-slate-400 truncate">{c.lastSeen}</div>
                      </div>
                    </div>
                    <StatusPill status={c.status} />
                  </div>

                  <p className="text-xs text-slate-600 line-clamp-2">{c.description}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                    <div className="text-[11px] text-slate-500">
                      AI Score: <strong className="text-[#1967D2]">{c.score}</strong> · {c.submitted}
                    </div>
                    <div className="flex items-center gap-2">
                      {c.status !== "Resolved" && (() => {
                        const st = reportActionState(c);
                        return (
                          <button
                            type="button"
                            disabled={busy || !st.canForward}
                            onClick={() => handleForwardToCCPO(c)}
                            className={`px-3 py-1.5 rounded-lg bg-[#0B2240] hover:bg-[#16355D] text-white border border-transparent text-[11px] font-bold cursor-pointer ${GREYED}`}
                          >
                            {st.forwarded
                              ? `✓ With ${c.assignedStation ? formatStation(c.assignedStation).short : "CCPO"}`
                              : "Forward to CCPO"}
                          </button>
                        );
                      })()}
                      <Link
                        href={`/case-status?id=${c.docId}`}
                        className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#1967D2] text-[11px] font-bold"
                      >
                        Case Details →
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeView === "alerts" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-extrabold text-[#0B2240]">
                80/20 AI Match Alerts ({barangayMatches.length})
              </div>
              <div className="text-[11px] text-slate-500">
                DeepFace (80%) + spaCy NLP (20%) candidate pairs linked to {brgyLabel} reports
              </div>
            </div>
            <button
              type="button"
              disabled={busy || !live || scopedReports.length === 0}
              onClick={handleRunFullBarangayScan}
              className="px-4 py-2 rounded-xl bg-[#0B2240] hover:bg-[#16355D] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {busy ? "Scanning…" : "✨ Run 80/20 AI Scan"}
            </button>
          </div>

          {barangayMatches.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-xs">
              <div className="text-2xl">🔔</div>
              <div className="font-bold text-sm text-[#0B2240]">No AI match alerts yet</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                When a sighting report matches a missing person report in {brgyLabel} (or a citizen
                flags a possible match), the side-by-side verification alert appears here.
              </p>
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
                {barangayMatches.map(({ match, missingReport, sightingReport }) => {
                  const active = selectedAlertItem?.match.id === match.id;
                  return (
                    <button
                      key={match.id}
                      type="button"
                      onClick={() => setSelectedAlertId(match.id)}
                      className={`w-full text-left bg-white rounded-2xl border p-4 shadow-xs transition-all cursor-pointer ${
                        active
                          ? "border-emerald-600 ring-2 ring-emerald-100"
                          : "border-slate-200/80 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-extrabold text-emerald-700">
                          {match.confidence}% Match
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            match.status === "confirmed"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : match.escalatedToCcpo
                              ? "bg-blue-50 text-[#1967D2] border border-blue-200"
                              : match.status === "needs_review"
                              ? "bg-slate-100 text-slate-600"
                              : "bg-amber-50 text-amber-700 border border-amber-200"
                          }`}
                        >
                          {matchStatusLabel(match)}
                        </span>
                      </div>
                      <div className="font-bold text-xs text-[#0B2240] truncate">
                        {missingReport?.name || "Missing Person"} ↔{" "}
                        {sightingReport?.name || "Sighting Report"}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {missingReport?.location || brgyLabel}
                      </div>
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
                {selectedAlertItem && (
                  <div className="space-y-4">
                    <AiMatchBanner match={selectedAlertItem.match} />
                    {selectedAlertItem.match.faceVerified !== true &&
                      selectedAlertItem.missingReport?.status !== "resolved" && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs font-semibold text-amber-900">
                            This match was evaluated without DeepFace (NLP only). Re-run AI now to score both Missing &amp; Sighting photos with DeepFace (80/20).
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRerunDeepFace(selectedAlertItem)}
                            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                          >
                            {busy ? "Running…" : "🔄 Re-run AI (DeepFace)"}
                          </button>
                        </div>
                      )}

                    <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-center">
                          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-100 text-[#1967D2] mb-3">
                            Missing Person Report
                          </span>
                          <Avatar
                            photoUrl={selectedAlertItem.missingReport?.photoUrl}
                            initials={(selectedAlertItem.missingReport?.name || "MP")
                              .slice(0, 2)
                              .toUpperCase()}
                            className="w-16 h-16 rounded-full bg-blue-100 border border-blue-200 mx-auto mb-3 flex items-center justify-center text-lg font-extrabold text-[#0B2240]"
                          />
                          <div className="font-bold text-sm text-[#0B2240]">
                            {selectedAlertItem.missingReport?.name || "Unknown"}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {selectedAlertItem.missingReport?.location || brgyLabel}
                          </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-center">
                          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 mb-3">
                            Found / Sighting Report
                          </span>
                          <Avatar
                            photoUrl={selectedAlertItem.sightingReport?.photoUrl}
                            initials={(selectedAlertItem.sightingReport?.name || "UF")
                              .slice(0, 2)
                              .toUpperCase()}
                            className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-200 mx-auto mb-3 flex items-center justify-center text-lg font-extrabold text-emerald-800"
                          />
                          <div className="font-bold text-sm text-[#0B2240]">
                            {selectedAlertItem.sightingReport?.name || "Unidentified Person"}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {selectedAlertItem.sightingReport?.location || "Cebu City"}
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const m = selectedAlertItem.match;
                        const confirmed = m.status === "confirmed";
                        const resolved = selectedAlertItem.missingReport?.status === "resolved";
                        const escalated = m.escalatedToCcpo;
                        const hasDeepFace = m.faceVerified === true && Number(m.facialScore || 0) > 0;
                        const stationShort = formatStation(m.escalatedToStation).short || "CCPO";
                        return (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              <button
                                type="button"
                                disabled={busy || resolved || !hasDeepFace}
                                onClick={() => handleConfirmPersonFound(selectedAlertItem)}
                                title={
                                  resolved
                                    ? "Person already confirmed found and case resolved"
                                    : !hasDeepFace
                                    ? "Cannot confirm while DeepFace facial score is 0% — click Re-run AI (DeepFace) first"
                                    : "Confirm person was found and notify web & mobile without escalating to CCPO"
                                }
                                className={`bg-emerald-600 hover:bg-emerald-700 text-white border border-transparent font-bold text-xs py-3 px-4 rounded-xl shadow-xs transition-colors cursor-pointer ${GREYED}`}
                              >
                                {resolved
                                  ? "✓ Person Confirmed Found"
                                  : "✓ Confirm Person Found (Notify Mobile)"}
                              </button>
                              <button
                                type="button"
                                disabled={busy || confirmed || resolved || !hasDeepFace}
                                onClick={() => handleConfirmMatch(selectedAlertItem)}
                                title={
                                  confirmed
                                    ? "Already confirmed"
                                    : !hasDeepFace
                                    ? "Cannot confirm while DeepFace facial score is 0% — click Re-run AI (DeepFace) first"
                                    : undefined
                                }
                                className={`bg-teal-600 hover:bg-teal-700 text-white border border-transparent font-bold text-xs py-3 px-4 rounded-xl shadow-xs transition-colors cursor-pointer ${GREYED}`}
                              >
                                {confirmed ? "✓ Match Confirmed" : "✓ Confirm Match Only"}
                              </button>
                              <Link
                                href={`/match-alert?id=${m.id}`}
                                className="bg-blue-50 hover:bg-blue-100 text-[#1967D2] border border-blue-200 font-bold text-xs py-3 px-4 rounded-xl text-center transition-colors"
                              >
                                🔍 Open Full Comparison
                              </Link>
                              <button
                                type="button"
                                disabled={busy || confirmed || resolved || escalated}
                                onClick={() => handleEscalateMatch(selectedAlertItem)}
                                title={
                                  resolved
                                    ? "Case already resolved at barangay level"
                                    : confirmed
                                    ? "Already confirmed"
                                    : escalated
                                    ? "Already sent to CCPO"
                                    : "Not sure? Let CCPO verify the faces feature-by-feature (FISWG)"
                                }
                                className={`bg-[#0B2240] hover:bg-[#16355D] text-white border border-transparent font-bold text-xs py-3 px-4 rounded-xl transition-colors cursor-pointer ${GREYED}`}
                              >
                                {escalated ? `✓ With ${stationShort}` : "Send to CCPO for Review →"}
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-400 -mt-2">
                              {resolved
                                ? "Person confirmed found by Barangay — both web & mobile reporters have been notified (resolved locally without CCPO escalation)."
                                : confirmed
                                ? "Match confirmed — press Confirm Person Found once the person is physically verified found to close the case and notify mobile."
                                : escalated
                                ? `Sent to ${stationShort} for FISWG side-by-side verification. CCPO will confirm or reject it.`
                                : "Use Confirm Person Found to resolve the case locally and notify web & mobile without escalating to CCPO. If unsure, send to CCPO for FISWG review."}
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeView === "announcements" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
            <h2 className="font-head font-extrabold text-base text-[#0B2240] mb-1">
              Publish {brgyLabel} Advisory
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Send a missing-person or safety advisory to the barangays you choose. Citizens whose home
              barangay is on the list see it in their Alerts.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!announcementTitle.trim() || !announcementBody.trim()) {
                  showNotification("Add a headline and details for the announcement.");
                  return;
                }
                if (!announcementTargets.length) {
                  showNotification("Choose at least one barangay to receive the announcement.");
                  return;
                }
                const targets = [...announcementTargets];
                askConfirm({
                  title: "Publish this announcement?",
                  body: (
                    <>
                      <p className="font-bold text-[#0B2240]">{announcementTitle.trim()}</p>
                      <p className="whitespace-pre-line">{announcementBody.trim()}</p>
                      <p>
                        <strong>Priority:</strong> {announcementPriority} ·{" "}
                        <strong>
                          Sent to {targets.length} barangay{targets.length === 1 ? "" : "s"}:
                        </strong>{" "}
                        {targets.join(", ")}
                      </p>
                    </>
                  ),
                  confirmLabel: "Publish announcement",
                  tone: "primary",
                  run: async () => {
                    await publishAnnouncement(
                      {
                        title: announcementTitle,
                        body: announcementBody,
                        priority: announcementPriority,
                        targetBarangays: targets,
                        sourceBarangay: assignedBarangay,
                      },
                      actor
                    );
                    setAnnouncementTitle("");
                    setAnnouncementBody("");
                  },
                  success: `Announcement published to ${targets.length} barangay${
                    targets.length === 1 ? "" : "s"
                  }.`,
                });
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label htmlFor="ann-title" className="block font-bold text-slate-700 mb-1">
                  Advisory Headline
                </label>
                <input
                  id="ann-title"
                  type="text"
                  value={announcementTitle}
                  maxLength={120}
                  onChange={(e) => setAnnouncementTitle(e.target.value)}
                  placeholder={`e.g. Urgent Sighting Request — ${brgyLabel}`}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base sm:text-xs focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <div>
                <label htmlFor="ann-body" className="block font-bold text-slate-700 mb-1">
                  Advisory Details &amp; Contact Instructions
                </label>
                <textarea
                  id="ann-body"
                  rows={4}
                  maxLength={1500}
                  value={announcementBody}
                  onChange={(e) => setAnnouncementBody(e.target.value)}
                  placeholder="Provide last seen location, clothing description, and Barangay Desk hotline..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base sm:text-xs focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <div>
                <label htmlFor="ann-priority" className="block font-bold text-slate-700 mb-1">
                  Priority
                </label>
                <select
                  id="ann-priority"
                  value={announcementPriority}
                  onChange={(e) => setAnnouncementPriority(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-base sm:text-xs"
                >
                  <option value="Normal">Normal</option>
                  <option value="High Priority">High Priority</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <span className="block font-bold text-slate-700 mb-1">
                  Send to barangays ({announcementTargets.length})
                </span>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {announcementTargets.length === 0 && (
                    <span className="text-[11px] text-rose-600">No barangay selected yet.</span>
                  )}
                  {announcementTargets.map((b) => (
                    <span
                      key={b}
                      className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 text-[#1967D2] text-[11px] font-bold pl-2.5 pr-1 py-0.5"
                    >
                      {b}
                      <button
                        type="button"
                        aria-label={`Remove ${b}`}
                        onClick={() => setAnnouncementTargets((t) => t.filter((x) => x !== b))}
                        className="w-5 h-5 rounded-full hover:bg-blue-100 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <BarangaySelect
                  value={targetQuery}
                  placeholder="Add a barangay…"
                  onChange={setTargetQuery}
                  onSelect={(b) => {
                    const match = CEBU_CITY_BARANGAYS.find(
                      (x) => x.toLowerCase() === String(b).toLowerCase()
                    );
                    if (match) {
                      setAnnouncementTargets((t) => (t.includes(match) ? t : [...t, match]));
                    }
                    setTargetQuery("");
                  }}
                />
                <div className="flex flex-wrap gap-2 mt-2">
                  {assignedBarangay && !announcementTargets.includes(assignedBarangay) && (
                    <button
                      type="button"
                      onClick={() => setAnnouncementTargets((t) => [...t, assignedBarangay])}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      + My barangay
                    </button>
                  )}
                  {stationBarangays.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAnnouncementTargets((t) => [...new Set([...t, ...stationBarangays])])
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      + All {myStation?.station.short} barangays ({stationBarangays.length})
                    </button>
                  )}
                  {announcementTargets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAnnouncementTargets([])}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <button
                type="submit"
                disabled={busy || !live}
                className={`w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs shadow-xs cursor-pointer transition-colors ${GREYED}`}
              >
                📢 Review &amp; Publish Announcement
              </button>
            </form>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Published by {brgyLabel} ({announcements.length})
            </div>
            {announcements.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-500 shadow-xs">
                No announcements published yet. Use the form to send one to your chosen barangays.
              </div>
            ) : (
              announcements.map((a) => (
                <div
                  key={a.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full ${
                        a.priority === "Urgent"
                          ? "bg-rose-50 text-rose-700"
                          : a.priority === "High Priority"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-blue-50 text-[#1967D2]"
                      }`}
                    >
                      {a.priority || "Normal"}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {a.createdAt ? a.createdAt.toLocaleString() : "Just now"}
                    </span>
                  </div>
                  <div className="font-bold text-sm text-[#0B2240] break-words">{a.title}</div>
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line break-words">
                    {a.body}
                  </p>
                  <div className="text-[11px] text-slate-500">
                    Sent to: {(a.targetBarangays || []).join(", ")}
                  </div>
                  {isAdminPortal && isBarangayAdmin && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        askConfirm({
                          title: "Delete this announcement?",
                          body: <p>Citizens will no longer see &ldquo;{a.title}&rdquo;.</p>,
                          confirmLabel: "Delete announcement",
                          tone: "danger",
                          run: () => deleteAnnouncement(a.id),
                          success: "Announcement deleted.",
                        })
                      }
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeView === "staff" && isAdminPortal && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#0B2240]">
                {editingStaff
                  ? `Edit Worker — ${composeFullName(editingStaff)}`
                  : `Create ${brgyLabel} Worker Account`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Worker accounts created here are scoped strictly to {brgyLabel} and sign in to the
                Barangay Worker Desk Portal.
              </p>
            </div>

            {staffError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                {staffError}
              </div>
            )}

            {editingStaff ? (
              <form onSubmit={handleSaveStaffEdit} className="space-y-3">
                <NameFields
                  idPrefix="staff-edit"
                  variant="portal"
                  stacked
                  value={editingStaff}
                  onChange={(parts) => setEditingStaff((prev) => ({ ...prev, ...parts }))}
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Official Email
                  </label>
                  <input
                    type="text"
                    value={editingStaff.email || ""}
                    onChange={(e) => setEditingStaff({ ...editingStaff, email: e.target.value })}
                    placeholder={`Ex. worker1@${BARANGAY_EMAIL_DOMAIN}`}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New Password (optional)
                  </label>
                  <PasswordInput
                    value={editingStaff.newPassword || ""}
                    onChange={(e) => setEditingStaff({ ...editingStaff, newPassword: e.target.value })}
                    placeholder="Leave blank to keep current password (min. 6 chars)"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Position</label>
                  <input
                    type="text"
                    value={editingStaff.position}
                    onChange={(e) => setEditingStaff({ ...editingStaff, position: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                  />
                </div>
                <ContactInput
                  id="staff-edit-contact"
                  label="Contact Number"
                  variant="portal"
                  value={editingStaff.contactNumber}
                  onChange={(v) => setEditingStaff((prev) => ({ ...prev, contactNumber: v }))}
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={editingStaff.status}
                    onChange={(e) => setEditingStaff({ ...editingStaff, status: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-2.5 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs cursor-pointer"
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingStaff(null)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCreateStaff} className="space-y-3">
                <NameFields
                  idPrefix="staff-new"
                  variant="portal"
                  stacked
                  value={staffForm}
                  onChange={(parts) => setStaffForm((prev) => ({ ...prev, ...parts }))}
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Official Email
                  </label>
                  <input
                    type="text"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                    placeholder={`Ex. worker1 (saved as worker1@${BARANGAY_EMAIL_DOMAIN})`}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Temporary Password
                  </label>
                  <PasswordInput
                    value={staffForm.password}
                    onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                    placeholder="At least 6 characters"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Position</label>
                    <input
                      type="text"
                      value={staffForm.position}
                      onChange={(e) => setStaffForm({ ...staffForm, position: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                  <ContactInput
                    id="staff-new-contact"
                    label="Contact Number"
                    variant="portal"
                    value={staffForm.contactNumber}
                    onChange={(v) => setStaffForm((prev) => ({ ...prev, contactNumber: v }))}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !live}
                  className="w-full py-2.5 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] disabled:opacity-60 text-white font-bold text-xs cursor-pointer"
                >
                  {busy ? "Creating Account..." : `+ Create ${brgyLabel} Worker`}
                </button>
              </form>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#0B2240]">
                {brgyLabel} Accounts ({staffList.length})
              </h2>
              <span className="text-[11px] font-semibold text-slate-400">
                Scoped to {assignedBarangay || "your barangay"}
              </span>
            </div>

            {staffList.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No staff accounts found for {brgyLabel} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {staffList.map((member) => {
                  const isSelf = member.uid === user?.uid;
                  const isMemberAdmin = String(member.role || "").toLowerCase().includes("admin");
                  const isSuspended =
                    String(member.status || "").toLowerCase() === "suspended";
                  return (
                    <div
                      key={member.uid}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#0B2240] truncate">
                            {member.name || member.email}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isMemberAdmin
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {isMemberAdmin ? "Barangay Admin" : "Barangay Worker"}
                          </span>
                          {isSuspended && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">
                              Suspended
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {member.email} · {member.position || "Barangay Desk Officer"}
                        </div>
                      </div>
                      {!isSelf && !isMemberAdmin && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingStaff({
                                uid: member.uid,
                                ...nameParts(member),
                                email: member.email || "",
                                originalEmail: member.email || "",
                                newPassword: "",
                                position: member.position || "Barangay Desk Officer",
                                contactNumber: member.contactNumber || "",
                                status: isSuspended ? "suspended" : "active",
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStaff(member)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </BarangayShell>
  );
}
