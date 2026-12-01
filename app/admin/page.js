"use client";

import { useEffect, useMemo, useState } from "react";
import AdminShell from "@/components/AdminShell";
import AdminReportsView from "@/components/AdminReportsView";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import BarangaySelect from "@/components/ui/BarangaySelect";
import PasswordInput from "@/components/ui/PasswordInput";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { changeCitizenPassword, friendlyAuthError, validateStrongPassword } from "@/lib/auth";
import {
  MAIN_ADMIN_APPROVAL_ROLES,
  ROLE_GROUPS,
  ROLE_OPTIONS,
  deleteUserAndData,
  deleteUsersByRole,
  savePlatformSetting,
  setUserStatus,
  subscribeAllUsers,
  subscribeAuditLog,
  subscribePlatformSettings,
  updateUserAccount,
} from "@/lib/adminData";
import { CCPO_STATIONS, formatStation } from "@/lib/ccpoStations";

const VIEWS = ["dashboard", "reports", "users", "approvals", "edit-account", "settings", "profile"];

const STATUS_STYLE = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  suspended: "bg-rose-50 text-rose-700 border-rose-200",
  rejected: "bg-slate-100 text-slate-600 border-slate-200",
};

const AUDIT_LABELS = {
  account_deleted: "deleted account & data for",
  account_suspended: "suspended",
  account_reactivated: "reactivated",
  account_approved: "approved",
  account_rejected: "rejected",
  account_edited: "edited",
  role_changed: "changed the role of",
  setting_changed: "changed a setting",
  bulk_users_deleted: "bulk-deleted accounts & data",
};

function StatusBadge({ status }) {
  return (
    <span
      className={`inline-block border text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize ${
        STATUS_STYLE[status] || STATUS_STYLE.active
      }`}
    >
      ● {status}
    </span>
  );
}

function fmtDate(d) {
  return d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
}

function timeAgo(d) {
  if (!d) return "";
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return fmtDate(d);
}

function StatCard({ label, value, note, tone }) {
  const tones = {
    blue: "bg-blue-50/70 border-blue-200/80 text-[#1967D2]",
    green: "bg-emerald-50/70 border-emerald-200/80 text-emerald-600",
    red: "bg-rose-50/70 border-rose-200/80 text-rose-600",
    amber: "bg-amber-50/70 border-amber-200/80 text-amber-600",
  };
  return (
    <div className={`border rounded-2xl p-5 shadow-xs ${tones[tone]}`}>
      <div className="text-xs font-bold text-slate-600">{label}</div>
      <div className="text-3xl font-head font-extrabold mt-1.5">{value}</div>
      {note && <div className="text-[11px] text-slate-500 font-medium mt-1">{note}</div>}
    </div>
  );
}

