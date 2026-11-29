export const OPENFREEMAP_FIORD_STYLE = "https://tiles.openfreemap.org/styles/fiord";

export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export async function loadMapLibre() {
  const mod = await import("maplibre-gl");
  return mod.default || mod;
}
