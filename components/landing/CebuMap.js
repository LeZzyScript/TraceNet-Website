"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import { BARANGAY_CENTROIDS, CEBU_CITY_CENTER } from "@/lib/geo";
import { createOsmRasterStyle } from "@/lib/mapStyle";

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
  name: "CCPO Command Center",
  subtitle: "Camp Sotero Cabahug, Gorordo Ave., Cebu City",
  latitude: 10.3183,
  longitude: 123.8975,
};

const FEATURED_PINS = FEATURED_NAMES.map((name) =>
  BARANGAY_CENTROIDS.find((b) => b.name === name)
).filter(Boolean);

export default function CebuMap() {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const popupsRef = useRef(new Map());
  const [selectedName, setSelectedName] = useState(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current) return;
      const maplibregl = (await import("maplibre-gl")).default;
      if (cancelled || !containerRef.current) return;

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: createOsmRasterStyle("dark"),
        center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
        zoom: 11.8,
        attributionControl: true,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      const hqEl = document.createElement("button");
      hqEl.type = "button";
      hqEl.setAttribute("aria-label", CCPO_HQ.name);
      hqEl.style.width = "18px";
      hqEl.style.height = "18px";
      hqEl.style.borderRadius = "9999px";
      hqEl.style.background = "#1967D2";
      hqEl.style.border = "3px solid #FFFFFF";
      hqEl.style.boxShadow = "0 0 0 6px rgba(25, 103, 210, 0.35)";
      hqEl.style.cursor = "pointer";

      const hqPopupContent = document.createElement("div");
      hqPopupContent.style.color = "#0B2240";
      hqPopupContent.style.fontSize = "12px";
      hqPopupContent.style.lineHeight = "1.4";
      const hqTitle = document.createElement("div");
      hqTitle.style.fontWeight = "800";
      hqTitle.textContent = CCPO_HQ.name;
      const hqSub = document.createElement("div");
      hqSub.style.fontSize = "11px";
      hqSub.style.color = "#475569";
      hqSub.textContent = CCPO_HQ.subtitle;
      hqPopupContent.appendChild(hqTitle);
      hqPopupContent.appendChild(hqSub);

      const hqPopup = new maplibregl.Popup({ offset: 14, closeButton: false }).setDOMContent(
        hqPopupContent
      );

      new maplibregl.Marker({ element: hqEl })
        .setLngLat([CCPO_HQ.longitude, CCPO_HQ.latitude])
        .setPopup(hqPopup)
        .addTo(map);

      popupsRef.current.set(CCPO_HQ.name, {
        popup: hqPopup,
        coords: [CCPO_HQ.longitude, CCPO_HQ.latitude],
      });

      for (const b of FEATURED_PINS) {
        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute("aria-label", `Barangay ${b.name}`);
        el.style.width = "14px";
        el.style.height = "14px";
        el.style.borderRadius = "9999px";
        el.style.background = "#18C2DF";
        el.style.border = "2.5px solid #FFFFFF";
        el.style.boxShadow = "0 0 0 5px rgba(24, 194, 223, 0.28)";
        el.style.cursor = "pointer";

        const content = document.createElement("div");
        content.style.color = "#0B2240";
        content.style.fontSize = "12px";
        content.style.lineHeight = "1.4";
        const title = document.createElement("div");
        title.style.fontWeight = "800";
        title.textContent = `Brgy. ${b.name}, Cebu City`;
        const sub = document.createElement("div");
        sub.style.fontSize = "11px";
        sub.style.color = "#475569";
        sub.textContent = `${b.latitude.toFixed(4)}° N, ${b.longitude.toFixed(4)}° E`;
        content.appendChild(title);
        content.appendChild(sub);

        const popup = new maplibregl.Popup({ offset: 12, closeButton: false }).setDOMContent(
          content
        );

        el.addEventListener("click", () => {
          setSelectedName(b.name);
        });

        new maplibregl.Marker({ element: el })
          .setLngLat([b.longitude, b.latitude])
          .setPopup(popup)
          .addTo(map);

        popupsRef.current.set(b.name, {
          popup,
          coords: [b.longitude, b.latitude],
        });
      }

      map.on("load", () => {
        if (!cancelled) setMapReady(true);
      });

      mapRef.current = map;
    }

    initMap();

    return () => {
      cancelled = true;
      popupsRef.current.clear();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  function focusLocation(name) {
    const map = mapRef.current;
    const entry = popupsRef.current.get(name);
    if (!map || !entry) return;
    for (const item of popupsRef.current.values()) {
      item.popup.remove();
    }
    setSelectedName(name);
    map.flyTo({ center: entry.coords, zoom: 13.8, duration: 800 });
    entry.popup.setLngLat(entry.coords).addTo(map);
  }

  function resetCityView() {
    const map = mapRef.current;
    if (!map) return;
    for (const item of popupsRef.current.values()) {
      item.popup.remove();
    }
    setSelectedName(null);
    map.flyTo({
      center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
      zoom: 11.8,
      duration: 800,
    });
  }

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
                  onClick={() => focusLocation(p.name)}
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
              onClick={() => focusLocation(CCPO_HQ.name)}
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
            {!mapReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-navy-950/80 text-xs font-semibold text-white/60 pointer-events-none">
                Loading MapLibre Cebu City map...
              </div>
            )}
            <div className="absolute top-3 left-3 z-10 bg-navy-950/85 backdrop-blur-xs border border-white/15 rounded-lg px-3 py-2 text-[11px] pointer-events-none">
              <div className="font-bold text-white">Cebu City Coverage Network</div>
              <div className="flex items-center gap-3 mt-1 text-white/70">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#18C2DF] border border-white inline-block" />
                  Barangay Desk
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1967D2] border border-white inline-block" />
                  CCPO Command
                </span>
              </div>
            </div>
          </div>
          <p className="text-center text-[11px] text-white/45 mt-2.5">
            Interactive MapLibre GL map · Click any barangay pill or marker to inspect coverage
          </p>
        </div>
      </div>
    </section>
  );
}
