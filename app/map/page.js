"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { useLiveCases } from "@/lib/useLiveCases";
import { isFirebaseConfigured } from "@/lib/firebase";
import { subscribePublicVerifiedReports } from "@/lib/liveData";
import { findBestMatchForReport } from "@/lib/reportMapper";
import { OPENFREEMAP_LIBERTY_STYLE, projectToCebuMap } from "@/lib/mapStyle";
import {
  BARANGAY_CENTROIDS,
  CEBU_CITY_CENTER,
  filterNearbyCases,
  getBarangayCoords,
} from "@/lib/geo";

const RADIUS_OPTIONS = [
  { label: "1 km", value: 1 },
  { label: "3 km", value: 3 },
  { label: "5 km", value: 5 },
  { label: "10 km", value: 10 },
  { label: "All Cebu City", value: 0 },
];

export default function SightingsMapPage() {
  const { user, profile } = useAuth();
  const { live, allReports, matches } = useLiveCases();
  const [publicReports, setPublicReports] = useState([]);
  const [publicError, setPublicError] = useState("");
  const [centerBarangay, setCenterBarangay] = useState("Labangon");
  const [customCenter, setCustomCenter] = useState(null);
  const [radiusKm, setRadiusKm] = useState(0);
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedPin, setSelectedPin] = useState(null);
  const [mapMode, setMapMode] = useState("loading");

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const maplibreglRef = useRef(null);
  const markersRef = useRef([]);

  const isSignedIn = Boolean(user && !user.isAnonymous);

  useEffect(() => {
    if (profile?.barangay) {
      const hasCentroid = BARANGAY_CENTROIDS.some((b) => b.name === profile.barangay);
      if (hasCentroid) setCenterBarangay(profile.barangay);
    }
  }, [profile?.barangay]);

  useEffect(() => {
    if (live || !isFirebaseConfigured) return undefined;
    const unsub = subscribePublicVerifiedReports(
      (rows) => {
        setPublicReports(rows);
        setPublicError("");
      },
      (err) => {
        setPublicReports([]);
        if (err?.code === "permission-denied") {
          setPublicError("Sign in with a citizen account to view live Cebu City case pins.");
        }
      }
    );
    return () => unsub();
  }, [live]);

  const centerCoords = useMemo(() => {
    if (customCenter) return customCenter;
    return (
      getBarangayCoords(centerBarangay) || {
        latitude: CEBU_CITY_CENTER.latitude,
        longitude: CEBU_CITY_CENTER.longitude,
        name: "Cebu City",
      }
    );
  }, [customCenter, centerBarangay]);

  const sourceReports = useMemo(() => {
    const raw = live ? allReports : publicReports;
    return raw.filter((r) => {
      if (r.status === "resolved" || r.status === "dismissed") return false;
      const isPublicVerified = r.status === "verified" || r.status === "forwarded";
      const isOwnPending = isSignedIn && r.reportedByUid === user?.uid;
      return isPublicVerified || isOwnPending;
    });
  }, [live, allReports, publicReports, isSignedIn, user?.uid]);

  const nearbyCases = useMemo(() => {
    const within = filterNearbyCases(
      centerCoords.latitude,
      centerCoords.longitude,
      sourceReports,
      radiusKm
    );
    if (typeFilter === "all") return within;
    return within.filter((r) => r.type === typeFilter);
  }, [centerCoords, sourceReports, radiusKm, typeFilter]);

  const activePin = useMemo(() => {
    if (selectedPin && nearbyCases.some((c) => c.id === selectedPin.id)) {
      return nearbyCases.find((c) => c.id === selectedPin.id);
    }
    return nearbyCases[0] || null;
  }, [selectedPin, nearbyCases]);

  const activePinMatch = useMemo(() => {
    if (!activePin || !isSignedIn) return null;
    if (activePin.reportedByUid !== user?.uid) return null;
    return findBestMatchForReport(matches, activePin.id);
  }, [activePin, isSignedIn, user?.uid, matches]);

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!cancelled && !settled) {
        setMapMode("static");
      }
    }, 3500);

    async function initMap() {
      if (!mapContainerRef.current) return;
      try {
        const maplibregl = (await import("maplibre-gl")).default;
        if (cancelled || !mapContainerRef.current) return;

        maplibreglRef.current = maplibregl;
        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: OPENFREEMAP_LIBERTY_STYLE,
          center: [CEBU_CITY_CENTER.longitude, CEBU_CITY_CENTER.latitude],
          zoom: 12,
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        map.on("load", () => {
          if (!cancelled) {
            settled = true;
            clearTimeout(timeoutId);
            setMapMode("maplibre");
          }
        });

        map.on("error", () => {
          if (!cancelled && !settled) {
            settled = true;
            clearTimeout(timeoutId);
            setMapMode("static");
          }
        });

        mapRef.current = map;
      } catch {
        if (!cancelled) {
          settled = true;
          clearTimeout(timeoutId);
          setMapMode("static");
        }
      }
    }

    initMap();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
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
    if (!map || mapMode !== "maplibre") return;
    const zoom = radiusKm === 1 ? 14.5 : radiusKm === 3 ? 13.5 : radiusKm === 5 ? 12.8 : 12;
    map.flyTo({
      center: [centerCoords.longitude, centerCoords.latitude],
      zoom,
      duration: 750,
    });
  }, [centerCoords, radiusKm, mapMode]);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreglRef.current;
    if (!map || !maplibregl || mapMode !== "maplibre") return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    for (const c of nearbyCases) {
      const isSighting = c.type === "sighting";
      const isSelected = activePin?.id === c.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.display = "inline-flex";
      btn.style.alignItems = "center";
      btn.style.gap = "4px";
      btn.style.padding = "3px 9px";
      btn.style.borderRadius = "9999px";
      btn.style.fontSize = "11px";
      btn.style.fontWeight = "800";
      btn.style.color = "#FFFFFF";
      btn.style.background = isSighting ? "#0D9488" : "#E11D48";
      btn.style.border = isSelected ? "2.5px solid #0B2240" : "2px solid #FFFFFF";
      btn.style.boxShadow = "0 4px 12px rgba(15, 23, 42, 0.25)";
      btn.style.cursor = "pointer";
      btn.style.whiteSpace = "nowrap";
      btn.textContent = `${isSighting ? "●" : "!"} ${c.name.split(" ")[0]}`;

      btn.addEventListener("click", () => {
        setSelectedPin(c);
        map.flyTo({ center: [c.longitude, c.latitude], zoom: 14.2, duration: 600 });
      });

      const marker = new maplibregl.Marker({ element: btn })
        .setLngLat([c.longitude, c.latitude])
        .addTo(map);

      markersRef.current.push(marker);
    }
  }, [nearbyCases, activePin?.id, mapMode]);

  function handleSelectCard(c) {
    setSelectedPin(c);
    if (mapRef.current && mapMode === "maplibre") {
      mapRef.current.flyTo({ center: [c.longitude, c.latitude], zoom: 14.2, duration: 600 });
    }
  }

  function handleUseDeviceGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setCustomCenter({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        name: "My GPS Location",
      });
    });
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="font-head font-extrabold text-2xl text-navy-900">
              Cebu City Sightings &amp; Verified Cases Map
            </h1>
            <p className="text-sm text-ink-500">
              Verified missing person reports and sightings across Cebu City
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUseDeviceGps}
              className="px-3.5 py-2 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
            >
              📍 Center on My GPS
            </button>
            <Link
              href="/report-found"
              className="px-3.5 py-2 rounded-md bg-navy-900 hover:bg-navy-950 text-white text-xs font-bold"
            >
              + Report Found Person
            </Link>
          </div>
        </div>

        {publicError && !isSignedIn && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>{publicError}</span>
            <Link href="/sign-in?next=%2Fmap" className="font-bold underline">
              Sign in →
            </Link>
          </div>
        )}

        <Card className="p-4 mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-navy-900">Reference Barangay:</span>
            <select
              value={centerBarangay}
              onChange={(e) => {
                setCustomCenter(null);
                setCenterBarangay(e.target.value);
              }}
              className="rounded-md border border-line bg-paper px-3 py-1.5 text-xs font-bold text-navy-900"
            >
              {BARANGAY_CENTROIDS.map((b) => (
                <option key={b.name} value={b.name}>
                  Brgy. {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-navy-900 mr-1">Radius:</span>
            {RADIUS_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setRadiusKm(opt.value)}
                className={`px-2.5 py-1 rounded-md text-xs font-extrabold border cursor-pointer transition-colors ${
                  radiusKm === opt.value
                    ? "bg-brand-600 text-white border-brand-600"
                    : "bg-paper text-ink-700 border-line hover:bg-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { id: "all", label: "All Pins" },
              { id: "missing", label: "🔴 Missing" },
              { id: "sighting", label: "🟢 Sightings" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer ${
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
          <div className="lg:col-span-2 relative rounded-xl overflow-hidden border border-line bg-[#E4ECF5] h-[460px] shadow-xs">
            <div
              ref={mapContainerRef}
              className={`w-full h-full ${mapMode === "static" ? "hidden" : ""}`}
            />

            {mapMode !== "maplibre" && (
              <div className="absolute inset-0">
                <img
                  src="/cebu-city-map.png"
                  alt="Cebu City street map"
                  className="w-full h-full object-cover select-none"
                />
                {nearbyCases.map((c) => {
                  const pos = projectToCebuMap(c.latitude, c.longitude);
                  const isSighting = c.type === "sighting";
                  const isSelected = activePin?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedPin(c)}
                      style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-pointer transition-transform ${
                        isSelected ? "scale-125" : "hover:scale-110"
                      }`}
                    >
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold text-white shadow-md flex items-center gap-1 whitespace-nowrap ${
                          isSighting ? "bg-teal-600" : "bg-rose-600"
                        }`}
                      >
                        <span>{isSighting ? "🟢" : "🔴"}</span>
                        <span>{c.name.split(" ")[0]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs border border-line rounded-lg px-3 py-2 shadow-xs z-10 pointer-events-none">
              <div className="text-xs font-extrabold text-navy-900">
                📍 Centered: {customCenter ? customCenter.name : `Brgy. ${centerBarangay}`}
              </div>
              <div className="text-[11px] text-ink-500">
                Showing <strong>{nearbyCases.length}</strong> verified case(s){" "}
                {radiusKm > 0 ? `within ${radiusKm} km` : "across Cebu City"}
              </div>
            </div>

            {activePin && (
              <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-xs bg-white/95 backdrop-blur-md border border-line rounded-xl p-3.5 shadow-lg z-20 text-xs">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                      activePin.type === "sighting"
                        ? "bg-teal-100 text-teal-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {activePin.type === "sighting" ? "Found / Sighting" : "Missing Person"}
                  </span>
                  <span className="font-mono font-bold text-brand-600">
                    {activePin.distanceKm} km away
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  {activePin.photoUrl && (
                    <img
                      src={activePin.photoUrl}
                      alt={activePin.name}
                      className="w-12 h-12 rounded-md object-cover border border-line shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-navy-900 truncate">
                      {activePin.name} {activePin.age ? `(${activePin.age})` : ""}
                    </div>
                    <div className="text-ink-500 mt-0.5">{activePin.location}</div>
                  </div>
                </div>
                <div className="text-ink-400 mt-1.5 line-clamp-2">{activePin.description}</div>
                <div className="mt-2.5 pt-2 border-t border-line flex items-center justify-between gap-2">
                  <Link
                    href={`/case-status?id=${activePin.id}`}
                    className="font-bold text-brand-600 hover:underline"
                  >
                    View Case Details →
                  </Link>
                  {activePinMatch ? (
                    <Link
                      href={`/match-alert?id=${activePinMatch.id}`}
                      className="font-bold text-[#0E8FA3] hover:underline"
                    >
                      AI Match ({activePinMatch.confidence}%)
                    </Link>
                  ) : (
                    <Link
                      href="/report-found"
                      className="font-bold text-[#0E8FA3] hover:underline"
                    >
                      Report Sighting
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-ink-500">
              Verified Cases ({nearbyCases.length})
            </div>
            {nearbyCases.length === 0 ? (
              <Card className="p-6 text-center text-xs text-ink-500 space-y-2">
                <div>
                  No verified active cases found{" "}
                  {radiusKm > 0 ? `within ${radiusKm} km of Brgy. ${centerBarangay}` : "right now"}.
                </div>
                <div className="text-[11px] text-ink-400">
                  Submitted reports appear on the public map once verified by barangay officials.
                </div>
              </Card>
            ) : (
              nearbyCases.map((c) => {
                const isPendingMine = c.status !== "verified" && c.status !== "forwarded";
                return (
                  <Card
                    key={c.id}
                    onClick={() => handleSelectCard(c)}
                    className={`p-3.5 cursor-pointer transition-all ${
                      activePin?.id === c.id
                        ? "border-brand-600 ring-2 ring-brand-100"
                        : "hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-xs text-navy-900">
                          {c.name} {c.age ? `· ${c.age}` : ""}
                        </div>
                        <div className="text-[11px] text-ink-400 mt-0.5">{c.location}</div>
                        {isPendingMine && (
                          <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Pending Verification (Your Report)
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 shrink-0">
                        {c.distanceKm} km
                      </span>
                    </div>
                    <div className="text-[11px] text-ink-600 mt-2 pt-2 border-t border-dashed border-line line-clamp-2">
                      {c.description || "No clothing description provided."}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
