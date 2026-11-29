export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export const CEBU_MAP_EXTENT = {
  xmin: 13785139.3124825,
  ymin: 1148291.4011545177,
  xmax: 13798717.311182756,
  ymax: 1161869.399854773,
};

const EARTH_RADIUS = 6378137;

export function projectToCebuMap(lat, lng) {
  const mx = ((Number(lng) * Math.PI) / 180) * EARTH_RADIUS;
  const my =
    Math.log(Math.tan(Math.PI / 4 + ((Number(lat) * Math.PI) / 180) / 2)) *
    EARTH_RADIUS;
  const x = ((mx - CEBU_MAP_EXTENT.xmin) / (CEBU_MAP_EXTENT.xmax - CEBU_MAP_EXTENT.xmin)) * 100;
  const y = ((CEBU_MAP_EXTENT.ymax - my) / (CEBU_MAP_EXTENT.ymax - CEBU_MAP_EXTENT.ymin)) * 100;
  return {
    x: Math.max(3, Math.min(97, x)),
    y: Math.max(3, Math.min(97, y)),
  };
}

export function unprojectFromCebuMap(relX, relY) {
  const mx =
    CEBU_MAP_EXTENT.xmin + relX * (CEBU_MAP_EXTENT.xmax - CEBU_MAP_EXTENT.xmin);
  const my =
    CEBU_MAP_EXTENT.ymax - relY * (CEBU_MAP_EXTENT.ymax - CEBU_MAP_EXTENT.ymin);
  const lng = ((mx / EARTH_RADIUS) * 180) / Math.PI;
  const lat =
    ((2 * Math.atan(Math.exp(my / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI;
  return {
    latitude: Math.round(lat * 10000) / 10000,
    longitude: Math.round(lng * 10000) / 10000,
  };
}

export function createOsmRasterStyle() {
  return OPENFREEMAP_LIBERTY_STYLE;
}
