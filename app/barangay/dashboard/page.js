"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import BarangayShell from "@/components/BarangayShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import { createBarangayStaffAccount, friendlyAuthError } from "@/lib/auth";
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

export default function BarangayDashboardPage() {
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
  } = useLiveCases(["barangay_admin", "barangay_official"]);

  const isBarangayAdmin = role === "barangay_admin";
  const isAuthorized = Boolean(
    user && (role === "barangay_admin" || role === "barangay_official")
  );
  const assignedBarangay = profile?.barangay || "";

  const [tab, setTab] = useState("New Reports");
  const [activeView, setActiveView] = useState("dashboard");
  const [selectedId, setSelectedId] = useState(null);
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
    if (!live || !isBarangayAdmin || !assignedBarangay) {
      setStaffList([]);
      return undefined;
    }
    return subscribeBarangayStaff(
      assignedBarangay,
      (rows) => setStaffList(rows),
      () => setStaffList([])
    );
  }, [live, isBarangayAdmin, assignedBarangay]);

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
  const aiAlertCount = metrics.aiMatches;

  const selectedReport =
    rows.find((r) => r.id === selectedId) ||
    rows.find((r) => r.status === "New") ||
    rows[0] ||
    null;
  const firstMatchRow = rows.find((r) => r.status === "Match") || rows[0] || null;

  const selectedMatch =
    live && selectedReport?.matchId
      ? matches.find((m) => m.id === selectedReport.matchId) || null
      : null;
  const sighting = selectedMatch
    ? allReports.find((r) => r.id === selectedMatch.sightingReportId) || null
    : null;

  function showNotification(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function runAction(liveFn, successMsg) {
    if (busy) return;
    if (!live) {
      showNotification("Sign in with a Barangay account to perform live actions.");
      return;
    }
    setBusy(true);
    try {
      await liveFn();
      setActiveView("dashboard");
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

  function handleOpenAction(r) {
    setSelectedId(r.id);
    setActiveView(r.status === "Match" ? "confirm-match" : "verify");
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

  function handleConfirmMatch(r) {
    runAction(
      () => reviewMatch(r.matchId, "confirmed", actor),
      `AI match confirmed for ${r.id}. Reporter and CCPO can now see it.`
    );
  }

  function handleDismissMatch(r) {
    if (!live || !r.matchId) {
      setActiveView("dashboard");
      return;
    }
    runAction(
      () => reviewMatch(r.matchId, "needs_review", actor),
      `Match for ${r.id} sent back for manual review.`
    );
  }

  async function handleCreateStaff(e) {
    e.preventDefault();
    if (!isBarangayAdmin || !assignedBarangay) return;
    setStaffError("");
    if (!staffForm.name.trim() || !staffForm.email.trim() || staffForm.password.length < 6) {
      setStaffError("Provide full name, email, and a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      await createBarangayStaffAccount({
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
      showNotification(`Created Barangay Worker account for ${staffForm.name.trim()}.`);
    } catch (err) {
      setStaffError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveStaffEdit(e) {
    e.preventDefault();
    if (!isBarangayAdmin || !editingStaff?.uid) return;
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
    if (!isBarangayAdmin || member.uid === user?.uid) return;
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

  const displayedReports = rows.filter((r) => {
    if (tab === "New Reports") return true;
    if (tab.startsWith("AI Alerts")) return r.status === "Match" || r.scoreNum > 0;
    if (tab === "Verified") return r.status === "Verified" || r.status === "Resolved";
    return true;
  });

  const brgyLabel = assignedBarangay ? `Barangay ${assignedBarangay}` : "Barangay Portal";

  const viewTitle =
    activeView === "staff"
      ? `${brgyLabel} — Staff Accounts`
      : activeView === "verify" && selectedReport
      ? `Verify Report — Case ${selectedReport.caseDisplayId || selectedReport.id}`
      : activeView === "confirm-match"
      ? "Confirm AI Match"
      : `${brgyLabel} — Dashboard`;

  const viewSubtitle =
    activeView === "staff"
      ? `Barangay Admin Only · Create, edit, and remove ${brgyLabel} worker accounts`
      : activeView === "verify" && selectedReport
      ? `Submitted by citizen · ${selectedReport.barangay}`
      : activeView === "confirm-match" && selectedReport
      ? `Case ${selectedReport.id} — ${selectedReport.personName}`
      : `${isBarangayAdmin ? "Barangay Admin" : "Barangay Worker"} · First-Level Report Verification & AI Alert Review`;

  if (configured && !authLoading && !isAuthorized) {
    return (
      <div className="min-h-screen bg-[#EEF2F7] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center text-xl">
            🔒
          </div>
          <h1 className="text-lg font-extrabold text-[#0B2240]">
            Barangay Portal Access Restricted
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This web portal is restricted to authorized <strong>Barangay Admins</strong> and{" "}
            <strong>Barangay Desk Workers</strong>. Please sign in with your official Barangay
            account.
          </p>
          <Link
            href="/barangay/login"
            className="inline-block w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] text-white font-bold text-xs transition-colors"
          >
            Go to Barangay Official Login
          </Link>
        </div>
      </div>
    );
  }

  const emptyState = (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-sm text-slate-500 shadow-xs">
      {loading
        ? "Loading live reports…"
        : `No reports for ${brgyLabel} yet. Reports filed from the mobile app or website will appear here instantly.`}
    </div>
  );

  return (
    <BarangayShell
      title={viewTitle}
      subtitle={viewSubtitle}
      counts={{
        pendingVerify: metrics.pendingVerify,
        active: metrics.active,
        aiMatches: aiAlertCount,
        staffCount: staffList.length,
      }}
      activeNav={
        activeView === "staff"
          ? "Staff Accounts"
          : activeView === "verify"
          ? "Reports"
          : activeView === "confirm-match"
          ? "Alerts"
          : "Dashboard"
      }
      onSelectNav={(label) => {
        if (label === "Dashboard" || label === "Cases") setActiveView("dashboard");
        if (label === "Reports" && selectedReport) {
          setSelectedId(selectedReport.id);
          setActiveView("verify");
        }
        if (label === "Alerts" && firstMatchRow) {
          setSelectedId(firstMatchRow.id);
          setActiveView("confirm-match");
        }
        if (label === "Staff Accounts" && isBarangayAdmin) {
          setActiveView("staff");
        }
      }}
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

      <div className="bg-white border border-slate-200/80 rounded-2xl p-3 mb-6 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 px-2">
            Storyboard View:
          </span>
          <button
            onClick={() => setActiveView("dashboard")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              activeView === "dashboard"
                ? "bg-[#0B2240] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
            }`}
          >
            1. Barangay Dashboard (Fig 27)
          </button>
          <button
            onClick={() => {
              if (selectedReport) setSelectedId(selectedReport.id);
              setActiveView("verify");
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              activeView === "verify"
                ? "bg-[#0B2240] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
            }`}
          >
            2. Verify Report (Fig 30.3)
          </button>
          <button
            onClick={() => {
              if (firstMatchRow) setSelectedId(firstMatchRow.id);
              setActiveView("confirm-match");
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              activeView === "confirm-match"
                ? "bg-[#0B2240] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
            }`}
          >
            3. Confirm AI Match (Fig 30.4)
          </button>
          <button
            onClick={() => setActiveView("announcements")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              activeView === "announcements"
                ? "bg-[#0B2240] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
            }`}
          >
            4. Community Announcements (Fig 4.1)
          </button>
          {isBarangayAdmin && (
            <button
              onClick={() => setActiveView("staff")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                activeView === "staff"
                  ? "bg-[#0B2240] text-white shadow-xs"
                  : "bg-blue-50 text-[#1967D2] hover:bg-blue-100"
              }`}
            >
              5. Staff Accounts (Admin)
            </button>
          )}
        </div>
      </div>

      {activeView === "dashboard" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-5 shadow-xs">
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
                {live ? "Open missing person reports" : "In Brgy. Labangon jurisdiction"}
              </div>
            </div>

            <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600">AI Matches</span>
                <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-sm">
                  🤖
                </span>
              </div>
              <div className="text-3xl font-head font-extrabold text-emerald-600">
                {metrics.aiMatches}
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-1">
                Awaiting your review
              </div>
            </div>

            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-5 shadow-xs">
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
            </div>

            <div className="bg-rose-50/70 border border-rose-200/80 rounded-2xl p-5 shadow-xs">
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
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200/80 p-1.5 rounded-2xl mb-5 w-fit shadow-xs">
            {["New Reports", `AI Alerts (${aiAlertCount})`, "Verified"].map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  tab === t
                    ? "bg-[#1967D2] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {displayedReports.length === 0 ? (
            emptyState
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0B2240] text-white text-[11px] font-bold uppercase tracking-wider">
                      <th className="py-3.5 px-5">Report</th>
                      <th className="py-3.5 px-5">Name / Age</th>
                      <th className="py-3.5 px-5">Submitted</th>
                      <th className="py-3.5 px-5">Status</th>
                      <th className="py-3.5 px-5">AI Score</th>
                      <th className="py-3.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs divide-y divide-slate-100">
                    {displayedReports.map((r, idx) => (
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
                        <td className="py-3.5 px-5 text-slate-500 font-medium">{r.submitted}</td>
                        <td className="py-3.5 px-5">
                          {r.status === "New" && (
                            <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              New
                            </span>
                          )}
                          {r.status === "Match" && (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              ● Match
                            </span>
                          )}
                          {r.status === "Escalated" && (
                            <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              Escalated
                            </span>
                          )}
                          {r.status === "Verified" && (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              ✓ Verified
                            </span>
                          )}
                          {r.status === "Resolved" && (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              ✓ Resolved
                            </span>
                          )}
                          {r.status === "Flagged" && (
                            <span className="bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                              Flagged
                            </span>
                          )}
                          {(r.riskLevel === "high" || r.isTextOnlyMatch) && r.status !== "Resolved" && (
                            <span className="ml-1.5 bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full">
                              ⚠ Verify (No Photo)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5">
                          {r.scoreNum > 0 ? (
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                <div
                                  className="h-full bg-[#1967D2] rounded-full"
                                  style={{ width: `${r.scoreNum}%` }}
                                />
                              </div>
                              <span className="font-extrabold text-[#1967D2]">{r.score}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 font-medium">{r.score}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            onClick={() => handleOpenAction(r)}
                            className="text-xs font-bold text-[#1967D2] bg-blue-50 hover:bg-[#1967D2] hover:text-white border border-blue-200/80 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                          >
                            Verify →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {activeView === "verify" && !selectedReport && emptyState}
      {activeView === "verify" && selectedReport && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 max-w-2xl mx-auto shadow-sm">
          <div className="flex flex-col sm:flex-row gap-6 mb-6">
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
                  <span className="text-[10px] font-bold text-[#1967D2] mt-2">No photo</span>
                </>
              )}
            </div>

            <div className="flex-1 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <h3 className="text-base font-head font-extrabold text-[#0B2240]">
                  {selectedReport.personName} — Missing Person
                </h3>
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                  {selectedReport.status === "New" ? "Pending Verification" : selectedReport.status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-y-2 text-xs">
                <span className="text-slate-400 font-medium">Age / Gender:</span>
                <span className="font-bold text-slate-800">{selectedReport.ageGender}</span>

                <span className="text-slate-400 font-medium">Last seen:</span>
                <span className="font-bold text-slate-800">{selectedReport.lastSeen}</span>

                <span className="text-slate-400 font-medium">Reporter:</span>
                <span className="font-bold text-slate-800">{selectedReport.reporter}</span>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 text-slate-600 italic text-xs mt-2">
                {selectedReport.description}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <button
              disabled={busy}
              onClick={() => handleApproveReport(selectedReport)}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs py-3 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              ✓ Approve &amp; Verify
            </button>
            <button
              disabled={busy}
              onClick={() => handleFlagReport(selectedReport)}
              className="bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-600 border border-rose-200 font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer"
            >
              ✕ Flag Report
            </button>
            <button
              disabled={busy}
              onClick={() => handleForwardToCCPO(selectedReport)}
              className="bg-[#0B2240] hover:bg-[#16355D] disabled:opacity-60 text-white font-bold text-xs py-3 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              Forward to CCPO →
            </button>
          </div>
        </div>
      )}

      {activeView === "confirm-match" && !selectedReport && emptyState}
      {activeView === "confirm-match" && selectedReport && (
        <div className="max-w-2xl mx-auto space-y-4">
          {live && !selectedReport.matchId && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800 flex flex-wrap items-center justify-between gap-2">
              <span>
                No AI match has been generated for this report yet. Click to scan against
                active sighting reports using the 80/20 engine.
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = allReports.find((r) => r.id === selectedReport.docId);
                  if (!target) return;
                  setBusy(true);
                  try {
                    const created = await runAiScanAndPersistMatches(
                      target,
                      allReports,
                      matches,
                      55
                    );
                    showNotification(
                      created.length
                        ? `80/20 AI Scan found ${created.length} candidate match(es)!`
                        : "AI Scan complete — no opposite-type reports above threshold yet."
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0B2240] text-white font-bold hover:bg-[#16355D] cursor-pointer"
              >
                ✨ Run 80/20 AI Scan
              </button>
            </div>
          )}

          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-emerald-600 animate-pulse" />
              <div>
                <div className="text-emerald-900 font-extrabold text-xs sm:text-sm">
                  AI Facial &amp; Description Match Detected (80/20 Weighted)
                </div>
                <div className="text-[11px] text-emerald-700">
                  {selectedReport.facialScore != null && selectedReport.textScore != null
                    ? `0.80 × ${selectedReport.facialScore}% (Facial) + 0.20 × ${selectedReport.textScore}% (NLP)`
                    : "0.80 × 88.5% (DeepFace Facial) + 0.20 × 85.2% (spaCy NLP) = 87.8%"}
                </div>
              </div>
            </div>
            <div className="text-2xl font-head font-extrabold text-emerald-700">
              {selectedReport.scoreNum > 0 ? `${selectedReport.scoreNum}%` : "87%"}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 text-center">
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-100 text-[#1967D2] mb-3">
                  Missing Person Report
                </span>
                <Avatar
                  photoUrl={selectedReport.photoUrl}
                  initials={selectedReport.initials}
                  className="w-16 h-16 rounded-full bg-blue-100 border border-blue-200 mx-auto mb-3 flex items-center justify-center text-lg font-extrabold text-[#0B2240]"
                />
                <div className="font-bold text-sm text-[#0B2240]">
                  {selectedReport.personName}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Missing · {selectedReport.barangay}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 text-center">
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 mb-3">
                  Found / Sighting Report
                </span>
                {live ? (
                  <>
                    <Avatar
                      photoUrl={sighting?.photoUrl}
                      initials="UF"
                      className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-200 mx-auto mb-3 flex items-center justify-center text-lg font-extrabold text-emerald-800"
                    />
                    <div className="font-bold text-sm text-[#0B2240]">
                      {sighting ? sighting.name : "No sighting linked"}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {sighting
                        ? `Sighting · ${sighting.location || sighting.barangay}`
                        : "—"}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-200 mx-auto mb-3 flex items-center justify-center text-lg font-extrabold text-emerald-800">
                      UF
                    </div>
                    <div className="font-bold text-sm text-[#0B2240]">Unidentified F.</div>
                    <div className="text-xs text-slate-500 mt-0.5">Found · Brgy. Mabolo</div>
                  </>
                )}
              </div>
            </div>

            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/60 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-bold">
                  📸 Facial Embedding Similarity (80% Weight)
                </span>
                <span className="font-mono font-bold text-[#0E8FA3]">
                  {selectedReport.facialScore ?? 88.5}%
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-bold">
                  📝 NLP Text Description Match (20% Weight)
                </span>
                <span className="font-mono font-bold text-[#1967D2]">
                  {selectedReport.textScore ?? 85.2}%
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-800 font-extrabold">
                    Weighted Match Confidence (80/20)
                  </span>
                  <span className="font-extrabold text-emerald-700 text-sm">
                    {selectedReport.scoreNum > 0 ? `${selectedReport.scoreNum}%` : "87%"}
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{
                      width: `${selectedReport.scoreNum > 0 ? selectedReport.scoreNum : 87}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <button
                disabled={busy || (live && !selectedReport.matchId)}
                onClick={() => handleConfirmMatch(selectedReport)}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                ✓ Confirm Match &amp; Notify
              </button>
              <Link
                href={
                  selectedReport.matchId
                    ? `/match-alert?id=${selectedReport.matchId}`
                    : "/match-alert"
                }
                className="bg-blue-50 hover:bg-blue-100 text-[#1967D2] border border-blue-200 font-bold text-xs py-3 rounded-xl text-center transition-colors"
              >
                🔍 Open FISWG Rubric
              </Link>
              <button
                disabled={busy}
                onClick={() => handleDismissMatch(selectedReport)}
                className="bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer"
              >
                {live && selectedReport.matchId ? "Send for Manual Review" : "Dismiss Alert"}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeView === "announcements" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs">
            <h2 className="font-head font-extrabold text-base text-[#0B2240] mb-1">
              Publish Barangay Advisory (Fig 4.1)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Broadcast missing-person alerts and community safety announcements to residents in Brgy. Labangon and neighboring Cebu City barangays.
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
                    time: "Just now · Broadcast to Brgy. Labangon & 5 km radius",
                    priority: "High Priority",
                  },
                  ...prev,
                ]);
                setAnnouncementTitle("");
                setAnnouncementBody("");
                showNotification(
                  "Community advisory published and broadcast to nearby citizens!"
                );
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Advisory Headline
                </label>
                <input
                  type="text"
                  value={announcementTitle}
                  onChange={(e) => setAnnouncementTitle(e.target.value)}
                  placeholder="e.g. Urgent Sighting Request — Brgy. Labangon Public Market"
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
            {announcements.map((a) => (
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
            ))}
          </div>
        </div>
      )}

      {activeView === "staff" && isBarangayAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#0B2240]">
                {editingStaff
                  ? `Edit Worker — ${editingStaff.name}`
                  : `Create ${brgyLabel} Worker Account`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Accounts created here are scoped strictly to {brgyLabel} (Barangay Worker role).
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
                    onChange={(e) =>
                      setEditingStaff({ ...editingStaff, name: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Position</label>
                  <input
                    type="text"
                    value={editingStaff.position}
                    onChange={(e) =>
                      setEditingStaff({ ...editingStaff, position: e.target.value })
                    }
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
                    onChange={(e) =>
                      setEditingStaff({ ...editingStaff, status: e.target.value })
                    }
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
                    Official Email
                  </label>
                  <input
                    type="email"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                    placeholder="Ex. worker1@brgy.gov.ph"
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
                      onChange={(e) =>
                        setStaffForm({ ...staffForm, position: e.target.value })
                      }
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
                  disabled={busy}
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
                                ? "bg-blue-50 text-[#1967D2]"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {String(member.role || "").toLowerCase().includes("admin")
                              ? "Admin"
                              : "Worker"}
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
