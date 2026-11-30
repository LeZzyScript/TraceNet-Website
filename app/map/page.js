"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import { useLiveCases } from "@/lib/useLiveCases";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  ensureGuestSession,
  subscribePublicVerifiedReports,
  subscribeReports,
} from "@/lib/liveData";
import { CEBU_CITY_CENTER, computeHotspots, getBarangayCoords } from "@/lib/geo";
import { loadMapLibre, OPENFREEMAP_LIBERTY_STYLE } from "@/lib/mapStyle";

export default function LiveMapPage() {
  const { live, loading: liveLoading, allReports } = useLiveCases();
  const [guestReports, setGuestReports] = useState([]);
  const [guestLoading, setGuestLoading] = useState(false);
  const [period, setPeriod] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedBarangay, setSelectedBarangay] = useState(null);
  const [mapState, setMapState] = useState("loading");

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const maplibreglRef = useRef(null);
  const markersRef = useRef([]);

  useEffect(() => {
    if (live || !isFirebaseConfigured) return undefined;
    let active = true;
    let unsub = null;
    setGuestLoading(true);

    async function connect() {
      await ensureGuestSession().catch(() => {});
      if (!active) return;
      unsub = subscribeReports(
        (rows) => {
          if (!active) return;
          setGuestReports(rows);
          setGuestLoading(false);
        },
        () => {
          if (!active) return;
          if (unsub) unsub();
          unsub = subscribePublicVerifiedReports(
            (rows) => {
              if (!active) return;
              setGuestReports(rows);
              setGuestLoading(false);
            },
            () => {
              if (!active) return;
              setGuestReports([]);
              setGuestLoading(false);
            }
          );
        }
      );
    }

    connect();
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [live]);

  const rawReports = live ? allReports : guestReports;
  const loading = live ? liveLoading : guestLoading;

  const filteredReports = useMemo(() => {
    const activeOnly = rawReports.filter((r) => r.status !== "dismissed");
    const byType =
      typeFilter === "all" ? activeOnly : activeOnly.filter((r) => r.type === typeFilter);
    if (period === "all") return byType;
    const days = period === "month" ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 3600 * 1000;
    return byType.filter((r) => !r.createdAt || r.createdAt.getTime() >= cutoff);
  }, [rawReports, typeFilter, period]);

  const hotspots = useMemo(() => {
    if (filteredReports.length === 0) return [];
    return computeHotspots(filteredReports);
  }, [filteredReports]);

  const topHotspots = hotspots.slice(0, 6);

  const summary = useMemo(() => {
    const total = filteredReports.length;
    const missing = filteredReports.filter((r) => r.type !== "sighting").length;
    const sightings = filteredReports.filter((r) => r.type === "sighting").length;
    return { total, missing, sightings, barangays: hotspots.length };
  }, [filteredReports, hotspots]);

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!mapContainerRef.current) return;
      try {
        const maplibregl = await loadMapLibre();
        if (cancelled || !mapContainerRef.current || !maplibregl?.Map) return;

        maplibreglRef.current = maplibregl;
        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: OPENFREEMAP_LIBERTY_STYLE,
          center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
          zoom: 12,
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
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreglRef.current;
    if (!map || !maplibregl || mapState !== "ready") return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    for (const h of hotspots) {
      const coords = getBarangayCoords(h.name);
      if (!coords) continue;

      const isHigh = h.cases >= 10;
      const isMed = h.cases >= 4 && h.cases < 10;
      const size = isHigh ? 44 : isMed ? 36 : 28;
      const bg = isHigh ? "#E11D48" : isMed ? "#EA580C" : "#059669";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.width = `${size}px`;
      btn.style.height = `${size}px`;
      btn.style.borderRadius = "9999px";
      btn.style.background = bg;
      btn.style.color = "#FFFFFF";
      btn.style.border = "2.5px solid #FFFFFF";
      btn.style.fontWeight = "800";
      btn.style.fontSize = "12px";
      btn.style.boxShadow = "0 6px 16px rgba(15,23,42,0.28)";
      btn.style.cursor = "pointer";
      btn.style.display = "flex";
      btn.style.alignItems = "center";
      btn.style.justifyContent = "center";
      btn.textContent = String(h.cases);

      btn.addEventListener("click", () => {
        setSelectedBarangay({
          name: h.name,
          count: h.cases,
          level: isHigh ? "High (10+)" : isMed ? "Medium (4–9)" : "Low (1–3)",
          coords: `${coords.latitude.toFixed(4)}° N, ${coords.longitude.toFixed(4)}° E`,
        });
        map.flyTo({ center: [coords.longitude, coords.latitude], zoom: 13.8, duration: 700 });
      });

      const marker = new maplibregl.Marker({ element: btn })
        .setLngLat([coords.longitude, coords.latitude])
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [hotspots, mapState]);

  function focusHotspot(h) {
    const coords = getBarangayCoords(h.name);
    const isHigh = h.cases >= 10;
    const isMed = h.cases >= 4 && h.cases < 10;
    setSelectedBarangay({
      name: h.name,
      count: h.cases,
      level: isHigh ? "High (10+)" : isMed ? "Medium (4–9)" : "Low (1–3)",
      coords: coords
        ? `${coords.latitude.toFixed(4)}° N, ${coords.longitude.toFixed(4)}° E`
        : "Cebu City",
    });
    if (coords && mapRef.current && mapState === "ready") {
      mapRef.current.flyTo({ center: [coords.longitude, coords.latitude], zoom: 13.8, duration: 700 });
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="font-head font-extrabold text-2xl text-navy-900">
              Live Cebu City Reports Heatmap
            </h1>
            <p className="text-sm text-ink-500">
              All active missing person and sighting reports clustered across Cebu City&rsquo;s 80 barangays
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/report-missing"
              className="px-3.5 py-2 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold"
            >
              + Report Missing
            </Link>
            <Link
              href="/report-found"
              className="px-3.5 py-2 rounded-md bg-navy-900 hover:bg-navy-950 text-white text-xs font-bold"
            >
              Report Sighting
            </Link>
          </div>
        </div>

        <Card className="p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-navy-900">Period:</span>
            <div className="flex gap-1 bg-slate-100 p-1 rounded-lg">
              {[
                { id: "month", label: "Last 30 Days" },
                { id: "quarter", label: "Last 90 Days" },
                { id: "all", label: "All Time" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                    period === p.id
                      ? "bg-brand-600 text-white shadow-xs"
                      : "text-ink-600 hover:text-navy-900"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { id: "all", label: "All Reports" },
              { id: "missing", label: "Missing" },
              { id: "sighting", label: "Sightings" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-bold border cursor-pointer ${
                  typeFilter === t.id
                    ? "bg-navy-900 text-white border-navy-900"
                    : "bg-paper text-ink-700 border-line"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </Card>

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 relative rounded-xl overflow-hidden border border-line bg-[#E8EEF5] h-[460px] shadow-xs">
            <div ref={mapContainerRef} className="w-full h-full" />

            {mapState === "loading" && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100/80 text-xs font-semibold text-ink-500 pointer-events-none">
                Loading MapLibre Cebu City heatmap...
              </div>
            )}

            {mapState === "error" && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-xs text-ink-600 px-6 text-center">
                Unable to initialize MapLibre WebGL in this browser. Inspect live barangay rankings on the right.
              </div>
            )}

            <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs border border-line rounded-lg px-3 py-2 shadow-xs z-10 pointer-events-none">
              <div className="text-xs font-extrabold text-navy-900">
                Cebu City — Live Report Hotspots
              </div>
              <div className="text-[11px] text-ink-500">
                {hotspots.length > 0
                  ? "Click any cluster pin to inspect barangay density"
                  : "No active reports in this filter yet"}
              </div>
            </div>

            {selectedBarangay && (
              <div className="absolute bottom-3 right-3 bg-white/95 backdrop-blur-md border border-line rounded-xl p-3.5 text-xs shadow-lg max-w-[230px] z-10">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-extrabold text-navy-900">
                    📍 Brgy. {selectedBarangay.name}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-brand-600">
                    {selectedBarangay.count} Reports
                  </span>
                </div>
                <div className="text-[11px] text-ink-500">
                  Density Tier: <strong className="text-ink-800">{selectedBarangay.level}</strong>
                </div>
                <div className="text-[10px] font-mono text-ink-400 mt-0.5">
                  {selectedBarangay.coords}
                </div>
              </div>
            )}

            <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur-md border border-line rounded-xl px-3.5 py-2.5 text-[11px] text-ink-700 space-y-1 shadow-xs z-10">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-ink-400">
                Hotspot Legend
              </div>
              <div className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                <span>High (10+)</span>
              </div>
              <div className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                <span>Medium (4–9)</span>
              </div>
              <div className="flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                <span>Low (1–3)</span>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <Card className="p-5">
              <h2 className="text-sm font-extrabold text-navy-900 mb-1">Top Hotspot Barangays</h2>
              <p className="text-[11px] text-ink-400 mb-4">Ranked by live report frequency</p>
              {topHotspots.length === 0 ? (
                <p className="text-xs text-ink-500 py-4 text-center">
                  {loading ? "Loading live reports..." : "No reported cases in this period."}
                </p>
              ) : (
                <div className="space-y-3">
                  {topHotspots.map((h) => (
                    <button
                      key={h.name}
                      type="button"
                      onClick={() => focusHotspot(h)}
                      className="w-full text-left hover:bg-slate-50 rounded-lg p-1.5 -mx-1.5 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-bold text-ink-700">Brgy. {h.name}</span>
                        <span className="font-extrabold text-navy-900">{h.cases} reports</span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${h.color} rounded-full transition-all duration-300`}
                          style={{ width: `${h.percent}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="text-sm font-extrabold text-navy-900 mb-3">Live Report Summary</h2>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center py-1.5 border-b border-line">
                  <span className="text-ink-500 font-medium">Total active reports</span>
                  <span className="font-extrabold text-sm text-navy-900">{summary.total}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-line">
                  <span className="text-ink-500 font-medium">Missing persons</span>
                  <span className="font-extrabold text-sm text-rose-600">{summary.missing}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-line">
                  <span className="text-ink-500 font-medium">Sightings</span>
                  <span className="font-extrabold text-sm text-teal-600">{summary.sightings}</span>
                </div>
                <div className="flex justify-between items-center py-1">
                  <span className="text-ink-500 font-medium">Barangays affected</span>
                  <span className="font-extrabold text-sm text-emerald-600">{summary.barangays}</span>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
