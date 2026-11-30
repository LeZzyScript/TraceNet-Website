"use client";

import { useState, useRef, useEffect } from "react";

export const CEBU_CITY_BARANGAYS = [
  "Adlaon", "Agsungot", "Apas", "Babag", "Bacayan", "Banilad", "Basak Pardo",
  "Basak San Nicolas", "Binaliw", "Bonbon", "Budla-an", "Buhisan", "Bulacao",
  "Buot-Taup Pardo", "Busay", "Calamba", "Cambinocot", "Camputhaw",
  "Capitol Site", "Carreta", "Central", "Cogon Pardo", "Cogon Ramos",
  "Day-as", "Duljo", "Ermita", "Guadalupe", "Guba", "Hippodromo", "Inayawan",
  "Kalubihan", "Kalunasan", "Kamagayan", "Kasambagan", "Kinasang-an Pardo",
  "Labangon", "Lahug", "Lorega", "Lusaran", "Luz", "Mabini", "Mabolo",
  "Malubog", "Mambaling", "Pahina Central", "Pahina San Nicolas", "Pamutan",
  "Pardo", "Pari-an", "Paril", "Pasil", "Pit-os", "Pulangbato",
  "Pung-ol-Sibugay", "Punta Princesa", "Quiot Pardo", "Sambag I",
  "Sambag II", "San Antonio", "San Jose", "San Nicolas Central", "San Roque",
  "Santa Cruz", "Sapangdaku", "Sawang Calero", "Sinsin", "Sirao", "Suba",
  "Sudlon I", "Sudlon II", "T. Padilla", "Tabunan", "Tagbao", "Talamban",
  "Taptap", "Tejero", "Tinago", "Tisa", "To-ong Pardo", "Zapatera",
];

export default function BarangaySelect({
  value,
  defaultValue = "",
  placeholder = "Type or select a barangay...",
  onChange,
  onSelect,
  className = "",
}) {
  const isControlled = value !== undefined;
  const [internalQuery, setInternalQuery] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const wrapRef = useRef(null);

  const query = isControlled ? value : internalQuery;

  function update(nextValue, committed = false) {
    if (!isControlled) setInternalQuery(nextValue);
    if (onChange) onChange(nextValue);

    const exact = CEBU_CITY_BARANGAYS.find(
      (b) => b.toLowerCase() === String(nextValue || "").trim().toLowerCase()
    );
    if (exact && (committed || onSelect)) {
      if (onSelect) onSelect(exact);
    }
  }

  const trimmed = String(query || "").trim().toLowerCase();
  const matches =
    showAll || trimmed.length === 0
      ? CEBU_CITY_BARANGAYS
      : [
          ...CEBU_CITY_BARANGAYS.filter((b) => b.toLowerCase().startsWith(trimmed)),
          ...CEBU_CITY_BARANGAYS.filter(
            (b) => !b.toLowerCase().startsWith(trimmed) && b.toLowerCase().includes(trimmed)
          ),
        ];

  useEffect(() => {
    function onClickOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setShowAll(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function handleSelectOption(b) {
    update(b, true);
    setOpen(false);
    setShowAll(false);
  }

  return (
    <div className="relative" ref={wrapRef}>
      <div className="relative">
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          className={`w-full border-[1.6px] border-line bg-white rounded-sm pl-3.5 pr-9 py-3 text-sm text-ink-900 font-medium placeholder:text-ink-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-500 ${className}`.trim()}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setShowAll(false);
            update(e.target.value, false);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && open && matches.length > 0) {
              e.preventDefault();
              handleSelectOption(matches[0]);
            } else if (e.key === "Escape") {
              setOpen(false);
              setShowAll(false);
            }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle barangay list"
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen((prev) => {
              const next = !prev;
              setShowAll(next);
              return next;
            });
          }}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-400 hover:text-navy-900 cursor-pointer"
        >
          <svg
            className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>
      {open && (
        <div className="absolute z-30 mt-1.5 w-full bg-white border border-line rounded-md shadow-card max-h-56 overflow-y-auto">
          {matches.length > 0 ? (
            matches.map((b) => {
              const isSelected = b.toLowerCase() === trimmed;
              return (
                <button
                  type="button"
                  key={b}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(b);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 text-sm transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-brand-100 text-brand-700 font-bold"
                      : "text-ink-900 hover:bg-brand-100"
                  }`}
                >
                  {b}
                </button>
              );
            })
          ) : (
            <div className="px-3.5 py-2.5 text-xs text-ink-400">
              No matching Cebu City barangay found
            </div>
          )}
        </div>
      )}
    </div>
  );
}
