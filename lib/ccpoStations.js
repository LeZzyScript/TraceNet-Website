// Cebu City Police Office (CCPO) police stations.
// `label` ("Station N – Street") is the identifier stored on users/{uid}.station and is
// what officer accounts and station-scoped queries match on.

import { BARANGAY_CENTROIDS, haversineKm } from "./geo.js";

// `anchors` = barangays the station is named after / sits in. Every other barangay is
// routed to the nearest anchor (see stationForBarangay). Put official CCPO jurisdiction
// assignments in BARANGAY_STATION_OVERRIDES below — they always win.
export const CCPO_STATIONS = [
  { number: 1, cluster: "Urban & Central", area: "Parian", street: "Sikatuna St", anchors: ["Pari-an"] },
  { number: 2, cluster: "Urban & Central", area: "Abellana", street: "Osmeña Blvd", anchors: ["Capitol Site"] },
  { number: 3, cluster: "Coastal & Waterfront", area: "Waterfront Pier", street: "Salinas Drive", address: "Pier 1 area / Salinas Drive", anchors: ["Tinago"] },
  { number: 4, cluster: "Northern & Southern Districts", area: "Mabolo", street: "Mabolo", anchors: ["Mabolo"] },
  { number: 5, cluster: "Urban & Central", area: "Carbon", street: "M.C. Briones St", anchors: ["Ermita"] },
  { number: 6, cluster: "Coastal & Waterfront", area: "Pasil / Sawang Calero", street: "Spolarium St", anchors: ["Pasil", "Sawang Calero"] },
  { number: 7, cluster: "Northern & Southern Districts", area: "Inayawan", street: "I. Tabura St", anchors: ["Inayawan"] },
  { number: 8, cluster: "Northern & Southern Districts", area: "Talamban", street: "Talamban Rd", anchors: ["Talamban"] },
  { number: 9, cluster: "Urban & Central", area: "Guadalupe", street: "V. Rama Ave", address: "1112 V. Rama Ave", anchors: ["Guadalupe"] },
  { number: 10, cluster: "Northern & Southern Districts", area: "Labangon / Punta Princesa", street: "Tres de Abril St", anchors: ["Labangon", "Punta Princesa"] },
  { number: 11, cluster: "Northern & Southern Districts", area: "Mambaling", street: "Maria Gochan St", anchors: ["Mambaling"] },
  { number: 12, cluster: "Mountain Barangays", area: "Malubog", street: "Langub-Sirao Rd", anchors: ["Malubog"] },
  { number: 13, cluster: "Mountain Barangays", area: "Adlaon", street: "Sitio Kang-atis", anchors: ["Adlaon"] },
].map((s) => ({
  ...s,
  address: s.address || s.street,
  short: `Station ${s.number}`,
  label: `Station ${s.number} – ${s.street}`,
  username: `station${s.number}.admin`,
}));

/**
 * Split a stored station string into display parts so long names render neatly:
 * { short: "Station 1", street: "Sikatuna St", area: "Parian", label: "Station 1 – Sikatuna St" }.
 * Unknown strings are returned as-is in `short` with no street.
 */
export function formatStation(value, fallback = "CCPO Headquarters") {
  const raw = String(value || "").trim();
  if (!raw) return { short: fallback, street: "", area: "", label: fallback, number: null };

  const num = raw.match(/station\s*(\d{1,2})/i);
  const known = num ? CCPO_STATIONS.find((s) => s.number === Number(num[1])) : null;
  if (known) {
    return { short: known.short, street: known.street, area: known.area, label: known.label, number: known.number };
  }
  const [head, ...rest] = raw.split(/\s+[–-]\s+/);
  return { short: head, street: rest.join(" – "), area: "", label: raw, number: null };
}

/**
 * Official barangay -> station assignments (barangay name -> station number).
 * Fill these in from the CCPO jurisdiction list; anything listed here overrides the
 * nearest-station estimate. Example: { "Lahug": 4, "Apas": 4 }
 */
export const BARANGAY_STATION_OVERRIDES = {};

const centroidOf = (name) =>
  BARANGAY_CENTROIDS.find((b) => b.name.toLowerCase() === String(name || "").trim().toLowerCase()) || null;

const normalizeBrgy = (name) =>
  String(name || "")
    .replace(/^brgy\.?\s*/i, "")
    .replace(/^barangay\s*/i, "")
    .trim();

/**
 * The CCPO station responsible for a barangay (where the missing person was last seen).
 * Returns { station, source: "override" | "anchor" | "nearest" } or null if unknown.
 */
export function stationForBarangay(barangay) {
  const name = normalizeBrgy(barangay);
  if (!name) return null;
  const lower = name.toLowerCase();

  const overrideKey = Object.keys(BARANGAY_STATION_OVERRIDES).find((k) => k.toLowerCase() === lower);
  if (overrideKey) {
    const station = CCPO_STATIONS.find((s) => s.number === BARANGAY_STATION_OVERRIDES[overrideKey]);
    if (station) return { station, source: "override" };
  }

  const anchored = CCPO_STATIONS.find((s) => s.anchors.some((a) => a.toLowerCase() === lower));
  if (anchored) return { station: anchored, source: "anchor" };

  const here = centroidOf(name);
  if (!here) return null;
  let best = null;
  for (const s of CCPO_STATIONS) {
    for (const a of s.anchors) {
      const c = centroidOf(a);
      if (!c) continue;
      const d = haversineKm(here.latitude, here.longitude, c.latitude, c.longitude);
      if (!best || d < best.d) best = { station: s, d };
    }
  }
  return best ? { station: best.station, source: "nearest" } : null;
}

/**
 * Whether a report belongs to the given station (a users/{uid}.station value).
 * Checks explicit `assignedStationNumber` / `assignedStation` first, then falls back
 * to barangay jurisdiction via `stationForBarangay` when `includeJurisdiction` is true.
 * Accounts without a recognisable station (e.g. HQ) see every station's cases.
 */
export function isReportForStation(report = {}, stationValue = "", { includeJurisdiction = false } = {}) {
  const mine = formatStation(stationValue).number;
  if (mine == null) return true;
  if (report.assignedStationNumber != null) return Number(report.assignedStationNumber) === mine;
  if (report.assignedStation) return formatStation(report.assignedStation).number === mine;
  if (includeJurisdiction) {
    const routed = stationForBarangay(report.barangay || report.location || "");
    if (routed?.station?.number != null) return routed.station.number === mine;
  }
  return false;
}
