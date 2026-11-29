"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import { BARANGAY_CENTROIDS, CEBU_CITY_CENTER } from "@/lib/geo";
import { loadMapLibre, OPENFREEMAP_FIORD_STYLE } from "@/lib/mapStyle";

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
  label: "CCPO Command Center · Gorordo Ave.",
  latitude: 10.3183,
  longitude: 123.8975,
};

const FEATURED_AREAS = FEATURED_NAMES.map((name) =>
  BARANGAY_CENTROIDS.find((b) => b.name === name)
)
  .filter(Boolean)
  .map((b) => ({
    ...b,
    label: `Brgy. ${b.name}, Cebu City`,
  }));

export default function CebuMap() {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [selectedName, setSelectedName] = useState(null);
  const [mapState, setMapState] = useState("loading");

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current) return;
      try {
        const maplibregl = await loadMapLibre();
        if (cancelled || !containerRef.current || !maplibregl?.Map) return;

        const map = new maplibregl.Map({
          container: containerRef.current,
          style: OPENFREEMAP_FIORD_STYLE,
          center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
          zoom: 11.8,
          attributionControl: true,
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        map.on("load", () => {
          if (!cancelled) setMapState("ready");
        });

        map.on("error", () => {
          if (!cancelled) setMapState((prev) => (prev === "ready" ? prev : "error"));
        });

        mapRef.current = map;
      } catch {
        if (!cancelled) setMapState("error");
      }
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  function focusArea(area) {
    setSelectedName(area.name);
    if (mapRef.current) {
      mapRef.current.flyTo({
        center: [area.longitude, area.latitude],
        zoom: 13.8,
        duration: 850,
      });
    }
  }

  function resetCityView() {
    setSelectedName(null);
    if (mapRef.current) {
      mapRef.current.flyTo({
        center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
        zoom: 11.8,
        duration: 850,
      });
    }
  }

  const activeLabel =
    selectedName === CCPO_HQ.name
      ? CCPO_HQ.label
      : selectedName
      ? `Brgy. ${selectedName}, Cebu City`
      : "Cebu City · 80 Barangays";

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
            {FEATURED_AREAS.map((area) => {
              const active = selectedName === area.name;
              return (
                <button
                  key={area.name}
                  type="button"
                  onClick={() => focusArea(area)}
                  className={`text-xs font-semibold rounded-full px-3.5 py-1.5 border transition-colors cursor-pointer ${
                    active
                      ? "bg-teal-500 text-navy-950 border-teal-400"
                      : "bg-white/10 text-white border-white/15 hover:bg-white/20"
                  }`}
                >
                  {area.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => focusArea(CCPO_HQ)}
              className={`text-xs font-semibold rounded-full px-3.5 py-1.5 border transition-colors cursor-pointer ${
                selectedName === CCPO_HQ.name
                  ? "bg-brand-600 text-white border-brand-500"
                  : "bg-brand-600/20 text-brand-100 border-brand-500/40 hover:bg-brand-600/35"
              }`}
            >
              CCPO HQ
            </button>
            <button
              type="button"
              onClick={resetCityView}
              className="text-xs font-semibold bg-teal-500/15 text-teal-400 border border-teal-500/30 rounded-full px-3.5 py-1.5 hover:bg-teal-500/25 transition-colors cursor-pointer"
            >
              All 80 barangays
            </button>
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
          <div className="relative h-[420px] w-full rounded-lg overflow-hidden bg-navy-950">
            <div ref={containerRef} className="w-full h-full" />

            {mapState === "loading" && (
              <div className="absolute inset-0 flex items-center justify-center bg-navy-950/80 text-xs font-semibold text-white/60 pointer-events-none">
                Loading MapLibre Cebu City map...
              </div>
            )}

            {mapState === "error" && (
              <div className="absolute inset-0 flex items-center justify-center bg-navy-950/90 text-xs text-white/70 px-6 text-center">
                Unable to initialize WebGL map in this browser. Enable hardware acceleration or open the Live Sightings Map.
              </div>
            )}

            <div className="absolute top-3 left-3 z-10 bg-navy-950/85 backdrop-blur-xs border border-white/15 rounded-lg px-3 py-2 text-[11px] pointer-events-none">
              <div className="font-bold text-white">{activeLabel}</div>
              <div className="text-white/60 mt-0.5">MapLibre GL · Cebu City Coverage</div>
            </div>
          </div>
          <p className="text-center text-[11px] text-white/45 mt-2.5">
            Interactive MapLibre GL map · Select a barangay pill to pan across Cebu City
          </p>
        </div>
      </div>
    </section>
  );
}
