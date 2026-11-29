"use client";

import { useState } from "react";
import {
  BARANGAY_CENTROIDS,
  CEBU_CITY_CENTER,
  getBarangayCoords,
  inferBarangay,
} from "@/lib/geo";
import { projectToCebuMap, unprojectFromCebuMap } from "@/lib/mapStyle";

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

  const [pin, setPin] = useState(initialCoords);
  const [gpsStatus, setGpsStatus] = useState("");

  function applyCoords(lat, lng, explicitBrgy = null) {
    const roundedLat = Math.round(lat * 10000) / 10000;
    const roundedLng = Math.round(lng * 10000) / 10000;
    setPin({ latitude: roundedLat, longitude: roundedLng });

    const inferred =
      explicitBrgy ||
      inferBarangay({ latitude: roundedLat, longitude: roundedLng });
    const brgyName = inferred !== "Unassigned" ? inferred : barangay || "";
    if (onSelectLocation) {
      onSelectLocation({
        latitude: roundedLat,
        longitude: roundedLng,
        barangay: brgyName,
        locationText: brgyName
          ? `Brgy. ${brgyName}, Cebu City (${roundedLat.toFixed(4)}° N, ${roundedLng.toFixed(4)}° E)`
          : `Cebu City (${roundedLat.toFixed(4)}° N, ${roundedLng.toFixed(4)}° E)`,
      });
    }
  }

  function handleMapClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const coords = unprojectFromCebuMap(relX, relY);
    applyCoords(coords.latitude, coords.longitude);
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
        applyCoords(pos.coords.latitude, pos.coords.longitude);
        setTimeout(() => setGpsStatus(""), 3000);
      },
      () => {
        setGpsStatus("Could not read device GPS — click on the map or pick a barangay below.");
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  const pinPos = projectToCebuMap(pin.latitude, pin.longitude);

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

      <div
        onClick={handleMapClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleMapClick(e);
        }}
        className="relative aspect-square max-h-72 w-full rounded-lg overflow-hidden border border-slate-300 bg-[#E4ECF5] cursor-crosshair select-none"
      >
        <img
          src="/cebu-city-map.png"
          alt="Cebu City street map"
          className="w-full h-full object-cover"
        />

        <div
          style={{ left: `${pinPos.x}%`, top: `${pinPos.y}%` }}
          className="absolute -translate-x-1/2 -translate-y-full z-20 pointer-events-none transition-all duration-150"
        >
          <div className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold shadow-md whitespace-nowrap mb-0.5">
            📍 Pinned ({pin.latitude.toFixed(4)}, {pin.longitude.toFixed(4)})
          </div>
          <div className="w-3.5 h-3.5 rounded-full bg-rose-600 border-2 border-white mx-auto shadow-md" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400 mr-1">
          Quick Pin:
        </span>
        {BARANGAY_CENTROIDS.slice(0, 8).map((b) => (
          <button
            key={b.name}
            type="button"
            onClick={() => applyCoords(b.latitude, b.longitude, b.name)}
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
          ✓ Cebu City Map Ready
        </span>
      </div>
    </div>
  );
}
