// Cebu City Police Office (CCPO) police stations.
// `label` ("Station N – Street") is the identifier stored on users/{uid}.station and is
// what officer accounts and station-scoped queries match on.

export const CCPO_STATIONS = [
  { number: 1, cluster: "Urban & Central", area: "Parian", street: "Sikatuna St" },
  { number: 2, cluster: "Urban & Central", area: "Abellana", street: "Osmeña Blvd" },
  { number: 3, cluster: "Coastal & Waterfront", area: "Waterfront Pier", street: "Salinas Drive", address: "Pier 1 area / Salinas Drive" },
  { number: 4, cluster: "Northern & Southern Districts", area: "Mabolo", street: "Mabolo" },
  { number: 5, cluster: "Urban & Central", area: "Carbon", street: "M.C. Briones St" },
  { number: 6, cluster: "Coastal & Waterfront", area: "Pasil / Sawang Calero", street: "Spolarium St" },
  { number: 7, cluster: "Northern & Southern Districts", area: "Inayawan", street: "I. Tabura St" },
  { number: 8, cluster: "Northern & Southern Districts", area: "Talamban", street: "Talamban Rd" },
  { number: 9, cluster: "Urban & Central", area: "Guadalupe", street: "V. Rama Ave", address: "1112 V. Rama Ave" },
  { number: 10, cluster: "Northern & Southern Districts", area: "Labangon / Punta Princesa", street: "Tres de Abril St" },
  { number: 11, cluster: "Northern & Southern Districts", area: "Mambaling", street: "Maria Gochan St" },
  { number: 12, cluster: "Mountain Barangays", area: "Malubog", street: "Langub-Sirao Rd" },
  { number: 13, cluster: "Mountain Barangays", area: "Adlaon", street: "Sitio Kang-atis" },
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
