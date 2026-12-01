"use client";

import { useMemo, useRef, useState } from "react";
import { CEBU_CITY_BARANGAYS } from "@/components/ui/BarangaySelect";
import { CCPO_STATIONS } from "@/lib/ccpoStations";

const ALL_OPTIONS = [
  {
    value: "ALL",
    label: "ALL — All 80 Barangays & 13 CCPO Stations",
    kind: "all",
    search: "all barangays stations citywide everyone",
  },
  ...CCPO_STATIONS.map((s) => ({
    value: s.label,
    label: `${s.label} (${s.area})`,
    short: s.short,
    kind: "station",
    search: `${s.label} ${s.short} station ${s.number} ${s.area} ${s.street} ${(s.anchors || []).join(" ")}`.toLowerCase(),
  })),
  ...CEBU_CITY_BARANGAYS.map((b) => ({
    value: b,
    label: `Brgy. ${b}`,
    short: `Brgy. ${b}`,
    kind: "barangay",
    search: `brgy barangay ${b}`.toLowerCase(),
  })),
];

export default function RecipientSelect({
  selected = [],
  onChange,
  placeholder = "Type a barangay, CCPO station, or ALL...",
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const blurTimer = useRef(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = ALL_OPTIONS.filter((opt) => !selected.includes(opt.value));
    if (!q) return list.slice(0, 18);
    return list.filter((opt) => opt.search.includes(q)).slice(0, 18);
  }, [query, selected]);

  function addRecipient(val) {
    if (val === "ALL") {
      onChange(["ALL"]);
    } else {
      const next = selected.filter((v) => v !== "ALL");
      if (!next.includes(val)) next.push(val);
      onChange(next);
    }
    setQuery("");
    setOpen(false);
  }

  function removeRecipient(val) {
    onChange(selected.filter((v) => v !== val));
  }

  function labelFor(val) {
    if (val === "ALL") return "ALL (Citywide)";
    const found = ALL_OPTIONS.find((o) => o.value === val);
    return found ? (found.kind === "station" ? found.value : found.label) : val;
  }

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((val) => {
            const isStation = /^station\s+\d+/i.test(val);
            const isAll = val === "ALL";
            return (
              <span
                key={val}
                className={`inline-flex items-center gap-1 rounded-full border text-[11px] font-bold pl-2.5 pr-1 py-0.5 ${
                  isAll
                    ? "bg-amber-50 border-amber-300 text-amber-800"
                    : isStation
                    ? "bg-[#0B2240] border-[#0B2240] text-white"
                    : "bg-blue-50 border-blue-200 text-[#1967D2]"
                }`}
              >
                <span>{labelFor(val)}</span>
                <button
                  type="button"
                  onClick={() => removeRecipient(val)}
                  aria-label={`Remove ${val}`}
                  className="w-4 h-4 rounded-full hover:bg-black/15 flex items-center justify-center cursor-pointer"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
            setOpen(true);
          }}
          onBlur={() => {
            blurTimer.current = setTimeout(() => setOpen(false), 160);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1967D2]"
        />

        {open && (
          <div className="absolute z-40 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1">
            {matches.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-slate-400">
                No matching barangay or CCPO station.
              </div>
            ) : (
              matches.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    addRecipient(opt.value);
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-blue-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-[#0B2240] truncate">{opt.label}</span>
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                      opt.kind === "all"
                        ? "bg-amber-100 text-amber-800"
                        : opt.kind === "station"
                        ? "bg-slate-800 text-white"
                        : "bg-blue-100 text-[#1967D2]"
                    }`}
                  >
                    {opt.kind === "all" ? "Citywide" : opt.kind === "station" ? "Station" : "Barangay"}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
