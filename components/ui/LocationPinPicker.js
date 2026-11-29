"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  BARANGAY_CENTROIDS,
  CEBU_CITY_CENTER,
  getBarangayCoords,
  inferBarangay,
} from "@/lib/geo";
import {
  OPENFREEMAP_LIBERTY_STYLE,
  projectToCebuMap,
  unprojectFromCebuMap,
} from "@/lib/mapStyle";

export default function LocationPinPicker({
  latitude,
  longitude,
  barangay = "Central",
  onSelectLocation,
}) {
  const initialCoords =
    typeof latitude === "number" && typeof longitude === "number"
      ? { latitude, longitude }
      : getBarangayCoords(barangay) || CEBU_CITY_CENTER;

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onSelectRef = useRef(onSelectLocation);
  const barangayRef = useRef(barangay);

  const [pin, setPin] = useState(initialCoords);
  const [gpsStatus, setGpsStatus] = useState("");
  const [mapMode, setMapMode] = useState("loading");

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  useEffect(() => {
    barangayRef.current = barangay;
  }, [barangay]);

  function applyCoords(lat, lng, explicitBrgy = null, shouldFly = false) {
    const roundedLat = Math.round(lat * 10000) / 10000;
    const roundedLng = Math.round(lng * 10000) / 10000;
    setPin({ latitude: roundedLat, longitude: roundedLng });

    if (markerRef.current) {
      markerRef.current.setLngLat([roundedLng, roundedLat]);
    }
    if (shouldFly && mapRef.current) {
      mapRef.current.flyTo({ center: [roundedLng, roundedLat], zoom: 14.5, duration: 700 });
    }

    const inferred =
      explicitBrgy ||
      inferBarangay({ latitude: roundedLat, longitude: roundedLng });
    const brgyName = inferred !== "Unassigned" ? inferred : barangayRef.current || "";
    if (onSelectRef.current) {
      onSelectRef.current({
        latitude: roundedLat,
        longitude: roundedLng,
        barangay: brgyName,
        locationText: brgyName
          ? `Brgy. ${brgyName}, Cebu City (${roundedLat.toFixed(4)}° N, ${roundedLng.toFixed(4)}° E)`
          : `Cebu City (${roundedLat.toFixed(4)}° N, ${roundedLng.toFixed(4)}° E)`,
      });
    }
  }

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!cancelled && !settled) {
        setMapMode("static");
      }
    }, 3500);

    async function initMap() {
      if (!containerRef.current) return;
      try {
        const maplibregl = (await import("maplibre-gl")).default;
        if (cancelled || !containerRef.current) return;

        const map = new maplibregl.Map({
          container: containerRef.current,
          style: OPENFREEMAP_LIBERTY_STYLE,
          center: [initialCoords.longitude, initialCoords.latitude],
          zoom: 13,
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        const marker = new maplibregl.Marker({ color: "#E11D48", draggable: true })
          .setLngLat([initialCoords.longitude, initialCoords.latitude])
          .addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          applyCoords(pos.lat, pos.lng, null, false);
        });

        map.on("click", (e) => {
          applyCoords(e.lngLat.lat, e.lngLat.lng, null, false);
        });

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
        markerRef.current = marker;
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
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  function handleStaticClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const coords = unprojectFromCebuMap(relX, relY);
    applyCoords(coords.latitude, coords.longitude, null, false);
  }

  function handleUseGps() {
    if (!navigator.geolocation) {
      setGpsStatus("Geolocation is not supported by this browser.");
      return;
    }
    setGpsStatus("Detecting GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus("GPS pin locked!");
        applyCoords(pos.coords.latitude, pos.coords.longitude, null, true);
        setTimeout(() => setGpsStatus(""), 3000);
      },
      () => {
        setGpsStatus("Could not read device GPS — click on the map or pick a barangay below.");
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  const staticPos = projectToCebuMap(pin.latitude, pin.longitude);

  return (
    <div className="rounded-lg border border-line bg-slate-50/80 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-navy-900 flex items-center gap-1.5">
            <span>🗺️</span> Pin Exact Location on Cebu City Map
          </div>
          <div className="text-[11px] text-ink-400">
            Click anywhere on the Cebu City map or pick a barangay to drop a GPS pin
          </div>
        </div>
        <button
          type="button"
          onClick={handleUseGps}
          className="px-2.5 py-1.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
        >
          📍 Use Device GPS
        </button>
      </div>

      {gpsStatus && (
        <div className="text-[11px] font-semibold text-brand-600 bg-brand-50 px-2.5 py-1.5 rounded border border-brand-200">
          {gpsStatus}
        </div>
      )}

      <div className="relative h-64 w-full rounded-lg overflow-hidden border border-slate-300 bg-[#E4ECF5]">
        <div
          ref={containerRef}
          className={`w-full h-full ${mapMode === "static" ? "hidden" : ""}`}
        />

        {mapMode !== "maplibre" && (
          <div
            onClick={handleStaticClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleStaticClick(e);
            }}
            className="absolute inset-0 cursor-crosshair select-none"
          >
            <img
              src="/cebu-city-map.png"
              alt="Cebu City street map"
              className="w-full h-full object-cover"
            />
            <div
              style={{ left: `${staticPos.x}%`, top: `${staticPos.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-full z-20 pointer-events-none transition-all duration-150"
            >
              <div className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold shadow-md whitespace-nowrap mb-0.5">
                📍 Pinned ({pin.latitude.toFixed(4)}, {pin.longitude.toFixed(4)})
              </div>
              <div className="w-3.5 h-3.5 rounded-full bg-rose-600 border-2 border-white mx-auto shadow-md" />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400 mr-1">
          Quick Pin:
        </span>
        {BARANGAY_CENTROIDS.slice(0, 8).map((b) => (
          <button
            key={b.name}
            type="button"
            onClick={() => applyCoords(b.latitude, b.longitude, b.name, true)}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white border border-line text-ink-700 hover:border-brand-600 hover:text-brand-600 transition-colors cursor-pointer"
          >
            {b.name}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between text-[11px] text-ink-500 pt-1 border-t border-slate-200/80 font-mono">
        <span>
          Coordinates: {pin.latitude.toFixed(4)}° N, {pin.longitude.toFixed(4)}° E
        </span>
        <span className="text-emerald-700 font-sans font-bold">
          ✓ {mapMode === "maplibre" ? "MapLibre GL Active" : "Cebu City Map Ready"}
        </span>
      </div>
    </div>
  );
}
