"use client";

import { useMemo } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card, SectionLabel } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import {
  findBestMatchForReport,
  isReportActive,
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

export default function DashboardPage() {
  const { user } = useAuth();
  const { allReports, matches, loading } = useLiveCases();

  const myReports = useMemo(() => {
    if (!user || user.isAnonymous) return [];
    return allReports.filter((r) => r.reportedByUid === user.uid);
  }, [allReports, user]);

  const myReportIds = useMemo(
    () => new Set(myReports.map((r) => r.id)),
    [myReports]
  );

  const activeCases = useMemo(
    () => myReports.filter((r) => isReportActive(r.status)),
    [myReports]
  );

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

        <div className="flex items-center justify-between mb-3">
          <SectionLabel>My active cases</SectionLabel>
          {myReports.length > 0 && (
            <Link href="/cases" className="text-xs font-bold text-brand-600 hover:underline mb-3">
              View all ({myReports.length}) →
            </Link>
          )}
        </div>

        {loading ? (
          <Card className="p-5 mb-10 text-center text-xs text-ink-400">
            Loading your cases...
          </Card>
        ) : activeCases.length === 0 ? (
          <Card className="p-5 mb-10 text-center text-xs text-ink-400">
            No active cases filed yet. Use Quick Actions above to submit a missing or found person report.
          </Card>
        ) : (
          <div className="space-y-3 mb-10">
            {activeCases.map((c) => {
              const match = findBestMatchForReport(matches, c.id);
              const badge = match
                ? { label: `● Match ${match.confidence}%`, className: "bg-teal-100 text-[#0E8FA3]" }
                : STATUS_BADGE[c.status] || STATUS_BADGE.submitted;
              return (
                <Link key={c.id} href={`/case-status?id=${c.id}`} className="block">
                  <Card className="p-5 hover:shadow-lg transition-shadow">
                    <div className="flex justify-between items-start gap-3">
                      <div>
                        <div className="flex items-center gap-2 mb-0.5">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              c.type === "sighting"
                                ? "bg-teal-100 text-teal-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {c.type === "sighting" ? "Found / Sighting" : "Missing"}
                          </span>
                          <span className="font-bold text-sm text-navy-900">
                            {c.name}{c.age ? `, ${c.age}` : ""}
                          </span>
                        </div>
                        <div className="text-xs text-ink-400 mt-0.5">
                          {c.location || `Brgy. ${c.barangay}, Cebu City`}
                        </div>
                      </div>
                      <span className={`text-[10px] font-extrabold rounded-full px-2.5 py-1 whitespace-nowrap ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-xs text-ink-700 mt-3 pt-3 border-t border-dashed border-line">
                      Case {c.caseCode || `#${c.id.slice(0, 6)}`} · Brgy. {c.barangay || "Cebu City"}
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
