"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { findBestMatchForReport } from "@/lib/reportMapper";

export default function CasesPage() {
  const { user } = useAuth();
  const { live, loading, allReports, matches } = useLiveCases();
  const [filter, setFilter] = useState("all");

  const cases = useMemo(() => {
    if (!live || !user || user.isAnonymous) return [];
    const mine = allReports.filter((r) => r.reportedByUid === user.uid);
    if (mine.length === 0) return [];

    return mine.map((r) => {
      const match = findBestMatchForReport(matches, r.id);
      const isResolved = r.status === "resolved";
      const isDismissed = r.status === "dismissed";
      let badge = { label: "Submitted", className: "bg-amber-100 text-amber-800" };
      let note = `Reported at ${r.location || `Brgy. ${r.barangay}`} · Awaiting barangay review`;

      if (isDismissed) {
        badge = { label: "Cancelled / Dismissed", className: "bg-slate-100 text-ink-500" };
        note = r.cancelReason || "Withdrawn or marked as false alarm";
      } else if (isResolved) {
        badge = { label: "Resolved", className: "bg-[#EEF0F4] text-ink-500" };
        note = "Case marked resolved by authorities";
      } else if (match) {
        badge = { label: `● Match ${match.confidence}%`, className: "bg-teal-100 text-[#0E8FA3]" };
        note = `${match.confidence}% AI confidence · Open case to review details`;
      } else if (r.status === "forwarded") {
        badge = { label: "Forwarded to CCPO", className: "bg-blue-100 text-blue-800" };
        note = `Escalated to CCPO Command · Brgy. ${r.barangay}`;
      } else if (r.status === "verified") {
        badge = { label: "Verified", className: "bg-emerald-100 text-emerald-800" };
        note = `Verified by Brgy. ${r.barangay} · Active in AI matching`;
      } else if (r.status === "pending_verification") {
        badge = { label: "Pending Verification", className: "bg-amber-100 text-amber-800" };
      }

      return {
        docId: r.id,
        name: r.age ? `${r.name}, ${r.age}` : r.name,
        id: r.caseCode,
        isSighting: r.type === "sighting",
        typeLabel: r.type === "sighting" ? "Found / Sighting" : "Missing",
        href: `/case-status?id=${r.id}`,
        resolved: isResolved || isDismissed,
        badge,
        note,
      };
    });
  }, [live, user, allReports, matches]);

  const activeCount = cases.filter((c) => !c.resolved).length;
  const resolvedCount = cases.filter((c) => c.resolved).length;

  const visibleCases = cases.filter((c) => {
    if (filter === "active") return !c.resolved;
    if (filter === "resolved") return c.resolved;
    return true;
  });

  const tabs = [
    { key: "all", label: `All (${cases.length})` },
    { key: "active", label: `Active (${activeCount})` },
    { key: "resolved", label: `Closed (${resolvedCount})` },
  ];

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">My cases</h1>
            <p className="text-sm text-ink-500">
              {cases.length} {cases.length === 1 ? "report" : "reports"} on record (missing &amp; found)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button href="/report-missing" variant="primary" className="!py-2 !px-4 !text-xs">
              + Report Missing
            </Button>
            <Button href="/report-found" variant="outline" className="!py-2 !px-4 !text-xs">
              + Report Found
            </Button>
          </div>
        </div>

        <div className="flex gap-2 mb-6">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`flex-1 text-center py-2.5 rounded-md text-xs font-extrabold border transition-colors cursor-pointer ${
                filter === t.key
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-paper text-ink-700 border-line hover:bg-slate-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <Card className="p-8 text-center text-xs text-ink-400">
            Loading your submitted reports...
          </Card>
        ) : visibleCases.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <div className="text-2xl">📋</div>
            <div className="font-head font-bold text-base text-navy-900">
              {cases.length === 0
                ? "No reports filed yet"
                : `No ${filter} cases found`}
            </div>
            <p className="text-xs text-ink-500 max-w-sm mx-auto">
              {cases.length === 0
                ? "Submit a missing person or found person report to track barangay verification, AI matching, and CCPO coordination in real time."
                : "Try switching tabs above to view your other reports."}
            </p>
            {cases.length === 0 && (
              <div className="flex justify-center gap-2 pt-2">
                <Button href="/report-missing" variant="primary" className="!py-2 !px-4 !text-xs">
                  Report Missing Person
                </Button>
                <Button href="/report-found" variant="outline" className="!py-2 !px-4 !text-xs">
                  Report Found Person
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-3">
            {visibleCases.map((c) => (
              <Link key={c.docId} href={c.href} className="block">
                <Card className="p-4 hover:shadow-lg transition-shadow">
                  <div className="flex justify-between items-start gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                            c.isSighting
                              ? "bg-teal-100 text-teal-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {c.typeLabel}
                        </span>
                        <span className="font-bold text-sm text-navy-900">{c.name}</span>
                      </div>
                      <div className="text-xs text-ink-400">Case {c.id}</div>
                    </div>
                    <span className={`text-[10px] font-extrabold rounded-full px-2.5 py-1 whitespace-nowrap ${c.badge.className}`}>
                      {c.badge.label}
                    </span>
                  </div>
                  <div className="text-xs text-ink-700 mt-3 pt-3 border-t border-dashed border-line">
                    {c.note}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
