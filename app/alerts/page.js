"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { relativeTime } from "@/lib/reportMapper";
import { subscribeAnnouncementsFor } from "@/lib/liveData";

const ALERT_TABS = [
  { key: "all", label: "All" },
  { key: "match", label: "AI Match" },
  { key: "new", label: "New Report" },
  { key: "verified", label: "Verified" },
  { key: "forwarded", label: "Forwarded" },
  { key: "resolved", label: "Resolved" },
];

const BADGE_MAP = {
  match: { label: "AI Match", className: "bg-amber-100 text-amber-800" },
  new: { label: "New Report", className: "bg-slate-100 text-ink-700" },
  verified: { label: "Verified", className: "bg-emerald-100 text-emerald-800" },
  forwarded: { label: "Forwarded", className: "bg-blue-100 text-blue-800" },
  resolved: { label: "Resolved", className: "bg-slate-200 text-ink-600" },
};

export default function AlertsPage() {
  const { user, profile } = useAuth();
  const { allReports, matches, loading } = useLiveCases();
  const homeBarangay = profile?.barangay || "";
  const [announcements, setAnnouncements] = useState([]);

  // Announcements barangays addressed to this citizen's home barangay.
  useEffect(() => {
    if (!user || user.isAnonymous || !homeBarangay) {
      setAnnouncements([]);
      return undefined;
    }
    return subscribeAnnouncementsFor(homeBarangay, setAnnouncements, () => setAnnouncements([]));
  }, [user, homeBarangay]);
  const [filter, setFilter] = useState("all");
  const [readIds, setReadIds] = useState([]);

  const storageKey = user?.uid ? `tracenet_read_alerts_${user.uid}` : null;

  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(saved)) setReadIds(saved);
    } catch {
      setReadIds([]);
    }
  }, [storageKey]);

  function persistRead(next) {
    setReadIds(next);
    if (!storageKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
    }
  }

  const alerts = useMemo(() => {
    if (!user || user.isAnonymous) return [];
    const myReports = allReports.filter((r) => r.reportedByUid === user.uid);
    const myReportMap = new Map(myReports.map((r) => [r.id, r]));
    const items = [];

    for (const m of matches) {
      const mine = myReportMap.get(m.missingReportId) || myReportMap.get(m.sightingReportId);
      if (!mine) continue;
      const isConfirmed = m.status === "confirmed";
      const confirmer = m.confirmedByStation || m.confirmedByName || "CCPO / Barangay Authorities";
      const statusSuffix = isConfirmed
        ? `Officially confirmed by ${confirmer} — tap to view confirmed match details`
        : m.citizenFeedback === "possible_match"
        ? "Reported as possible match — awaiting official confirmation"
        : m.citizenFeedback === "not_a_match"
        ? "Marked as not a match — sent to officials"
        : "Tap to review side-by-side comparison";
      const alertTime = (isConfirmed ? m.confirmedAt || m.reviewedAt : null) || m.createdAt;
      items.push({
        id: `match-${m.id}-${m.status}-${m.citizenFeedback || "none"}`,
        category: "match",
        confirmed: isConfirmed,
        title: isConfirmed
          ? `✓ Official Match Confirmed — ${mine.name} (${Math.round(m.confidence || 0)}%)`
          : `AI match candidate (${Math.round(m.confidence || 0)}% confidence) for ${mine.name}`,
        description: statusSuffix,
        location: mine.location || `Brgy. ${mine.barangay}, Cebu City`,
        time: relativeTime(alertTime),
        timestamp: alertTime?.getTime() || 0,
        href: `/match-alert?id=${m.id}`,
      });
    }

    for (const r of myReports) {
      let category = "new";
      let title = `${r.name} report submitted`;
      let description = `Awaiting verification by Brgy. ${r.barangay}`;
      if (r.status === "verified") {
        category = "verified";
        title = `${r.name} report verified by Brgy. ${r.barangay}`;
        description = "Case is now active and eligible for AI matching";
      } else if (r.status === "forwarded") {
        category = "forwarded";
        title = `${r.name} case forwarded to CCPO`;
        description = "Escalated to Cebu City Police Office for coordination";
      } else if (r.status === "resolved") {
        category = "resolved";
        title = `${r.name} case marked resolved`;
        description = "Case has been closed by authorities";
      } else if (r.status === "dismissed") {
        category = "resolved";
        title = `${r.name} report closed / withdrawn`;
        description = r.cancelReason || "Report marked as cancelled or dismissed";
      }

      const ts = r.updatedAt || r.createdAt;
      items.push({
        id: `report-${r.id}-${r.status}`,
        category,
        title,
        description,
        location: r.location || `Brgy. ${r.barangay}, Cebu City`,
        time: relativeTime(ts),
        timestamp: ts?.getTime() || 0,
        href: `/case-status?id=${r.id}`,
      });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp);
  }, [user, allReports, matches]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadCount = alerts.filter((a) => !readSet.has(a.id)).length;

  const visibleAlerts = useMemo(() => {
    if (filter === "all") return alerts;
    return alerts.filter((a) => a.category === filter);
  }, [alerts, filter]);

  function markAllRead() {
    persistRead(Array.from(new Set([...readIds, ...alerts.map((a) => a.id)])));
  }

  function markOneRead(id) {
    if (readSet.has(id)) return;
    persistRead([...readIds, id]);
  }

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-0.5">Alerts</h1>
            <p className="text-sm text-ink-500">
              {unreadCount} unread · Real-time match alerts &amp; case updates
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="px-3.5 py-2 rounded-md border border-line bg-white hover:bg-slate-50 text-xs font-bold text-brand-600 cursor-pointer"
            >
              Mark all read
            </button>
          )}
        </div>

        {announcements.length > 0 && (
          <section className="mb-6 space-y-2.5" aria-label="Barangay announcements">
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-ink-900">
              Announcements for Brgy. {homeBarangay}
            </h2>
            {announcements.slice(0, 5).map((a) => (
              <Card key={a.id} className="p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                      a.priority === "Urgent"
                        ? "bg-rose-100 text-rose-800"
                        : a.priority === "High Priority"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-blue-100 text-blue-800"
                    }`}
                  >
                    {a.priority || "Normal"}
                  </span>
                  <span className="text-[11px] text-ink-400">
                    From Brgy. {a.sourceBarangay || "—"}
                    {a.createdAt ? ` · ${relativeTime(a.createdAt)}` : ""}
                  </span>
                </div>
                <div className="font-bold text-sm text-navy-900 break-words">{a.title}</div>
                <p className="text-xs text-ink-600 leading-relaxed whitespace-pre-line break-words">
                  {a.body}
                </p>
              </Card>
            ))}
          </section>
        )}

        <div className="flex flex-wrap gap-1.5 mb-6">
          {ALERT_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                filter === tab.key
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-ink-600 border-line hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-ink-400 leading-relaxed mb-5">
          AI matching runs across all 80 Cebu City barangays. Only alerts linked to your
          submitted missing or found person reports appear here.
        </p>

        {loading ? (
          <Card className="p-8 text-center text-xs text-ink-400">
            Loading live alerts...
          </Card>
        ) : visibleAlerts.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <div className="text-2xl">🔔</div>
            <div className="font-head font-bold text-base text-navy-900">
              {alerts.length === 0 ? "No alerts yet" : "No alerts in this category"}
            </div>
            <p className="text-xs text-ink-500 max-w-sm mx-auto">
              {alerts.length === 0
                ? "When your reports are verified, matched by AI, forwarded to CCPO, or resolved, updates will appear here automatically."
                : "Switch filter tabs above to view other notifications."}
            </p>
            {alerts.length === 0 && (
              <div className="pt-2">
                <Button href="/report-missing" variant="primary" className="!py-2 !px-4 !text-xs">
                  Submit a Report
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-3">
            {visibleAlerts.map((alert) => {
              const unread = !readSet.has(alert.id);
              const badge = BADGE_MAP[alert.category] || BADGE_MAP.new;
              return (
                <Link
                  key={alert.id}
                  href={alert.href}
                  onClick={() => markOneRead(alert.id)}
                  className="block"
                >
                  <Card
                    className={`p-4 hover:shadow-md transition-shadow ${
                      alert.category === "match" && unread
                        ? "border-[#F0DBA5] bg-amber-50/70"
                        : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-ink-400">{alert.time}</span>
                        {unread && (
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-warning shrink-0"
                            title="Unread"
                          />
                        )}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-navy-900">{alert.title}</div>
                    <div className="text-xs text-ink-600 mt-0.5">{alert.description}</div>
                    <div className="text-[11px] text-ink-400 mt-1.5">{alert.location}</div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
