"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  CEBU_CITY_CENTER,
  getBarangayCoords,
  inferBarangay,
} from "@/lib/geo";
import { loadMapLibre, OPENFREEMAP_LIBERTY_STYLE } from "@/lib/mapStyle";

export default function LocationPinPicker({
  latitude,
  longitude,
  barangay = "",
  onSelectLocation,
}) {
  const resolvedInitial =
    getBarangayCoords(barangay) ||
    (typeof latitude === "number" && typeof longitude === "number"
      ? { latitude, longitude }
      : CEBU_CITY_CENTER);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onSelectRef = useRef(onSelectLocation);
  const barangayRef = useRef(barangay);
  const latestCoordsRef = useRef({
    latitude: Math.round(resolvedInitial.latitude * 10000) / 10000,
    longitude: Math.round(resolvedInitial.longitude * 10000) / 10000,
  });

  const [pin, setPin] = useState(latestCoordsRef.current);
  const [gpsStatus, setGpsStatus] = useState("");
  const [mapState, setMapState] = useState("loading");

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  useEffect(() => {
    barangayRef.current = barangay;
  }, [barangay]);

  // Sync map marker & fly to central barangay coordinates whenever parent updates latitude/longitude
  useEffect(() => {
    if (typeof latitude !== "number" || typeof longitude !== "number") return;
    const roundedLat = Math.round(latitude * 10000) / 10000;
    const roundedLng = Math.round(longitude * 10000) / 10000;
    const prev = latestCoordsRef.current;
    if (
      Math.abs(prev.latitude - roundedLat) < 0.00005 &&
      Math.abs(prev.longitude - roundedLng) < 0.00005
    ) {
      return;
    }

    latestCoordsRef.current = { latitude: roundedLat, longitude: roundedLng };
    setPin({ latitude: roundedLat, longitude: roundedLng });

    if (markerRef.current) {
      markerRef.current.setLngLat([roundedLng, roundedLat]);
    }
    if (mapRef.current) {
      mapRef.current.flyTo({
        center: [roundedLng, roundedLat],
        zoom: 15,
        duration: 800,
      });
    }
  }, [latitude, longitude]);

  function applyCoords(lat, lng, explicitBrgy = null, shouldFly = false, source = "pin") {
    const roundedLat = Math.round(lat * 10000) / 10000;
    const roundedLng = Math.round(lng * 10000) / 10000;
    latestCoordsRef.current = { latitude: roundedLat, longitude: roundedLng };
    setPin({ latitude: roundedLat, longitude: roundedLng });

    if (markerRef.current) {
      markerRef.current.setLngLat([roundedLng, roundedLat]);
    }
    if (shouldFly && mapRef.current) {
      mapRef.current.flyTo({ center: [roundedLng, roundedLat], zoom: 15, duration: 800 });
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
        source,
        locationText: brgyName
          ? `Brgy. ${brgyName}, Cebu City`
          : `Cebu City (${roundedLat.toFixed(4)}° N, ${roundedLng.toFixed(4)}° E)`,
      });
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current) return;
      try {
        const maplibregl = await loadMapLibre();
        if (cancelled || !containerRef.current || !maplibregl?.Map) return;

        const start = latestCoordsRef.current;
        const map = new maplibregl.Map({
          container: containerRef.current,
          style: OPENFREEMAP_LIBERTY_STYLE,
          center: [start.longitude, start.latitude],
          zoom: 13.5,
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        const marker = new maplibregl.Marker({ color: "#E11D48", draggable: true })
          .setLngLat([start.longitude, start.latitude])
          .addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          applyCoords(pos.lat, pos.lng, null, false, "pin");
        });

        map.on("click", (e) => {
          applyCoords(e.lngLat.lat, e.lngLat.lng, null, false, "pin");
        });

        map.on("load", () => {
          if (cancelled) return;
          setMapState("ready");
          const current = latestCoordsRef.current;
          marker.setLngLat([current.longitude, current.latitude]);
          map.jumpTo({ center: [current.longitude, current.latitude] });
        });

        map.on("error", () => {
          if (!cancelled) setMapState((prev) => (prev === "ready" ? prev : "error"));
        });

        mapRef.current = map;
        markerRef.current = marker;
      } catch {
        if (!cancelled) setMapState("error");
      }
    }

    initMap();

    return () => {
      cancelled = true;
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

  function handleUseGps() {
    if (!navigator.geolocation) {
      setGpsStatus("Geolocation is not supported by this browser.");
      return;
    }
    setGpsStatus("Detecting GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus("GPS pin locked!");
        applyCoords(pos.coords.latitude, pos.coords.longitude, null, true, "gps");
        setTimeout(() => setGpsStatus(""), 3000);
      },
      () => {
        setGpsStatus("Could not read device GPS — autofill a barangay above or drag the pin on the map.");
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  return (
    <div className="rounded-lg border border-line bg-slate-50/80 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-navy-900 flex items-center gap-1.5">
            <span>🗺️</span> Pin Exact Location on Cebu City Map
          </div>
          <div className="text-[11px] text-ink-400">
            Selecting a barangay above pins its center — drag the red pin or use GPS to fine-tune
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
        <div ref={containerRef} className="w-full h-full" />
        {mapState === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100/80 text-xs font-semibold text-ink-500 pointer-events-none">
            Loading MapLibre map...
          </div>
        )}
        {mapState === "error" && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-xs text-ink-600 px-4 text-center">
            MapLibre WebGL could not initialize — autofill a barangay above or use Device GPS.
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[11px] text-ink-500 pt-1 border-t border-slate-200/80 font-mono">
        <span>
          {barangay ? `Brgy. ${barangay} · ` : ""}
          {pin.latitude.toFixed(4)}° N, {pin.longitude.toFixed(4)}° E
        </span>
        <span className="text-emerald-700 font-sans font-bold">
          ✓ MapLibre GL · GPS Ready
        </span>
      </div>
    </div>
  );
}
