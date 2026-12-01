"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card, SectionLabel } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  findBestMatchForReport,
  relativeTime,
} from "@/lib/reportMapper";

const STATUS_BADGE = {
  submitted: { label: "Submitted", className: "bg-amber-100 text-amber-800" },
  pending_verification: { label: "Pending Verification", className: "bg-amber-100 text-amber-800" },
  verified: { label: "Verified", className: "bg-emerald-100 text-emerald-800" },
  forwarded: { label: "Forwarded to CCPO", className: "bg-blue-100 text-blue-800" },
  resolved: { label: "Resolved", className: "bg-slate-100 text-ink-500" },
  dismissed: { label: "Cancelled", className: "bg-slate-100 text-ink-500" },
};

function isApprovedMissing(r) {
  return (
    r?.type !== "sighting" &&
    !r?.flagged &&
    (r?.status === "verified" || r?.status === "forwarded")
  );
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

export default function DashboardPage() {
  const { user } = useAuth();
  const { allReports, matches, loading } = useLiveCases();
  const [reportScope, setReportScope] = useState("all"); // all | approved_missing | mine
  const [reportSort, setReportSort] = useState("newest"); // newest | oldest | name_asc

  const myReports = useMemo(() => {
    if (!user || user.isAnonymous) return [];
    return allReports.filter((r) => r.reportedByUid === user.uid);
  }, [allReports, user]);

  const myReportIds = useMemo(
    () => new Set(myReports.map((r) => r.id)),
    [myReports]
  );

  const overallReports = useMemo(() => {
    if (!user || user.isAnonymous) return [];
    const seen = new Set();
    const list = [];
    for (const r of allReports) {
      const mine = r.reportedByUid === user.uid;
      const approved = isApprovedMissing(r);
      if (!mine && !approved) continue;
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      list.push({ ...r, isMine: mine, isApprovedMissing: approved });
    }
    return list;
  }, [allReports, user]);

  const visibleReports = useMemo(() => {
    const filtered = overallReports.filter((r) => {
      if (reportScope === "approved_missing") return r.isApprovedMissing;
      if (reportScope === "mine") return r.isMine;
      return true;
    });
    const sorted = [...filtered];
    if (reportSort === "oldest") {
      sorted.sort((a, b) => (a.createdAt?.getTime() || 0) - (b.createdAt?.getTime() || 0));
    } else if (reportSort === "name_asc") {
      sorted.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    } else {
      sorted.sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
    }
    return sorted.slice(0, 6);
  }, [overallReports, reportScope, reportSort]);

  const pendingMatches = useMemo(
    () =>
      matches.filter(
        (m) =>
          (m.status === "pending" || m.status === "pending_verification") &&
          (myReportIds.has(m.missingReportId) || myReportIds.has(m.sightingReportId))
      ),
    [matches, myReportIds]
  );

  const notifications = useMemo(() => {
    const items = [];
    for (const m of pendingMatches) {
      items.push({
        id: `match-${m.id}`,
        href: `/match-alert?id=${m.id}`,
        icon: "✨",
        title: `Potential AI match detected (${Math.round(m.confidence || 0)}% confidence)`,
        meta: `Tap to review side-by-side comparison · ${relativeTime(m.createdAt)}`,
      });
    }
    for (const r of myReports.slice(0, 5)) {
      const statusLabel = STATUS_BADGE[r.status]?.label || r.status;
      items.push({
        id: `report-${r.id}`,
        href: `/case-status?id=${r.id}`,
        icon: r.status === "resolved" ? "✓" : r.type === "sighting" ? "🧭" : "📋",
        title: `${r.name} — ${statusLabel}`,
        meta: `${r.location || `Brgy. ${r.barangay || "Cebu City"}`} · ${relativeTime(r.updatedAt || r.createdAt)}`,
      });
    }
    return items.slice(0, 6);
  }, [pendingMatches, myReports]);

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        {pendingMatches.length > 0 && (
          <Link
            href={`/match-alert?id=${pendingMatches[0].id}`}
            className="flex items-start gap-3 bg-amber-50 border border-[#F0DBA5] rounded-md p-4 mb-8 hover:bg-[#FFF3D9] transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-warning mt-1.5 shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#7A5410]">
                {pendingMatches.length} potential match{pendingMatches.length > 1 ? "es" : ""} found for your report
              </div>
              <div className="text-xs text-[#9C7420]">
                {Math.round(pendingMatches[0].confidence || 0)}% AI confidence — Review now
              </div>
            </div>
          </Link>
        )}

        <SectionLabel>Quick actions</SectionLabel>
        <div className="grid sm:grid-cols-2 gap-4 mb-10">
          <Link href="/report-missing" className="rounded-md bg-brand-100 p-5 hover:opacity-90 transition-opacity">
            <div className="w-9 h-9 rounded-md bg-white flex items-center justify-center mb-3">📋</div>
            <div className="font-bold text-sm text-navy-900">Report missing person</div>
            <div className="text-xs text-ink-500 mt-0.5">File a missing person case for barangay verification</div>
          </Link>
          <Link href="/report-found" className="rounded-md bg-teal-100 p-5 hover:opacity-90 transition-opacity">
            <div className="w-9 h-9 rounded-md bg-white flex items-center justify-center mb-3">🧭</div>
            <div className="font-bold text-sm text-navy-900">Report found person</div>
            <div className="text-xs text-ink-500 mt-0.5">Submit a sighting or found person lead with location</div>
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <SectionLabel>Overall reports</SectionLabel>
          <Link href="/cases" className="text-xs font-bold text-brand-600 hover:underline mb-3">
            View all &amp; filter ({overallReports.length}) →
          </Link>
        </div>

        {/* Quick Filter & Sort bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "all", label: `All (${overallReports.length})` },
              {
                key: "approved_missing",
                label: `Approved Missing (${overallReports.filter((r) => r.isApprovedMissing).length})`,
              },
              { key: "mine", label: `My Reports (${myReports.length})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setReportScope(t.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-bold border transition-colors cursor-pointer ${
                  reportScope === t.key
                    ? "bg-brand-600 text-white border-brand-600"
                    : "bg-paper text-ink-700 border-line hover:bg-slate-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <select
            value={reportSort}
            onChange={(e) => setReportSort(e.target.value)}
            aria-label="Sort overall reports"
            className="px-2.5 py-1.5 text-xs font-bold text-ink-700 rounded-md border border-line bg-white focus:outline-none focus:border-brand-600"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name_asc">Name (A–Z)</option>
          </select>
        </div>

        {loading ? (
          <Card className="p-5 mb-10 text-center text-xs text-ink-400">
            Loading reports...
          </Card>
        ) : visibleReports.length === 0 ? (
          <Card className="p-5 mb-10 text-center text-xs text-ink-400">
            No reports match this filter yet. Use Quick Actions above to submit a missing or found person report.
          </Card>
        ) : (
          <div className="space-y-3 mb-10">
            {visibleReports.map((c) => {
              const match = c.isMine ? findBestMatchForReport(matches, c.id) : null;
              const badge = match
                ? { label: `● Match ${match.confidence}%`, className: "bg-teal-100 text-[#0E8FA3]" }
                : STATUS_BADGE[c.status] || STATUS_BADGE.submitted;
              const photo = c.photoUrl || (Array.isArray(c.photoUrls) ? c.photoUrls[0] : null);
              return (
                <Link key={c.id} href={`/case-status?id=${c.id}`} className="block">
                  <Card className="p-4 hover:shadow-lg transition-shadow">
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-14 rounded-lg bg-slate-100 border border-line overflow-hidden shrink-0 flex items-center justify-center">
                        {photo ? (
                          <img src={photo} alt={c.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-xs font-extrabold text-navy-900">
                            {getInitials(c.name)}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                              <span
                                className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                                  c.type === "sighting"
                                    ? "bg-teal-100 text-teal-800"
                                    : "bg-rose-100 text-rose-800"
                                }`}
                              >
                                {c.type === "sighting" ? "Found / Sighting" : "Missing"}
                              </span>
                              {c.isMine && (
                                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-brand-100 text-brand-600">
                                  My Report
                                </span>
                              )}
                              <span className="font-bold text-sm text-navy-900 truncate">
                                {c.name}{c.age ? `, ${c.age}` : ""}
                              </span>
                            </div>
                            <div className="text-xs text-ink-400 mt-0.5 truncate">
                              {c.location || `Brgy. ${c.barangay}, Cebu City`}
                            </div>
                          </div>
                          <span className={`text-[10px] font-extrabold rounded-full px-2.5 py-1 whitespace-nowrap shrink-0 ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="text-xs text-ink-700 mt-2.5 pt-2.5 border-t border-dashed border-line">
                          Case {c.caseCode || `#${c.id.slice(0, 6)}`} · Brgy. {c.barangay || "Cebu City"} · {relativeTime(c.createdAt)}
                        </div>
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between mb-3">
          <SectionLabel>Notifications</SectionLabel>
          <Link href="/alerts" className="text-xs font-bold text-brand-600 hover:underline mb-3">
            Open Alerts →
          </Link>
        </div>
        {notifications.length === 0 ? (
          <div className="text-xs text-ink-400 py-3">No notifications yet.</div>
        ) : (
          <div className="divide-y divide-line">
            {notifications.map((n) => (
              <Link key={n.id} href={n.href} className="flex gap-3 py-3 hover:bg-slate-50 px-1 rounded">
                <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-sm shrink-0">
                  {n.icon}
                </div>
                <div>
                  <div className="text-sm font-semibold text-navy-900">{n.title}</div>
                  <div className="text-xs text-ink-400">{n.meta}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
