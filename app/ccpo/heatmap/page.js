"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import { CEBU_CITY_CENTER, computeHotspots, getBarangayCoords } from "@/lib/geo";
import { loadMapLibre, OPENFREEMAP_LIBERTY_STYLE } from "@/lib/mapStyle";
import { relativeTime } from "@/lib/reportMapper";

const HEATMAP_SOURCE_ID = "ccpo-case-heat";
const HEATMAP_LAYER_ID = "ccpo-case-heat-layer";

function buildHeatGeoJson(reports = []) {
  const features = [];
  for (const r of reports) {
    let lat = typeof r.latitude === "number" ? r.latitude : null;
    let lng = typeof r.longitude === "number" ? r.longitude : null;
    if (lat == null || lng == null) {
      const c = getBarangayCoords(r.barangay || r.location);
      if (c) {
        lat = c.latitude;
        lng = c.longitude;
      }
    }
    if (lat == null || lng == null) continue;
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: {
        weight: r.type === "missing" ? 1.2 : 0.8,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function buildTrendBuckets(reports = [], period = "all") {
  const now = new Date();
  const buckets = [];

  if (period === "month") {
    // Last 4 weeks (7-day windows)
    for (let i = 3; i >= 0; i -= 1) {
      const end = new Date(now.getTime() - i * 7 * 86400000);
      const start = new Date(end.getTime() - 7 * 86400000);
      const label = i === 0 ? "This Week" : `${i}w ago`;
      buckets.push({ key: `w-${i}`, label, start: start.getTime(), end: end.getTime(), missing: 0, sighting: 0, resolved: 0 });
    }
  } else {
    // Last 6 months (for 90d & all time)
    const count = period === "quarter" ? 3 : 6;
    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = d.toLocaleDateString(undefined, { month: "short", year: "2-digit" });
      buckets.push({ key: `m-${i}`, label, start: d.getTime(), end: next.getTime(), missing: 0, sighting: 0, resolved: 0 });
    }
  }

  for (const r of reports) {
    const t = r.createdAt ? r.createdAt.getTime() : now.getTime();
    const bucket =
      buckets.find((b) => t >= b.start && t < b.end) ||
      (t >= buckets[buckets.length - 1]?.start ? buckets[buckets.length - 1] : null);
    if (!bucket) continue;
    if (r.type === "sighting") bucket.sighting += 1;
    else bucket.missing += 1;
    if (r.status === "resolved") bucket.resolved += 1;
  }

  return buckets;
}

export default function CCPOHeatmapPage() {
  const { live, loading, error, configured, authLoading, allReports, matches } =
    useLiveCases(["ccpo_admin", "ccpo_officer"]);
  const [period, setPeriod] = useState("all");
  const [showHeatLayer, setShowHeatLayer] = useState(true);
  const [selectedBarangay, setSelectedBarangay] = useState(null);
  const [exported, setExported] = useState(false);
  const [mapState, setMapState] = useState("loading");

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const maplibreglRef = useRef(null);
  const markersRef = useRef([]);

  const periodReports = useMemo(() => {
    if (!live) return [];
    const active = allReports.filter((r) => r.status !== "dismissed");
    if (period === "all") return active;
    const days = period === "month" ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 3600 * 1000;
    return active.filter((r) => !r.createdAt || r.createdAt.getTime() >= cutoff);
  }, [live, allReports, period]);

  const hotspots = useMemo(() => {
    if (!live || periodReports.length === 0) return [];
    return computeHotspots(periodReports);
  }, [live, periodReports]);

  const topHotspots = hotspots.slice(0, 6);

  // Auto-select top hotspot barangay so area descriptors are visible immediately.
  useEffect(() => {
    if (!hotspots.length) {
      setSelectedBarangay(null);
      return;
    }
    if (!selectedBarangay || !hotspots.some((h) => h.name === selectedBarangay.name)) {
      const top = hotspots[0];
      const coords = getBarangayCoords(top.name);
      const isHigh = top.cases >= 10;
      const isMed = top.cases >= 4 && top.cases < 10;
      setSelectedBarangay({
        name: top.name,
        count: top.cases,
        level: isHigh ? "High (10+)" : isMed ? "Medium (4–9)" : "Low (1–3)",
        coords: coords
          ? `${coords.latitude.toFixed(4)}° N, ${coords.longitude.toFixed(4)}° E`
          : "Cebu City",
      });
    }
  }, [hotspots, selectedBarangay]);

  const selectedAreaReports = useMemo(() => {
    if (!selectedBarangay?.name) return [];
    const target = selectedBarangay.name.trim().toLowerCase();
    return periodReports.filter((r) => {
      const b = String(r.barangay || "").trim().toLowerCase();
      const loc = String(r.location || "").trim().toLowerCase();
      return b === target || loc.includes(target);
    });
  }, [periodReports, selectedBarangay]);

  const summary = useMemo(() => {
    const missingTotal = periodReports.filter((r) => r.type !== "sighting").length;
    const sightingTotal = periodReports.filter((r) => r.type === "sighting").length;
    const resolvedTotal = periodReports.filter((r) => r.status === "resolved").length;
    const activeCases = periodReports.filter((r) => r.status !== "resolved").length;
    const reportIds = new Set(periodReports.map((r) => r.id));
    const aiMatches = matches.filter(
      (m) => reportIds.has(m.missingReportId) || reportIds.has(m.sightingReportId)
    ).length;
    const resolutionRate = periodReports.length
      ? Math.round((resolvedTotal / periodReports.length) * 100)
      : 0;
    return {
      activeCases,
      aiMatches,
      barangaysAffected: hotspots.length,
      missingTotal,
      sightingTotal,
      resolvedTotal,
      resolutionRate,
    };
  }, [periodReports, matches, hotspots]);

  const trendBuckets = useMemo(
    () => buildTrendBuckets(periodReports, period),
    [periodReports, period]
  );
  const maxBucketVal = useMemo(
    () => Math.max(1, ...trendBuckets.map((b) => Math.max(b.missing, b.sighting, b.resolved))),
    [trendBuckets]
  );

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
          if (cancelled) return;
          if (!map.getSource(HEATMAP_SOURCE_ID)) {
            map.addSource(HEATMAP_SOURCE_ID, {
              type: "geojson",
              data: { type: "FeatureCollection", features: [] },
            });
            map.addLayer({
              id: HEATMAP_LAYER_ID,
              type: "heatmap",
              source: HEATMAP_SOURCE_ID,
              paint: {
                "heatmap-weight": ["coalesce", ["get", "weight"], 1],
                "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2.5],
                "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 26, 14, 48],
                "heatmap-opacity": 0.72,
                "heatmap-color": [
                  "interpolate",
                  ["linear"],
                  ["heatmap-density"],
                  0,
                  "rgba(33,102,172,0)",
                  0.2,
                  "rgba(56,189,248,0.55)",
                  0.45,
                  "rgba(250,204,21,0.75)",
                  0.7,
                  "rgba(249,115,22,0.85)",
                  1,
                  "rgba(225,29,72,0.95)",
                ],
              },
            });
          }
          setMapState("ready");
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

    const src = map.getSource(HEATMAP_SOURCE_ID);
    if (src && typeof src.setData === "function") {
      src.setData(buildHeatGeoJson(periodReports));
    }
    if (map.getLayer(HEATMAP_LAYER_ID)) {
      map.setLayoutProperty(
        HEATMAP_LAYER_ID,
        "visibility",
        showHeatLayer ? "visible" : "none"
      );
    }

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
  }, [hotspots, periodReports, showHeatLayer, mapState]);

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

  function handleExport() {
    try {
      const rows = [
        ["Barangay", "Reported Cases", "Density Tier", "Period"],
        ...hotspots.map((h) => [
          `Brgy. ${h.name}`,
          String(h.cases),
          h.badge || "Active",
          period.toUpperCase(),
        ]),
      ];
      const csvContent =
        "data:text/csv;charset=utf-8," +
        rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
      const link = document.createElement("a");
      link.setAttribute("href", encodeURI(csvContent));
      link.setAttribute("download", `TraceNet-CCPO-Heatmap-${period}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {}
    setExported(true);
    setTimeout(() => setExported(false), 3500);
  }

  return (
    <CCPOShell title="Heatmap & Case Analytics — Cebu City">
      <DataModeBanner
        live={live}
        loading={loading}
        error={error}
        configured={configured}
        authLoading={authLoading}
        loginHref="/ccpo/login"
      />
      {exported && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#0B2240] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-xl border border-[#1967D2]">
          📊 Heatmap Analytics Report (.csv) exported for CCPO Command!
        </div>
      )}

      {/* Period & Layer Controls */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 px-2">Period:</span>
          <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
            {[
              { id: "month", label: "Last 30 Days" },
              { id: "quarter", label: "Last 90 Days" },
              { id: "all", label: "All Time" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPeriod(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  period === t.id
                    ? "bg-[#1967D2] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowHeatLayer((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              showHeatLayer
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : "bg-slate-50 text-slate-600 border-slate-200"
            }`}
          >
            {showHeatLayer ? "🔥 Heatmap Glow: ON" : "🔥 Heatmap Glow: OFF"}
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 px-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span>MapLibre GL · Cebu City 80 Barangays</span>
        </span>
      </div>

      {/* 1. View Heatmap + 2. Identify Hotspots */}
      <div className="grid lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-2 bg-[#E8EEF5] border border-slate-200/90 rounded-2xl relative h-[460px] overflow-hidden shadow-xs">
          <div ref={mapContainerRef} className="w-full h-full" />

          {mapState === "loading" && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-100/80 text-xs font-semibold text-slate-500 pointer-events-none">
              Loading MapLibre Cebu City heatmap...
            </div>
          )}

          {mapState === "error" && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-xs text-slate-600 px-6 text-center">
              Unable to initialize MapLibre WebGL in this browser. Inspect live barangay rankings on
              the right.
            </div>
          )}

          <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-xs pointer-events-none z-10">
            <div className="text-xs font-extrabold text-[#0B2240]">
              Cebu City — Live Case Heatmap &amp; Hotspots
            </div>
            <div className="text-[10px] text-slate-400">
              {hotspots.length > 0
                ? "Click any hotspot pin to view missing & sighting report descriptors below"
                : "No live reports in this time period yet"}
            </div>
          </div>

          {selectedBarangay && (
            <div className="absolute bottom-4 right-4 bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl p-3.5 text-xs shadow-lg max-w-[230px] z-10">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-extrabold text-[#0B2240]">
                  📍 Brgy. {selectedBarangay.name}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#1967D2]">
                  {selectedBarangay.count} Cases
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Density Tier: <strong className="text-slate-700">{selectedBarangay.level}</strong>
              </div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                {selectedBarangay.coords}
              </div>
            </div>
          )}

          <div className="absolute bottom-4 left-4 bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl px-3.5 py-2.5 text-[11px] text-slate-700 space-y-1.5 shadow-xs z-10">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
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

        <div className="space-y-5 flex flex-col justify-between">
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs">
            <h3 className="text-sm font-extrabold text-[#0B2240] mb-1">Identify Hotspots</h3>
            <p className="text-[11px] text-slate-400 mb-4">
              Click a barangay to inspect its missing &amp; found report descriptors
            </p>
            {topHotspots.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {loading ? "Loading live hotspot data..." : "No reported cases in this period."}
              </p>
            ) : (
              <div className="space-y-3">
                {topHotspots.map((h) => {
                  const isSel = selectedBarangay?.name === h.name;
                  return (
                    <button
                      key={h.name}
                      type="button"
                      onClick={() => focusHotspot(h)}
                      className={`w-full text-left rounded-lg p-2 -mx-2 transition-colors cursor-pointer ${
                        isSel ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-bold text-slate-700">Brgy. {h.name}</span>
                        <span className="font-extrabold text-[#0B2240]">{h.cases} cases</span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${h.color} rounded-full transition-all duration-300`}
                          style={{ width: `${h.percent}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs">
            <h3 className="text-sm font-extrabold text-[#0B2240] mb-3">Live Case Summary</h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Active cases</span>
                <span className="font-extrabold text-sm text-[#0B2240]">
                  {summary.activeCases}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">AI matches</span>
                <span className="font-extrabold text-sm text-[#1967D2]">{summary.aiMatches}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500 font-medium">Barangays affected</span>
                <span className="font-extrabold text-sm text-emerald-600">
                  {summary.barangaysAffected}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={hotspots.length === 0}
            onClick={handleExport}
            className="w-full py-3 rounded-xl bg-[#1967D2] hover:bg-[#1454B0] disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <span>📊</span> Export Heatmap Report (.csv)
          </button>
        </div>
      </div>

      {/* Selected Hotspot Area — Report Descriptors */}
      {selectedBarangay && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs mb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B2240]">
                📍 Brgy. {selectedBarangay.name} — Report Descriptors ({selectedAreaReports.length})
              </h3>
              <p className="text-[11px] text-slate-400">
                Missing person &amp; sighting details recorded in this hotspot area · Density Tier:{" "}
                <strong className="text-slate-600">{selectedBarangay.level}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                {selectedAreaReports.filter((r) => r.type !== "sighting").length} Missing
              </span>
              <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                {selectedAreaReports.filter((r) => r.type === "sighting").length} Found / Sighting
              </span>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {selectedAreaReports.filter((r) => r.status === "resolved").length} Resolved
              </span>
            </div>
          </div>

          {selectedAreaReports.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No individual report descriptors found for Brgy. {selectedBarangay.name} in this period.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {selectedAreaReports.map((r) => {
                const isSighting = r.type === "sighting";
                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 flex items-start gap-3 text-xs"
                  >
                    <div className="w-14 h-16 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                      {r.photoUrl ? (
                        <img src={r.photoUrl} alt={r.name} className="w-full h-full object-cover" />
                      ) : (
                        <span className="font-extrabold text-xs text-[#0B2240]">
                          {(r.name || "?").slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                                isSighting
                                  ? "bg-teal-100 text-teal-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {isSighting ? "Found / Sighting" : "Missing"}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {r.caseCode}
                            </span>
                          </div>
                          <div className="font-bold text-[#0B2240] truncate mt-0.5">
                            {r.name}
                            {r.age ? `, ${r.age}` : ""}
                            {r.sex ? ` · ${r.sex}` : ""}
                          </div>
                        </div>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 shrink-0">
                          {r.status}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 truncate">
                        Location: <strong className="text-slate-700">{r.location || `Brgy. ${r.barangay}`}</strong>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2 italic">
                        &ldquo;{r.description || r.circumstances || "No physical or clothing description provided."}&rdquo;
                      </p>
                      <div className="flex items-center justify-between pt-1 text-[10px] text-slate-400">
                        <span>{relativeTime(r.createdAt)}</span>
                        <Link
                          href={`/case-status?id=${r.id}`}
                          className="font-bold text-[#1967D2] hover:underline"
                        >
                          Open Case →
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Monitor Case Trends */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B2240]">📈 Monitor Case Trends</h3>
            <p className="text-[11px] text-slate-400">
              Missing vs. Found/Sighting vs. Resolved report activity over the selected period
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-rose-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Missing ({summary.missingTotal})
            </span>
            <span className="inline-flex items-center gap-1.5 text-teal-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-teal-500" /> Sighting ({summary.sightingTotal})
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Resolved ({summary.resolvedTotal})
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="rounded-xl bg-rose-50/70 border border-rose-200/70 p-3">
            <div className="text-xl font-head font-extrabold text-rose-600">
              {summary.missingTotal}
            </div>
            <div className="text-[11px] font-semibold text-slate-600">Missing Reports</div>
          </div>
          <div className="rounded-xl bg-teal-50/70 border border-teal-200/70 p-3">
            <div className="text-xl font-head font-extrabold text-teal-600">
              {summary.sightingTotal}
            </div>
            <div className="text-[11px] font-semibold text-slate-600">Found / Sightings</div>
          </div>
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 p-3">
            <div className="text-xl font-head font-extrabold text-emerald-600">
              {summary.resolutionRate}%
            </div>
            <div className="text-[11px] font-semibold text-slate-600">Resolution Rate</div>
          </div>
          <div className="rounded-xl bg-blue-50/70 border border-blue-200/70 p-3">
            <div className="text-sm font-head font-extrabold text-[#1967D2] truncate mt-1">
              {hotspots[0] ? `Brgy. ${hotspots[0].name}` : "—"}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 mt-0.5">Top Hotspot Area</div>
          </div>
        </div>

        {/* Visual Trend Bar Chart */}
        <div className="pt-2">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 items-end h-44 px-2 pb-2 border-b border-slate-100">
            {trendBuckets.map((b) => (
              <div key={b.key} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="flex items-end gap-1 h-32 w-full justify-center">
                  <div
                    title={`Missing: ${b.missing}`}
                    className="w-3.5 rounded-t bg-rose-500 transition-all"
                    style={{ height: `${Math.max(b.missing ? 12 : 3, (b.missing / maxBucketVal) * 100)}%` }}
                  />
                  <div
                    title={`Sighting: ${b.sighting}`}
                    className="w-3.5 rounded-t bg-teal-500 transition-all"
                    style={{ height: `${Math.max(b.sighting ? 12 : 3, (b.sighting / maxBucketVal) * 100)}%` }}
                  />
                  <div
                    title={`Resolved: ${b.resolved}`}
                    className="w-3.5 rounded-t bg-emerald-500 transition-all"
                    style={{ height: `${Math.max(b.resolved ? 12 : 3, (b.resolved / maxBucketVal) * 100)}%` }}
                  />
                </div>
                <div className="text-[10px] font-bold text-slate-500">{b.label}</div>
                <div className="text-[10px] text-slate-400">
                  {b.missing}/{b.sighting}/{b.resolved}
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 mt-2 text-right">
            Bar values: Missing / Sighting / Resolved per period bucket
          </p>
        </div>
      </div>
    </CCPOShell>
  );
}
