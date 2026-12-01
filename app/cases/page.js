"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { findBestMatchForReport, relativeTime } from "@/lib/reportMapper";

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

export default function CasesPage() {
  const { user } = useAuth();
  const { live, loading, allReports, matches } = useLiveCases();
  const [scope, setScope] = useState("all"); // all | approved_missing | mine
  const [typeFilter, setTypeFilter] = useState("all"); // all | missing | sighting
  const [statusFilter, setStatusFilter] = useState("all"); // all | active | verified | forwarded | pending | closed
  const [sortBy, setSortBy] = useState("newest"); // newest | oldest | name_asc | barangay_asc
  const [search, setSearch] = useState("");

  const overallCases = useMemo(() => {
    if (!live || !user || user.isAnonymous) return [];
    const seen = new Set();
    const combined = [];

    for (const r of allReports) {
      const mine = r.reportedByUid === user.uid;
      const approved = isApprovedMissing(r);
      if (!mine && !approved) continue;
      if (seen.has(r.id)) continue;
      seen.add(r.id);

      const match = mine ? findBestMatchForReport(matches, r.id) : null;
      const isResolved = r.status === "resolved";
      const isDismissed = r.status === "dismissed";
      let badge = { label: "Submitted", className: "bg-amber-100 text-amber-800" };
      let note = `Reported at ${r.location || `Brgy. ${r.barangay || "Cebu City"}`} · Awaiting barangay review`;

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
        note = `Escalated to CCPO Command · Brgy. ${r.barangay || "Cebu City"}`;
      } else if (r.status === "verified") {
        badge = { label: "Verified", className: "bg-emerald-100 text-emerald-800" };
        note = `Verified by Brgy. ${r.barangay || "Cebu City"} · Active in AI matching`;
      } else if (r.status === "pending_verification") {
        badge = { label: "Pending Verification", className: "bg-amber-100 text-amber-800" };
      }

      combined.push({
        docId: r.id,
        rawName: r.name || "Unnamed",
        name: r.age ? `${r.name}, ${r.age}` : r.name,
        id: r.caseCode,
        barangay: r.barangay || "Cebu City",
        location: r.location || "",
        photoUrl: r.photoUrl || (Array.isArray(r.photoUrls) ? r.photoUrls[0] : null) || null,
        isSighting: r.type === "sighting",
        typeLabel: r.type === "sighting" ? "Found / Sighting" : "Missing",
        href: `/case-status?id=${r.id}`,
        status: r.status || "submitted",
        resolved: isResolved || isDismissed,
        isMine: mine,
        isApprovedMissing: approved,
        createdAtMs: r.createdAt ? r.createdAt.getTime() : 0,
        submittedAgo: relativeTime(r.createdAt),
        badge,
        note,
      });
    }

    return combined;
  }, [live, user, allReports, matches]);

  const approvedMissingCount = overallCases.filter((c) => c.isApprovedMissing).length;
  const myCount = overallCases.filter((c) => c.isMine).length;

  const visibleCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = overallCases.filter((c) => {
      if (scope === "approved_missing" && !c.isApprovedMissing) return false;
      if (scope === "mine" && !c.isMine) return false;
      if (typeFilter === "missing" && c.isSighting) return false;
      if (typeFilter === "sighting" && !c.isSighting) return false;
      if (statusFilter === "active" && c.resolved) return false;
      if (statusFilter === "closed" && !c.resolved) return false;
      if (statusFilter === "verified" && c.status !== "verified") return false;
      if (statusFilter === "forwarded" && c.status !== "forwarded") return false;
      if (
        statusFilter === "pending" &&
        c.status !== "submitted" &&
        c.status !== "pending_verification"
      ) {
        return false;
      }
      if (q) {
        const hay = `${c.rawName} ${c.id} ${c.barangay} ${c.location} ${c.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === "oldest") {
      sorted.sort((a, b) => a.createdAtMs - b.createdAtMs);
    } else if (sortBy === "name_asc") {
      sorted.sort((a, b) => a.rawName.localeCompare(b.rawName));
    } else if (sortBy === "barangay_asc") {
      sorted.sort((a, b) => a.barangay.localeCompare(b.barangay));
    } else {
      sorted.sort((a, b) => b.createdAtMs - a.createdAtMs);
    }
    return sorted;
  }, [overallCases, scope, typeFilter, statusFilter, sortBy, search]);

  const scopeTabs = [
    { key: "all", label: `All Reports (${overallCases.length})` },
    { key: "approved_missing", label: `Approved Missing (${approvedMissingCount})` },
    { key: "mine", label: `My Reports (${myCount})` },
  ];

  return (
    <DashboardShell>
      <div className="max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">
              Overall Reports
            </h1>
            <p className="text-sm text-ink-500">
              All approved missing person reports across Cebu City and your own submitted reports
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button href="/report-missing" variant="primary" className="!py-2 !px-4 !text-xs">
              + Report Missing
            </Button>
            <Button href="/report-found" variant="outline" className="!py-2 !px-4 !text-xs">
              + Report Sighting
            </Button>
          </div>
        </div>

        {/* Scope tabs */}
        <div className="flex flex-wrap gap-2 mb-4">
          {scopeTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setScope(t.key)}
              className={`flex-1 min-w-[130px] text-center py-2.5 px-3 rounded-md text-xs font-extrabold border transition-colors cursor-pointer ${
                scope === t.key
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-paper text-ink-700 border-line hover:bg-slate-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Search, Filter & Sort Controls */}
        <Card className="p-3.5 mb-6 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="🔍 Search by name, case ID, barangay, or location..."
              className="flex-1 px-3 py-2 text-xs rounded-md border border-line bg-slate-50 focus:bg-white focus:outline-none focus:border-brand-600"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort reports"
              className="px-3 py-2 text-xs font-bold text-ink-700 rounded-md border border-line bg-white focus:outline-none focus:border-brand-600"
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
              <option value="barangay_asc">Sort: Barangay (A–Z)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by report type"
              className="px-3 py-1.5 text-xs font-bold text-ink-700 rounded-md border border-line bg-slate-50 focus:outline-none focus:border-brand-600"
            >
              <option value="all">Type: All</option>
              <option value="missing">Type: Missing</option>
              <option value="sighting">Type: Found / Sighting</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="px-3 py-1.5 text-xs font-bold text-ink-700 rounded-md border border-line bg-slate-50 focus:outline-none focus:border-brand-600"
            >
              <option value="all">Status: All</option>
              <option value="active">Status: Active</option>
              <option value="verified">Status: Verified</option>
              <option value="forwarded">Status: Forwarded to CCPO</option>
              <option value="pending">Status: Pending Review</option>
              <option value="closed">Status: Closed / Resolved</option>
            </select>

            {(search || typeFilter !== "all" || statusFilter !== "all" || scope !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setScope("all");
                  setTypeFilter("all");
                  setStatusFilter("all");
                  setSearch("");
                }}
                className="ml-auto text-xs font-bold text-brand-600 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </Card>

        {loading ? (
          <Card className="p-8 text-center text-xs text-ink-400">
            Loading reports...
          </Card>
        ) : visibleCases.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <div className="text-2xl">📋</div>
            <div className="font-head font-bold text-base text-navy-900">
              {overallCases.length === 0
                ? "No reports available yet"
                : "No reports match your current filters"}
            </div>
            <p className="text-xs text-ink-500 max-w-sm mx-auto">
              {overallCases.length === 0
                ? "Approved missing person reports and your own submitted reports will appear here in real time."
                : "Try adjusting the scope tabs, status filter, or search query."}
            </p>
            {overallCases.length === 0 && (
              <div className="flex justify-center gap-2 pt-2">
                <Button href="/report-missing" variant="primary" className="!py-2 !px-4 !text-xs">
                  Report Missing Person
                </Button>
                <Button href="/report-found" variant="outline" className="!py-2 !px-4 !text-xs">
                  Report Sighting
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-3">
            {visibleCases.map((c) => (
              <Link key={c.docId} href={c.href} className="block">
                <Card className="p-4 hover:shadow-lg transition-shadow">
                  <div className="flex items-start gap-3.5">
                    <div className="w-14 h-16 rounded-lg bg-slate-100 border border-line overflow-hidden shrink-0 flex items-center justify-center">
                      {c.photoUrl ? (
                        <img
                          src={c.photoUrl}
                          alt={c.rawName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-navy-900">
                          {getInitials(c.rawName)}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                                c.isSighting
                                  ? "bg-teal-100 text-teal-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {c.typeLabel}
                            </span>
                            {c.isMine && (
                              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-brand-100 text-brand-600">
                                My Report
                              </span>
                            )}
                            <span className="font-bold text-sm text-navy-900 truncate">
                              {c.name}
                            </span>
                          </div>
                          <div className="text-xs text-ink-400">
                            Case {c.id} · Brgy. {c.barangay} · {c.submittedAgo}
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-extrabold rounded-full px-2.5 py-1 whitespace-nowrap shrink-0 ${c.badge.className}`}
                        >
                          {c.badge.label}
                        </span>
                      </div>
                      <div className="text-xs text-ink-700 mt-2.5 pt-2.5 border-t border-dashed border-line">
                        {c.note}
                      </div>
                    </div>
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
