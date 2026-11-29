"use client";

import { useState } from "react";
import Link from "next/link";
import { BARANGAY_CENTROIDS } from "@/lib/geo";
import { projectToCebuMap } from "@/lib/mapStyle";

const FEATURED_NAMES = [
  "Labangon",
  "Mabolo",
  "Guadalupe",
  "Pardo",
  "Talamban",
  "Lahug",
  "Capitol Site",
  "Banilad",
];

const CCPO_HQ = {
  name: "CCPO HQ",
  label: "CCPO Command Center",
  subtitle: "Camp Sotero Cabahug, Gorordo Ave.",
  latitude: 10.3183,
  longitude: 123.8975,
  isHq: true,
};

const FEATURED_PINS = FEATURED_NAMES.map((name) =>
  BARANGAY_CENTROIDS.find((b) => b.name === name)
)
  .filter(Boolean)
  .map((b) => ({
    ...b,
    label: `Brgy. ${b.name}, Cebu City`,
    subtitle: `${b.latitude.toFixed(4)}° N, ${b.longitude.toFixed(4)}° E`,
    isHq: false,
  }));

const ALL_MARKERS = [...FEATURED_PINS, CCPO_HQ];

export default function CebuMap() {
  const [selectedName, setSelectedName] = useState("Labangon");
  const selectedMarker =
    ALL_MARKERS.find((m) => m.name === selectedName) || FEATURED_PINS[0];

  return (
    <section id="coverage" className="bg-navy-900 text-white py-20 md:py-28">
      <div className="container-page grid lg:grid-cols-2 gap-14 items-center">
        <div>
          <div className="text-xs font-extrabold uppercase tracking-widest text-teal-500 mb-3">
            Coverage
          </div>
          <h2 className="font-head font-extrabold text-3xl md:text-4xl mb-5">
            Live across Cebu City&rsquo;s 80 barangays.
          </h2>
          <p className="text-white/75 leading-relaxed mb-6 max-w-lg">
            TraceNet spans barangays across Cebu City, coordinated through the
            CCPO command center. Reports aren&rsquo;t limited to a citizen&rsquo;s
            home barangay — AI matching runs citywide, so a match can surface
            from anywhere in the network.
          </p>
          <div className="flex flex-wrap gap-2 mb-6">
            {FEATURED_PINS.map((p) => {
              const active = selectedName === p.name;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setSelectedName(p.name)}
                  className={`text-xs font-semibold rounded-full px-3.5 py-1.5 border transition-colors cursor-pointer ${
                    active
                      ? "bg-teal-500 text-navy-950 border-teal-400"
                      : "bg-white/10 text-white border-white/15 hover:bg-white/20"
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedName(CCPO_HQ.name)}
              className={`text-xs font-semibold rounded-full px-3.5 py-1.5 border transition-colors cursor-pointer ${
                selectedName === CCPO_HQ.name
                  ? "bg-brand-600 text-white border-brand-500"
                  : "bg-brand-600/20 text-brand-100 border-brand-500/40 hover:bg-brand-600/35"
              }`}
            >
              CCPO HQ
            </button>
            <span className="text-xs font-semibold bg-teal-500/15 text-teal-400 border border-teal-500/30 rounded-full px-3.5 py-1.5">
              All 80 barangays active
            </span>
          </div>
          <Link
            href="/map"
            className="inline-flex items-center gap-2 text-xs font-bold text-teal-400 hover:text-teal-300 transition-colors"
          >
            <span>Open Live Sightings Map</span>
            <span>→</span>
          </Link>
        </div>

        <div className="relative bg-white/5 border border-white/10 rounded-xl p-3 shadow-2xl">
          <div className="relative aspect-square max-h-[460px] w-full rounded-lg overflow-hidden bg-navy-950">
            <img
              src="/cebu-city-map.png"
              alt="Cebu City barangay coverage map"
              className="w-full h-full object-cover select-none"
            />
            <div className="absolute inset-0 bg-navy-950/15 pointer-events-none" />

            <div className="absolute top-3 left-3 z-10 bg-navy-950/90 backdrop-blur-xs border border-white/15 rounded-lg px-3 py-2 text-[11px] pointer-events-none">
              <div className="font-bold text-white">Cebu City Coverage Network</div>
              <div className="flex items-center gap-3 mt-1 text-white/80">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0E8FA3] border border-white inline-block" />
                  Barangay Desk
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1967D2] border border-white inline-block" />
                  CCPO Command
                </span>
              </div>
            </div>

            {ALL_MARKERS.map((m) => {
              const pos = projectToCebuMap(m.latitude, m.longitude);
              const active = selectedName === m.name;
              return (
                <button
                  key={m.name}
                  type="button"
                  onClick={() => setSelectedName(m.name)}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  aria-label={m.label}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-transform ${
                    active ? "z-20 scale-125" : "z-10 hover:scale-110"
                  }`}
                >
                  <span
                    className={`block rounded-full border-2 border-white shadow-md ${
                      m.isHq
                        ? "w-4 h-4 bg-brand-600 ring-4 ring-brand-600/35"
                        : active
                        ? "w-3.5 h-3.5 bg-rose-600 ring-4 ring-rose-500/40"
                        : "w-3 h-3 bg-[#0E8FA3] ring-4 ring-teal-500/30"
                    }`}
                  />
                </button>
              );
            })}

            {selectedMarker && (
              <div className="absolute bottom-3 left-3 right-3 sm:right-auto bg-navy-950/90 backdrop-blur-md border border-white/15 rounded-lg px-3.5 py-2.5 shadow-lg z-20">
                <div className="text-xs font-extrabold text-white">
                  {selectedMarker.label}
                </div>
                <div className="text-[11px] text-white/75 mt-0.5">
                  {selectedMarker.subtitle}
                </div>
              </div>
            )}
          </div>
          <p className="text-center text-[11px] text-white/45 mt-2.5">
            Cebu City Street Map · Click any barangay pill or marker to inspect coverage
          </p>
        </div>
      </div>
    </section>
  );
}