export default function AdminPage() {
  const { user, profile, role } = useAuth();
  const isAdmin = Boolean(user && role === "admin");
  const { allReports } = useLiveCases(["admin"]);

  const [activeView, setActiveView] = useState("dashboard");
  const [users, setUsers] = useState([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [auditLog, setAuditLog] = useState([]);
  const [settings, setSettings] = useState({ requireOfficialApproval: false });

  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [bulkDeleteRole, setBulkDeleteRole] = useState("citizen");

  const [editing, setEditing] = useState(null); // draft of the account being edited
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const [profileDraft, setProfileDraft] = useState(null);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });

  const actor = user ? { uid: user.uid, name: profile?.name || user.displayName || "System Admin" } : null;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const v = new URLSearchParams(window.location.search).get("view");
    if (v && VIEWS.includes(v) && v !== "edit-account") setActiveView(v);
  }, []);

  useEffect(() => {
    if (!isAdmin) return undefined;
    const onErr = (e) =>
      setLoadError(
        e?.code === "permission-denied"
          ? "Firestore denied access to the accounts list for this login."
          : "Could not load accounts."
      );
    const unsubs = [
      subscribeAllUsers((rows) => {
        setUsers(rows);
        setUsersLoaded(true);
        setLoadError("");
      }, onErr),
      subscribeAuditLog(setAuditLog, () => setAuditLog([])),
      subscribePlatformSettings(setSettings, () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [isAdmin]);

  useEffect(() => {
    if (!user) return;
    const me = users.find((u) => u.id === user.uid);
    if (me && !profileDraft) {
      setProfileDraft({
        firstName: me.firstName,
        middleName: me.middleName,
        lastName: me.lastName,
        contactNumber: me.contactNumber,
      });
    }
  }, [users, user, profileDraft]);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function run(fn, success) {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      showToast(success);
      return true;
    } catch (e) {
      showToast(
        e?.code === "tracenet/invalid-input"
          ? e.message
          : e?.code === "permission-denied"
          ? "Firestore denied this change."
          : friendlyAuthError(e)
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  // ---- derived -------------------------------------------------------------
  const pendingAccounts = useMemo(
    () =>
      users.filter(
        (u) => u.status === "pending" && MAIN_ADMIN_APPROVAL_ROLES.includes(u.role)
      ),
    [users]
  );

  const counts = useMemo(() => {
    const by = (s) => users.filter((u) => u.status === s).length;
    return {
      total: users.length,
      active: by("active"),
      pending: pendingAccounts.length,
      rejected: by("rejected"),
      reports: (allReports || []).length,
      groups: Object.fromEntries(
        ROLE_GROUPS.map((g) => [g.value, users.filter((u) => u.roleGroup === g.value).length])
      ),
    };
  }, [users, pendingAccounts.length, allReports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.roleGroup !== roleFilter) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (q && !`${u.name} ${u.email} ${u.username}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, roleFilter, statusFilter, search]);

  const analytics = useMemo(() => {
    const reports = allReports || [];
    const now = new Date();
    const thisMonth = reports.filter(
      (r) =>
        r.createdAt &&
        r.createdAt.getMonth() === now.getMonth() &&
        r.createdAt.getFullYear() === now.getFullYear()
    ).length;
    const counted = reports.filter((r) => r.status !== "dismissed");
    const resolved = counted.filter((r) => r.status === "resolved").length;
    const verifyTimes = reports
      .filter((r) => r.createdAt && r.verifiedAt)
      .map((r) => (r.verifiedAt - r.createdAt) / 60000)
      .filter((m) => m >= 0);
    const avgMins = verifyTimes.length
      ? verifyTimes.reduce((a, b) => a + b, 0) / verifyTimes.length
      : null;
    const activeMissing = reports.filter(
      (r) => r.type === "missing" && r.status !== "resolved" && r.status !== "dismissed"
    );
    return {
      thisMonth,
      resolutionRate: counted.length ? `${((100 * resolved) / counted.length).toFixed(1)}%` : "—",
      avgVerify:
        avgMins == null ? "—" : avgMins < 60 ? `${Math.round(avgMins)}m` : `${(avgMins / 60).toFixed(1)}h`,
      activeMissing: activeMissing.length,
      barangays: new Set(activeMissing.map((r) => r.barangay).filter(Boolean)).size,
    };
  }, [allReports]);

  // ---- actions -------------------------------------------------------------
  function openEdit(u) {
    setEditing({ ...u });
    setActiveView("edit-account");
  }

  function askDeleteUser(u) {
    setReason("");
    setConfirm({
      kind: "delete-user",
      user: u,
      title: `Delete ${u.name} and all their data?`,
      body: "This permanently deletes the account profile along with all of its reports, linked AI matches, notifications, and announcements from Firestore. This cannot be undone.",
      label: "Delete account & data",
      tone: "danger",
      needsReason: true,
    });
  }

  function askStatus(u, status) {
    const needsReason = status === "rejected";
    const copy = {
      rejected: {
        title: `Reject ${u.name}'s admin request?`,
        body: "The account stays blocked from signing in. You can approve or delete it later.",
        label: "Reject request",
        tone: "danger",
      },
      active:
        u.status === "pending"
          ? {
              title: `Approve ${u.name}?`,
              body: `${u.roleLabel} access is granted and they can sign in right away.`,
              label: "Approve account",
              tone: "success",
            }
          : {
              title: `Reactivate ${u.name}?`,
              body: "They can sign in again.",
              label: "Reactivate account",
              tone: "success",
            },
    }[status];
    setReason("");
    setConfirm({ ...copy, user: u, status, needsReason });
  }

  async function runConfirm() {
    if (!confirm) return;
    if (confirm.kind === "delete-user") {
      const target = confirm.user;
      const ok = await run(
        () => deleteUserAndData(target, reason, actor),
        `Deleted ${target.name} and all associated data.`
      );
      if (ok) {
        setConfirm(null);
        if (editing?.id === target.id) {
          setEditing(null);
          setActiveView("users");
        }
      }
      return;
    }
    if (confirm.kind === "bulk-delete-role") {
      const ok = await run(
        () => deleteUsersByRole(confirm.roleValue, users, reason, actor),
        `Deleted all ${confirm.count} ${confirm.roleLabel} account(s) and their data.`
      );
      if (ok) setConfirm(null);
      return;
    }
    const { user: u, status } = confirm;
    const verb = { rejected: "rejected", active: u.status === "pending" ? "approved" : "reactivated" }[status];
    const ok = await run(() => setUserStatus(u, status, reason, actor), `${u.name} ${verb}.`);
    if (ok) {
      setConfirm(null);
      if (editing?.id === u.id) setEditing((e) => ({ ...e, status }));
    }
  }

  async function saveEdit() {
    const target = users.find((u) => u.id === editing.id) || editing;
    const ok = await run(() => updateUserAccount(target, editing, actor), `Changes saved for ${editing.name}.`);
    if (ok) setActiveView("users");
  }

  // ---- render --------------------------------------------------------------
  const editingGroup = ROLE_OPTIONS.find((r) => r.value === editing?.role)?.group;
  const titles = {
    dashboard: "Admin Command Dashboard",
    reports: "All Reports & Case Workflow",
    users: "User Management",
    approvals: "Admin Account Approvals",
    "edit-account": `Manage Account — ${editing?.name || ""}`,
    settings: "Reports, Analytics & Settings",
    profile: "Admin Profile",
  };

  return (
    <AdminShell
      title={titles[activeView]}
      subtitle="Every TraceNet account & report: Barangay Admins, CCPO Admins, staff, and citizens"
      activeTab={activeView === "edit-account" ? "users" : activeView}
      onSelectTab={(id) => setActiveView(id)}
      counts={{ users: counts.total, pending: counts.pending, reports: counts.reports }}
    >
      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 right-5 z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#1967D2] max-w-[90vw]">
          {toast}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        confirmLabel={confirm?.label}
        tone={confirm?.tone}
        busy={busy}
        reasonLabel={confirm?.needsReason ? "Reason (saved in the audit log)" : ""}
        reasonRequired={confirm?.needsReason}
        reason={reason}
        onReasonChange={setReason}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      >
        <p>{confirm?.body}</p>
        {confirm?.user && (
          <p className="text-slate-400">
            {confirm.user.email} · {confirm.user.roleLabel}
          </p>
        )}
      </ConfirmDialog>

      {loadError && (
        <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          {loadError}
        </div>
      )}

      {activeView === "dashboard" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Registered Users" value={counts.total} tone="blue" note="All roles, web + mobile" />
            <StatCard label="Active Accounts" value={counts.active} tone="green" note="Can sign in" />
            <StatCard label="Total Reports" value={counts.reports} tone="red" note="Missing & found reports" />
            <StatCard label="Pending Admin Requests" value={counts.pending} tone="amber" note="Barangay & CCPO Admins only" />
          </div>

          {counts.pending > 0 && (
            <button
              type="button"
              onClick={() => setActiveView("approvals")}
              className="w-full text-left rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs font-bold text-amber-800 cursor-pointer hover:bg-amber-100"
            >
              ⏳ {counts.pending} Barangay / CCPO Admin request{counts.pending === 1 ? "" : "s"} waiting for approval → Review
            </button>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h3 className="text-sm font-extrabold text-[#0B2240] mb-3">Accounts by role</h3>
              <div className="space-y-2.5 text-xs">
                {ROLE_GROUPS.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => {
                      setRoleFilter(g.value);
                      setStatusFilter("all");
                      setActiveView("users");
                    }}
                    className="w-full flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5 hover:border-[#1967D2] cursor-pointer"
                  >
                    <span className="font-bold text-slate-700">{g.label}</span>
                    <span className="font-extrabold text-[#1967D2]">{counts.groups[g.value] || 0}</span>
                  </button>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                  <div className="text-xl font-extrabold text-rose-600">{analytics.activeMissing}</div>
                  <div className="text-[10px] font-bold text-slate-500">Active missing cases</div>
                </div>
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                  <div className="text-xl font-extrabold text-[#1967D2]">{analytics.barangays}</div>
                  <div className="text-[10px] font-bold text-slate-500">Barangays affected</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h3 className="text-sm font-extrabold text-[#0B2240] mb-3">Recent admin activity (audit log)</h3>
              {auditLog.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No admin actions yet. Approvals, suspensions, edits and setting changes are logged here.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {auditLog.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-3 rounded-xl bg-slate-50 border border-slate-200/60"
                    >
                      <span className="text-slate-800">
                        <strong>{a.actorName || "Admin"}</strong> {AUDIT_LABELS[a.action] || a.action}{" "}
                        {a.targetName && <strong>{a.targetName}</strong>}
                        {a.detail ? ` (${a.detail})` : ""}
                        {a.reason ? <span className="text-slate-500"> — {a.reason}</span> : null}
                      </span>
                      <span className="text-slate-400 font-mono shrink-0">{timeAgo(a.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeView === "reports" && (
        <AdminReportsView
          reports={allReports || []}
          actor={actor}
          onToast={showToast}
        />
      )}

      {activeView === "users" && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard label="Total Users" value={counts.total} tone="blue" />
            <StatCard label="Active" value={counts.active} tone="green" />
            <StatCard label="Total Reports" value={counts.reports} tone="red" />
            <StatCard label="Pending Admin Requests" value={counts.pending} tone="amber" />
          </div>

          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 mb-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-base sm:text-xs text-slate-700 font-bold focus:outline-none focus:border-[#1967D2]"
              >
                <option value="all">Role: All</option>
                {ROLE_GROUPS.map((g) => (
                  <option key={g.value} value={g.value}>
                    Role: {g.label}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-base sm:text-xs text-slate-700 font-bold focus:outline-none focus:border-[#1967D2]"
              >
                <option value="all">Status: All</option>
                <option value="active">Status: Active</option>
                <option value="pending">Status: Pending</option>
                <option value="suspended">Status: Suspended</option>
                <option value="rejected">Status: Rejected</option>
              </select>
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="🔍 Search name / email..."
              className="w-full sm:w-72 px-3.5 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#1967D2]"
            />
          </div>

          <div className="bg-rose-50/60 border border-rose-200/80 rounded-2xl p-3.5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-extrabold text-rose-900">Bulk Delete Users &amp; Data by Role</div>
              <div className="text-[11px] text-rose-700/80">
                Permanently remove all accounts and their associated data (reports, matches, notifications) for a selected role. Your own Admin account is always protected.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkDeleteRole}
                onChange={(e) => setBulkDeleteRole(e.target.value)}
                className="bg-white border border-rose-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:border-rose-500"
              >
                {ROLE_OPTIONS.map((r) => {
                  const n = users.filter((u) => u.role === r.value && u.id !== user?.uid).length;
                  return (
                    <option key={r.value} value={r.value}>
                      {r.label} ({n})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={
                  busy ||
                  users.filter((u) => u.role === bulkDeleteRole && u.id !== user?.uid).length === 0
                }
                onClick={() => {
                  const meta = ROLE_OPTIONS.find((r) => r.value === bulkDeleteRole);
                  const count = users.filter(
                    (u) => u.role === bulkDeleteRole && u.id !== user?.uid
                  ).length;
                  setReason("");
                  setConfirm({
                    kind: "bulk-delete-role",
                    roleValue: bulkDeleteRole,
                    roleLabel: meta?.label || bulkDeleteRole,
                    count,
                    title: `Delete all ${count} ${meta?.label || bulkDeleteRole} user(s)?`,
                    body: `This will permanently delete ${count} ${meta?.label || bulkDeleteRole} profile document(s) from Firestore. This cannot be undone.`,
                    label: `Delete ${count} Account(s)`,
                    tone: "danger",
                    needsReason: true,
                  });
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                🗑 Delete All in Role
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="bg-[#0B2240] text-white text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3.5 px-5">Name</th>
                    <th className="py-3.5 px-5">Email</th>
                    <th className="py-3.5 px-5">Role</th>
                    <th className="py-3.5 px-5">Status</th>
                    <th className="py-3.5 px-5">Joined</th>
                    <th className="py-3.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="text-xs divide-y divide-slate-100">
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        {usersLoaded ? "No accounts match these filters." : "Loading accounts…"}
                      </td>
                    </tr>
                  )}
                  {filtered.map((u, idx) => {
                    const isMe = u.id === user?.uid;
                    return (
                      <tr key={u.id} className={`${idx % 2 ? "bg-slate-50/50" : "bg-white"} hover:bg-blue-50/40`}>
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-extrabold text-[11px] text-[#0B2240] shrink-0">
                              {u.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-[#0B2240]">
                                {u.name} {isMe && <span className="text-[10px] text-slate-400">(you)</span>}
                              </div>
                              <div className="text-[10px] text-slate-400">{u.source}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-5 font-mono text-slate-500">{u.email || "—"}</td>
                        <td className="py-3 px-5">
                          <span className="inline-flex px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px]">
                            {u.roleLabel}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {u.roleGroup === "ccpo"
                              ? formatStation(u.station, "").label
                              : u.barangay
                              ? `Brgy. ${u.barangay}`
                              : ""}
                          </div>
                        </td>
                        <td className="py-3 px-5">
                          <StatusBadge status={u.status} />
                        </td>
                        <td className="py-3 px-5 text-slate-500">{fmtDate(u.createdAt)}</td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="text-xs font-bold text-[#1967D2] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          {!isMe && (
                            <>
                              {u.status === "pending" && MAIN_ADMIN_APPROVAL_ROLES.includes(u.role) && (
                                <>
                                  <span className="text-slate-300 mx-2">|</span>
                                  <button
                                    type="button"
                                    onClick={() => askStatus(u, "active")}
                                    className="text-xs font-bold text-emerald-600 hover:underline cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                </>
                              )}
                              {(u.status === "rejected" || u.status === "suspended") && (
                                <>
                                  <span className="text-slate-300 mx-2">|</span>
                                  <button
                                    type="button"
                                    onClick={() => askStatus(u, "active")}
                                    className="text-xs font-bold text-emerald-600 hover:underline cursor-pointer"
                                  >
                                    Reactivate
                                  </button>
                                </>
                              )}
                              <span className="text-slate-300 mx-2">|</span>
                              <button
                                type="button"
                                onClick={() => askDeleteUser(u)}
                                className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeView === "approvals" && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-head font-extrabold text-[#0B2240]">
                Barangay Admin &amp; CCPO Admin Requests
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                System Admin evaluates <strong>Barangay Admin</strong> and <strong>CCPO Station Admin</strong> requests only. Barangay Workers and CCPO Officers are created directly as active by their respective Barangay or CCPO Station Admins.
              </p>
            </div>
            <span className="bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold px-3.5 py-1 rounded-full w-fit">
              {pendingAccounts.length} pending
            </span>
          </div>

          {pendingAccounts.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">No accounts are waiting for approval.</p>
          ) : (
            <div className="space-y-3">
              {pendingAccounts.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200/80 bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#0B2240]">
                      {u.name} <span className="text-slate-400 font-mono text-xs font-normal">({u.email})</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {u.roleLabel}
                      {u.roleGroup === "ccpo" && u.station ? ` · ${formatStation(u.station).label}` : ""}
                      {u.barangay ? ` · Brgy. ${u.barangay}` : ""} · {u.source} · {fmtDate(u.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => askStatus(u, "active")}
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs px-4 py-2 rounded-xl cursor-pointer"
                    >
                      ✓ Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => askStatus(u, "rejected")}
                      className="bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-600 border border-rose-200 font-bold text-xs px-4 py-2 rounded-xl cursor-pointer"
                    >
                      ✕ Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeView === "edit-account" && !editing && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-500 shadow-xs">
          Pick an account in User Management and press <strong>Edit</strong>.
        </div>
      )}

      {activeView === "edit-account" && editing && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-8 max-w-2xl space-y-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="min-w-0">
              <h3 className="text-base font-head font-extrabold text-[#0B2240]">{editing.name}</h3>
              <p className="text-xs text-slate-400 font-mono mt-0.5 break-all">{editing.email}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {editing.source} · joined {fmtDate(editing.createdAt)}
              </p>
            </div>
            <StatusBadge status={users.find((u) => u.id === editing.id)?.status || editing.status} />
          </div>

          {editing.statusReason && editing.status !== "active" && (
            <p className="text-xs text-rose-600">Reason: {editing.statusReason}</p>
          )}

          <NameFields
            idPrefix="admin-edit"
            variant="portal"
            value={editing}
            onChange={(parts) => setEditing((e) => ({ ...e, ...parts }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <ContactInput
              id="admin-edit-contact"
              variant="portal"
              value={editing.contactNumber}
              onChange={(v) => setEditing((e) => ({ ...e, contactNumber: v }))}
            />
            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Assigned role</label>
              <select
                value={editing.role}
                disabled={editing.id === user?.uid}
                onChange={(e) => setEditing((d) => ({ ...d, role: e.target.value }))}
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl bg-slate-50 text-base sm:text-xs disabled:opacity-60"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            {(editingGroup === "barangay" || editingGroup === "citizen") && (
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1.5">
                  {editingGroup === "barangay" ? "Assigned barangay" : "Home barangay"}
                </label>
                <BarangaySelect
                  value={editing.barangay}
                  onChange={(v) => setEditing((d) => ({ ...d, barangay: v }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl bg-slate-50 text-base sm:text-xs"
                />
              </div>
            )}
            {editingGroup === "ccpo" && (
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1.5">Assigned station</label>
                <select
                  value={formatStation(editing.station, "").label}
                  onChange={(e) => setEditing((d) => ({ ...d, station: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl bg-slate-50 text-base sm:text-xs"
                >
                  <option value="">Choose a station…</option>
                  {CCPO_STATIONS.map((s) => (
                    <option key={s.number} value={s.label}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={busy}
              onClick={saveEdit}
              className="bg-[#1967D2] hover:bg-[#1557B0] disabled:opacity-50 text-white font-bold text-xs px-5 py-2.5 rounded-xl cursor-pointer"
            >
              Save changes
            </button>
            {editing.id !== user?.uid &&
              (() => {
                const live = users.find((u) => u.id === editing.id) || editing;
                return (
                  <>
                    {live.status !== "active" &&
                      (live.status !== "pending" || MAIN_ADMIN_APPROVAL_ROLES.includes(live.role)) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => askStatus(live, "active")}
                          className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs px-5 py-2.5 rounded-xl cursor-pointer"
                        >
                          {live.status === "pending" ? "Approve account" : "Reactivate account"}
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => askDeleteUser(live)}
                      className="bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs px-5 py-2.5 rounded-xl cursor-pointer"
                    >
                      🗑 Delete account &amp; data
                    </button>
                  </>
                );
              })()}
            <button
              type="button"
              onClick={() => setActiveView("users")}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs px-5 py-2.5 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Deleting an account permanently removes its Firestore profile along with all submitted
            reports, linked AI matches, notifications, and announcements.
          </p>
        </div>
      )}

      {activeView === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-4 shadow-xs">
            <h3 className="text-base font-head font-extrabold text-[#0B2240]">System settings</h3>
            <div className="flex items-center justify-between gap-4 py-2">
              <div>
                <div className="text-xs font-bold text-slate-800">Mandatory official account approval</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Applies to Barangay Admin &amp; CCPO Station Admin requests only. Barangay Workers
                  and CCPO Officers created by their station/barangay admins are immediately active.
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      savePlatformSetting("requireOfficialApproval", !settings.requireOfficialApproval, actor),
                    `Mandatory approval ${settings.requireOfficialApproval ? "turned off" : "turned on"}.`
                  )
                }
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer shrink-0 ${
                  settings.requireOfficialApproval ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"
                }`}
              >
                {settings.requireOfficialApproval ? "ON" : "OFF"}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-4 shadow-xs">
            <h3 className="text-base font-head font-extrabold text-[#0B2240]">Platform analytics</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
              <div className="bg-blue-50/70 border border-blue-200/70 rounded-2xl p-4">
                <div className="text-2xl font-head font-extrabold text-[#1967D2]">{analytics.thisMonth}</div>
                <div className="text-xs text-slate-500 font-medium mt-1">Reports this month</div>
              </div>
              <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-4">
                <div className="text-2xl font-head font-extrabold text-emerald-600">{analytics.resolutionRate}</div>
                <div className="text-xs text-slate-500 font-medium mt-1">Case resolution rate</div>
              </div>
              <div className="bg-amber-50/70 border border-amber-200/70 rounded-2xl p-4">
                <div className="text-2xl font-head font-extrabold text-amber-600">{analytics.avgVerify}</div>
                <div className="text-xs text-slate-500 font-medium mt-1">Avg. barangay verification</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">Computed live from all reports in Firestore.</p>
          </div>
        </div>
      )}

      {activeView === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-4 shadow-xs">
            <h3 className="text-base font-head font-extrabold text-[#0B2240]">My details</h3>
            <p className="text-xs text-slate-400 font-mono break-all">{user?.email}</p>
            {profileDraft ? (
              <>
                <NameFields
                  idPrefix="admin-profile"
                  variant="portal"
                  value={profileDraft}
                  onChange={(parts) => setProfileDraft((p) => ({ ...p, ...parts }))}
                />
                <ContactInput
                  id="admin-profile-contact"
                  variant="portal"
                  value={profileDraft.contactNumber}
                  onChange={(v) => setProfileDraft((p) => ({ ...p, contactNumber: v }))}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const me = users.find((u) => u.id === user.uid);
                    run(
                      () => updateUserAccount(me, { ...me, ...profileDraft, role: "admin" }, actor),
                      "Profile updated."
                    );
                  }}
                  className="w-full bg-[#1967D2] hover:bg-[#1557B0] disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl cursor-pointer"
                >
                  Save details
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-500">Loading…</p>
            )}
          </div>

          <form
            className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-3 shadow-xs"
            onSubmit={(e) => {
              e.preventDefault();
              if (pw.next !== pw.confirm) {
                showToast("The new passwords don't match.");
                return;
              }
              if (!validateStrongPassword(pw.next).valid) {
                showToast("Use 8+ characters with upper & lower case, a number and a symbol.");
                return;
              }
              run(() => changeCitizenPassword(pw.current, pw.next), "Password changed.").then((ok) => {
                if (ok) setPw({ current: "", next: "", confirm: "" });
              });
            }}
          >
            <h3 className="text-base font-head font-extrabold text-[#0B2240]">Change password</h3>
            {[
              ["current", "Current password", "current-password"],
              ["next", "New password", "new-password"],
              ["confirm", "Confirm new password", "new-password"],
            ].map(([key, label, ac]) => (
              <label key={key} className="block text-xs">
                <span className="block font-bold text-slate-700 mb-1.5">{label}</span>
                <PasswordInput
                  autoComplete={ac}
                  value={pw[key]}
                  onChange={(e) => setPw((p) => ({ ...p, [key]: e.target.value }))}
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl bg-slate-50 text-base sm:text-xs"
                  required
                />
              </label>
            ))}
            <p className="text-[11px] text-slate-400">
              8+ characters with upper & lower case letters, a number and a symbol.
            </p>
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#0B2240] hover:bg-[#16355D] disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl cursor-pointer"
            >
              Change password
            </button>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
