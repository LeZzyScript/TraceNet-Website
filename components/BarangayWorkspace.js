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
} from "@/lib/auth";
import {
  approveReport,
  deleteBarangayStaffAccount,
  flagReport,
  forwardReport,
  reviewMatch,
  runAiScanAndPersistMatches,
  subscribeBarangayStaff,
  updateBarangayStaffAccount,
} from "@/lib/liveData";
import { barangayMetrics, toBarangayRow } from "@/lib/reportMapper";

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

  const [staffList, setStaffList] = useState([]);
  const [staffForm, setStaffForm] = useState({
    name: "",
    email: "",
    password: "",
    position: "Barangay Desk Officer",
    contactNumber: "",
  });
  const [editingStaff, setEditingStaff] = useState(null);
  const [staffError, setStaffError] = useState("");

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
    ? { uid: user.uid, name: profile?.name || user.displayName || user.email }
    : null;

  const scopedReports = useMemo(() => {
    if (!live) return [];
    const activeOnly = allReports.filter((r) => r.status !== "dismissed");
    if (!assignedBarangay) return activeOnly;
    const norm = assignedBarangay.trim().toLowerCase();
    return activeOnly.filter((r) => {
      const brgy = String(r.barangay || "").trim().toLowerCase();
      const loc = String(r.location || "").trim().toLowerCase();
      return brgy === norm || loc.includes(norm);
    });
  }, [live, allReports, assignedBarangay]);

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
          (m.status === "confirmed" || (m.confidence || 0) >= 70) &&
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
        e?.code === "permission-denied"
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

  function handleApproveReport(r) {
    runAction(
      () => approveReport(r.docId, actor),
      `Report ${r.id} approved and verified. AI matching can now run.`
    );
  }

  function handleFlagReport(r) {
    runAction(
      () => flagReport(r.docId, "Flagged as duplicate / incomplete", actor),
      `Report ${r.id} flagged as duplicate / incomplete.`
    );
  }

  function handleForwardToCCPO(r) {
    runAction(
      () => forwardReport(r.docId, actor),
      `Report ${r.id} forwarded to CCPO Command.`
    );
  }

  function handleConfirmMatch(matchId, label) {
    runAction(
      () => reviewMatch(matchId, "confirmed", actor),
      `AI match confirmed for ${label}. Reporter and CCPO can now see it.`
    );
  }

  function handleDismissMatch(matchId, label) {
    runAction(
      () => reviewMatch(matchId, "needs_review", actor),
      `Match for ${label} sent back for manual review.`
    );
  }

  async function handleRunAiScanForReport(docId) {
    const target = allReports.find((r) => r.id === docId);
    if (!target || !live) return;
    setBusy(true);
    try {
      const created = await runAiScanAndPersistMatches(target, allReports, matches, 70);
      showNotification(
        created.length
          ? `Gated AI Scan found ${created.length} verified candidate match(es) (≥70%)!`
          : "AI Scan complete — no verified matches ≥70% found."
      );
      if (created.length > 0) {
        setSelectedAlertId(created[0].id);
        setActiveView("alerts");
      }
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
      const existing = [...matches];
      for (const target of scopedReports.filter((r) => r.type === "missing")) {
        const created = await runAiScanAndPersistMatches(target, allReports, existing, 70);
        totalCreated += created.length;
        for (const c of created) {
          existing.push({
            missingReportId: c.missingReportId,
            sightingReportId: c.sightingReportId,
          });
        }
      }
      showNotification(
        totalCreated > 0
          ? `Gated AI Scan found ${totalCreated} new verified candidate match(es) (≥70%).`
          : "AI Scan complete — no new verified matches ≥70%."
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
    if (!staffForm.name.trim() || !staffForm.email.trim() || staffForm.password.length < 6) {
      setStaffError("Provide full name, username or email, and a password of at least 6 characters.");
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
        name: "",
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
    setBusy(true);
    try {
      await updateBarangayStaffAccount(
        editingStaff.uid,
        {
          name: editingStaff.name.trim(),
          position: editingStaff.position.trim(),
          contactNumber: editingStaff.contactNumber.trim(),
          status: editingStaff.status,
        },
        actor
      );
      showNotification(`Updated account for ${editingStaff.name.trim()}.`);
      setEditingStaff(null);
    } catch {
      setStaffError("Could not update staff account.");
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
        loginHref="/barangay/login"
      />

      {activeView === "dashboard" && (
        <div className="space-y-6">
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
            <div className="flex items-center gap-2">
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApproveReport(selectedReport)}
                        className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs py-2.5 px-3 rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        ✓ Approve &amp; Verify
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleFlagReport(selectedReport)}
                        className="bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-600 border border-rose-200 font-bold text-xs py-2.5 px-3 rounded-xl transition-colors cursor-pointer"
                      >
                        ✕ Flag Report
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleForwardToCCPO(selectedReport)}
                        className="bg-[#0B2240] hover:bg-[#16355D] disabled:opacity-60 text-white font-bold text-xs py-2.5 px-3 rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        Forward to CCPO →
                      </button>
                      <button
                        type="button"
                        disabled={busy || !live}
                        onClick={() => handleRunAiScanForReport(selectedReport.docId)}
                        className="bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-[#1967D2] border border-blue-200 font-bold text-xs py-2.5 px-3 rounded-xl transition-colors cursor-pointer"
                      >
                        ✨ Run AI Scan
                      </button>
                    </div>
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
                      {c.status !== "Escalated" && c.status !== "Resolved" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleForwardToCCPO(c)}
                          className="px-3 py-1.5 rounded-lg bg-[#0B2240] hover:bg-[#16355D] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Forward to CCPO
                        </button>
                      )}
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
                              : match.status === "needs_review"
                              ? "bg-slate-100 text-slate-600"
                              : "bg-amber-50 text-amber-700 border border-amber-200"
                          }`}
                        >
                          {match.status === "confirmed"
                            ? "Confirmed"
                            : match.status === "needs_review"
                            ? "Manual Review"
                            : "Pending Review"}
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
                    <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 flex items-center justify-between shadow-xs">
                      <div className="flex items-center gap-3">
                        <span className="w-3 h-3 rounded-full bg-emerald-600 animate-pulse" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-emerald-900 font-extrabold text-xs sm:text-sm">
                              Gated AI Match (65% Face / 20% Physical / 15% Context)
                            </span>
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                                selectedAlertItem.match.confidence >= 85
                                  ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                  : "bg-amber-100 text-amber-800 border-amber-300"
                              }`}
                            >
                              {selectedAlertItem.match.confidence >= 85 ? "High" : "Needs review"}
                            </span>
                            {selectedAlertItem.match.nameConflict && (
                              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300">
                                ⚠ Name conflict – check
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-emerald-700 mt-0.5">
                            {selectedAlertItem.match.formula ||
                              `0.65 × ${selectedAlertItem.match.facialScore ?? 0}% (Face) + 0.20 × ${selectedAlertItem.match.physicalScore ?? selectedAlertItem.match.textScore ?? 0}% (Physical) + 0.15 × ${selectedAlertItem.match.contextScore ?? 0}% (Context)`}
                          </div>
                        </div>
                      </div>
                      <div className="text-2xl font-head font-extrabold text-emerald-700">
                        {selectedAlertItem.match.confidence}%
                      </div>
                    </div>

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

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleConfirmMatch(
                              selectedAlertItem.match.id,
                              selectedAlertItem.missingReport?.name || selectedAlertItem.match.id
                            )
                          }
                          className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl shadow-xs transition-colors cursor-pointer"
                        >
                          ✓ Confirm Match &amp; Notify
                        </button>
                        <Link
                          href={`/match-alert?id=${selectedAlertItem.match.id}`}
                          className="bg-blue-50 hover:bg-blue-100 text-[#1967D2] border border-blue-200 font-bold text-xs py-3 rounded-xl text-center transition-colors"
                        >
                          🔍 Open Full Comparison
                        </Link>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleDismissMatch(
                              selectedAlertItem.match.id,
                              selectedAlertItem.missingReport?.name || selectedAlertItem.match.id
                            )
                          }
                          className="bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer"
                        >
                          Send for Manual Review
                        </button>
                      </div>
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
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs">
            <h2 className="font-head font-extrabold text-base text-[#0B2240] mb-1">
              Publish {brgyLabel} Advisory
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Broadcast missing-person alerts and community safety announcements to residents in{" "}
              {brgyLabel} and neighboring Cebu City barangays.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!announcementTitle.trim() || !announcementBody.trim()) return;
                setAnnouncements((prev) => [
                  {
                    id: `ann-${Date.now()}`,
                    title: announcementTitle.trim(),
                    body: announcementBody.trim(),
                    time: `Just now · Broadcast to ${brgyLabel} & 5 km radius`,
                    priority: "High Priority",
                  },
                  ...prev,
                ]);
                setAnnouncementTitle("");
                setAnnouncementBody("");
                showNotification("Community advisory published and broadcast to nearby citizens!");
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">Advisory Headline</label>
                <input
                  type="text"
                  value={announcementTitle}
                  onChange={(e) => setAnnouncementTitle(e.target.value)}
                  placeholder={`e.g. Urgent Sighting Request — ${brgyLabel}`}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Advisory Details &amp; Contact Instructions
                </label>
                <textarea
                  rows={4}
                  value={announcementBody}
                  onChange={(e) => setAnnouncementBody(e.target.value)}
                  placeholder="Provide last seen location, clothing description, and Barangay Desk hotline..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#1967D2]"
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs shadow-xs cursor-pointer transition-colors"
              >
                📢 Broadcast Community Announcement
              </button>
            </form>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Active Barangay Advisories ({announcements.length})
            </div>
            {announcements.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-500 shadow-xs">
                No advisories published in this session yet. Use the form on the left to broadcast an
                announcement for {brgyLabel}.
              </div>
            ) : (
              announcements.map((a) => (
                <div
                  key={a.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-blue-50 text-[#1967D2]">
                      {a.priority}
                    </span>
                    <span className="text-[11px] text-slate-400">{a.time}</span>
                  </div>
                  <div className="font-bold text-sm text-[#0B2240]">{a.title}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{a.body}</p>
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
                  ? `Edit Worker — ${editingStaff.name}`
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
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={editingStaff.name}
                    onChange={(e) => setEditingStaff({ ...editingStaff, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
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
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Contact Number
                  </label>
                  <input
                    type="text"
                    value={editingStaff.contactNumber}
                    onChange={(e) =>
                      setEditingStaff({ ...editingStaff, contactNumber: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                  />
                </div>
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
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={staffForm.name}
                    onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                    placeholder="Ex. Kagawad Elena Reyes"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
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
                  <input
                    type="password"
                    value={staffForm.password}
                    onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                    placeholder="At least 6 characters"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Position</label>
                    <input
                      type="text"
                      value={staffForm.position}
                      onChange={(e) => setStaffForm({ ...staffForm, position: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Contact Number
                    </label>
                    <input
                      type="text"
                      value={staffForm.contactNumber}
                      onChange={(e) =>
                        setStaffForm({ ...staffForm, contactNumber: e.target.value })
                      }
                      placeholder="Ex. 0917-123-4567"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    />
                  </div>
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
                              String(member.role || "").toLowerCase().includes("admin")
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {String(member.role || "").toLowerCase().includes("admin")
                              ? "Barangay Admin"
                              : "Barangay Worker"}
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
                      {!isSelf && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingStaff({
                                uid: member.uid,
                                name: member.name || "",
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
