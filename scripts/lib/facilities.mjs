// Schools, health facilities and amenities per city/municipality for the home page map.
// Schools and amenities are counted from BetterGov's OpenStreetMap vector tiles (the archive the area
// reports read). Health facilities come from BetterGov's critical-facilities set (UP WebGIS, which
// lists about 20,000 hospitals, rural health units and barangay health stations), because OSM maps
// fewer than half of them.
//
// Every z12 tile over the Philippines is read once; each mapped place is reduced to one point and
// assigned to the city or municipality whose boundary contains it. The categories match the report:
// a school campus counts once (amenity=school/kindergarten/college/university, not every building).
//
// OpenStreetMap is thorough in cities and patchy in rural towns, so these are counts of what is
// mapped, not of what exists. The app says so wherever they are shown.

export const Z = 12;
export const PH_BBOX = [116.9, 4.5, 126.7, 21.2]; // west, south, east, north

export const KINDS = ['schools', 'health', 'amenities', 'hospitals'];

/** Which count an OSM feature adds to, or null. Mirrors groupOf in src/lib/osm.ts. */
export function kindOf(layer, t) {
  const am = t.amenity, sh = t.shop;
  if (layer === 'education_facilities') return /^(school|kindergarten|college|university)$/.test(am ?? '') ? 'schools' : null;
  if (layer === 'health_facilities') {
    // Hospitals and clinics are counted from the critical-facilities set instead (healthKinds).
    return am === 'pharmacy' || t.healthcare === 'pharmacy' ? 'amenities' : null;
  }
  if (layer === 'financial_services') return am === 'bank' ? 'amenities' : null;
  if (layer === 'points_of_interest') {
    if (am === 'marketplace' || sh === 'supermarket' || sh === 'mall' || sh === 'department_store') return 'amenities';
    if (am === 'police' || am === 'fire_station') return 'amenities';
    return null;
  }
  return null;
}

const n = 2 ** Z;
export const tileX = (lon) => Math.floor(((lon + 180) / 360) * n);
export const tileY = (lat) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n); };
export const tileBounds = (x, y) => {
  const lon = (i) => (i / n) * 360 - 180;
  const lat = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
};

/** Tile-space point list -> one lon/lat point: the point itself, or the mean of a shape's vertices. */
export function anchor(rings, x, y, extent) {
  const pts = rings.flat();
  if (!pts.length) return null;
  const px = pts.reduce((s, p) => s + p.x, 0) / pts.length, py = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const lon = ((x + px / extent) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI;
  return [lon, lat];
}

// ---- point in polygon -----------------------------------------------------------------------

const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const inGeometry = (p, g) => polysOf(g).some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h)));

function bboxOf(g) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of polysOf(g)) for (const [x, y] of poly[0]) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  return b;
}

/** areas: [{ psgc, geometry }]. Returns p -> psgc or null, with a coarse grid index. */
export function locator(areas) {
  const CELL = 0.25;
  const grid = new Map();
  const items = areas.map((a) => ({ ...a, bbox: bboxOf(a.geometry) }));
  for (const it of items) {
    const [w, s, e, nn] = it.bbox;
    for (let i = Math.floor(w / CELL); i <= Math.floor(e / CELL); i++)
      for (let j = Math.floor(s / CELL); j <= Math.floor(nn / CELL); j++) {
        const k = `${i},${j}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(it);
      }
  }
  return (p) => {
    const cands = grid.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`) ?? [];
    for (const it of cands) {
      const [w, s, e, nn] = it.bbox;
      if (p[0] < w || p[0] > e || p[1] < s || p[1] > nn) continue;
      if (inGeometry(p, it.geometry)) return it.psgc;
    }
    return null;
  };
}

// ---- counting ---------------------------------------------------------------------------------

/**
 * tiles: async iterable of { x, y, layers: { name: [{ id, tags, rings, extent }] } }.
 * locate: p -> psgc | null. Returns { counts: { psgc: [schools, health, amenities] }, outside, seen }.
 */
export async function countFacilities(tiles, locate) {
  const seen = new Set();
  const counts = {};
  let outside = 0;
  for await (const t of tiles) {
    for (const [layer, feats] of Object.entries(t.layers)) {
      for (const f of feats) {
        const kind = kindOf(layer, f.tags);
        if (!kind) continue;
        // One OSM object can sit in two layers and on both sides of a tile edge.
        const id = String(f.tags.id ?? f.id ?? '');
        const key = `${kind}:${id}`;
        if (id && seen.has(key)) continue;
        if (id) seen.add(key);
        const p = anchor(f.rings, t.x, t.y, f.extent);
        if (!p) continue;
        const psgc = locate(p);
        if (!psgc) { outside++; continue; }
        (counts[psgc] ??= KINDS.map(() => 0))[KINDS.indexOf(kind)]++;
      }
    }
  }
  return { counts, outside, seen: seen.size };
}

/** Class breaks: the 20/40/60/80th percentiles of the non-zero rates, rounded to readable steps. */
const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
const ladder = (m) => STEPS.map((x) => x * m);
export function breaks(values) {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (v.length < 10) return null;
  const all = [-3, -2, -1, 0, 1, 2, 3, 4].flatMap((e) => ladder(10 ** e)).map((x) => Number(x.toPrecision(3)));
  const out = [];
  for (const q of [0.2, 0.4, 0.6, 0.8]) {
    const target = v[Math.floor(q * (v.length - 1))];
    let i = all.reduce((best, x, j) => (Math.abs(Math.log(x / target)) < Math.abs(Math.log(all[best] / target)) ? j : best), 0);
    while (out.length && all[i] <= out[out.length - 1]) i++;
    out.push(all[i]);
  }
  return out;
}

// ---- health facilities (critical-facilities) ---------------------------------------------------

const HOSPITAL = /\b(hospital|medical cent(er|re)|infirmary|medical city)\b/i;

/** A critical-facilities record -> the counts it adds to. Every health facility counts as health; named hospitals also count as hospitals. */
export function healthKinds(r) {
  if (r?.type !== 'hospital' || r.geometry?.type !== 'Point') return [];
  return HOSPITAL.test(r.name ?? '') ? ['health', 'hospitals'] : ['health'];
}

/** Adds critical-facilities health records into counts (from countFacilities). Returns how many fell outside every boundary. */
export function countHealth(records, locate, counts) {
  let outside = 0;
  const seen = new Set();
  for (const r of records) {
    const kinds = healthKinds(r);
    if (!kinds.length) continue;
    const [lon, lat] = r.geometry.coordinates;
    const key = `${(r.name ?? '').toLowerCase()}@${lon.toFixed(5)},${lat.toFixed(5)}`;
    if (seen.has(key)) continue; // the same facility listed twice
    seen.add(key);
    const psgc = locate([lon, lat]);
    if (!psgc) { outside++; continue; }
    const c = (counts[psgc] ??= KINDS.map(() => 0));
    for (const k of kinds) c[KINDS.indexOf(k)]++;
  }
  return outside;
}
