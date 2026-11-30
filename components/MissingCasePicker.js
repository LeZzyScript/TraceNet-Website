"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { ensureGuestSession, subscribeOpenMissingCases } from "@/lib/liveData";

function CasePhoto({ report, className }) {
  if (report?.photoUrl) {
    return <img src={report.photoUrl} alt="" className={`${className} object-cover`} />;
  }
  return (
    <div className={`${className} flex items-center justify-center bg-slate-100 text-xl`} aria-hidden>
      👤
    </div>
  );
}

/**
 * Step 1 of a found-person report (same as the mobile app's "Who did you see?"):
 * pick the verified / forwarded missing-person case the citizen spotted.
 */
export default function MissingCasePicker({ onSelect }) {
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [queryText, setQueryText] = useState("");

  useEffect(() => {
    let unsubscribe = () => {};
    let cancelled = false;
    (async () => {
      try {
        await ensureGuestSession();
        if (cancelled) return;
        unsubscribe = subscribeOpenMissingCases(
          (rows) => {
            setCases(rows);
            setLoading(false);
          },
          (e) => {
            setLoading(false);
            setError(
              e?.code === "permission-denied"
                ? "Couldn't load missing-person cases. Please sign in and try again."
                : "Couldn't load missing-person cases right now."
            );
          }
        );
      } catch {
        if (cancelled) return;
        setLoading(false);
        setError("Guest access is unavailable right now. Please sign in to report a sighting.");
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter((c) => `${c.name} ${c.location} ${c.barangay}`.toLowerCase().includes(q));
  }, [cases, queryText]);

  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4">
        <div className="text-[11px] font-extrabold uppercase tracking-wide text-brand-600">
          Step 1 of 2
        </div>
        <h2 className="font-head font-extrabold text-lg text-navy-900">Who did you see?</h2>
        <p className="text-sm text-ink-500">Select the verified missing person you spotted.</p>
      </div>

      <label htmlFor="case-search" className="sr-only">
        Search missing persons by name
      </label>
      <input
        id="case-search"
        type="search"
        value={queryText}
        onChange={(e) => setQueryText(e.target.value)}
        placeholder="Search by name or barangay…"
        className="w-full border-[1.6px] border-line bg-white rounded-sm px-3.5 py-3 text-base sm:text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-teal-500"
      />

      {error ? (
        <div className="rounded-md bg-red-50 border border-[#F3C6C6] px-3 py-2.5 text-xs font-semibold text-danger">
          {error}
        </div>
      ) : loading ? (
        <p className="text-sm text-ink-400 py-8 text-center">Loading missing-person cases…</p>
      ) : filtered.length === 0 ? (
        <div className="py-8 text-center text-sm text-ink-500 space-y-2">
          <p>
            {cases.length === 0
              ? "No verified missing-person cases right now."
              : "No case matches your search."}
          </p>
          <p className="text-xs text-ink-400">
            Need to file a new case instead?{" "}
            <Link href="/report-missing" className="link-inline">
              Report a missing person
            </Link>
          </p>
        </div>
      ) : (
        <ul className="space-y-2 max-h-[60vh] overflow-y-auto -mx-1 px-1">
          {filtered.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c)}
                className="w-full flex items-center gap-3 rounded-md border border-line bg-white hover:bg-slate-50 p-3 text-left cursor-pointer transition-colors"
              >
                <CasePhoto report={c} className="w-12 h-14 rounded-md shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-sm text-navy-900 truncate">
                    {c.name}
                    {c.age != null ? `, ${c.age}` : ""}
                  </span>
                  <span className="block text-xs text-ink-500 truncate">{c.location || "Cebu City"}</span>
                </span>
                <span className="text-ink-400 text-lg font-bold" aria-hidden>
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** "Reporting a sighting for …" banner shown above the sighting form (step 2). */
export function LinkedCaseBanner({ report, onChange }) {
  return (
    <div className="mb-5 flex items-center gap-3 rounded-md border border-brand-600/30 bg-brand-50/60 p-3">
      <CasePhoto report={report} className="w-12 h-14 rounded-md shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-wide text-brand-600">
          Reporting a sighting for
        </div>
        <div className="font-bold text-sm text-navy-900 truncate">
          {report.name}
          {report.age != null ? `, ${report.age}` : ""}
        </div>
        <div className="text-xs text-ink-500 truncate">{report.location || "Cebu City"}</div>
      </div>
      <button
        type="button"
        onClick={onChange}
        className="shrink-0 px-3 py-1.5 rounded-md border border-line bg-white hover:bg-slate-50 text-xs font-bold text-brand-600 cursor-pointer"
      >
        Change
      </button>
    </div>
  );
}
