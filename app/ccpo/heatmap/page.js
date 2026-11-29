"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import CCPOShell from "@/components/CCPOShell";
import DataModeBanner from "@/components/DataModeBanner";
import { useLiveCases } from "@/lib/useLiveCases";
import { CEBU_CITY_CENTER, computeHotspots, getBarangayCoords } from "@/lib/geo";
import { loadMapLibre, OPENFREEMAP_LIBERTY_STYLE } from "@/lib/mapStyle";

export default function CCPOHeatmapPage() {
  const { live, loading, error, configured, authLoading, allReports, matches } =
    useLiveCases(["ccpo_admin", "ccpo_officer"]);
  const [period, setPeriod] = useState("all");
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

  const summary = useMemo(() => {
    const activeCases = periodReports.filter((r) => r.status !== "resolved").length;
    const reportIds = new Set(periodReports.map((r) => r.id));
    const aiMatches = matches.filter(
      (m) => reportIds.has(m.missingReportId) || reportIds.has(m.sightingReportId)
    ).length;
    const barangaysAffected = hotspots.length;
    return { activeCases, aiMatches, barangaysAffected };
  }, [periodReports, matches, hotspots]);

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
    } catch {
    }
    setExported(true);
    setTimeout(() => setExported(false), 3500);
  }

  return (
    <CCPOShell title="Heatmap & Analytics — Cebu City">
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

      <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2">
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
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 px-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span>MapLibre GL · Cebu City 80 Barangays</span>
        </span>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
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
              Cebu City — Live Case Hotspots
            </div>
            <div className="text-[10px] text-slate-400">
              {hotspots.length > 0
                ? "Click any cluster pin to inspect barangay density"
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
            <h3 className="text-sm font-extrabold text-[#0B2240] mb-1">Top Hotspot Barangays</h3>
            <p className="text-[11px] text-slate-400 mb-4">
              Ranked by live report frequency
            </p>
            {topHotspots.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {loading ? "Loading live hotspot data..." : "No reported cases in this period."}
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
                ))}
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
    </CCPOShell>
  );
}
