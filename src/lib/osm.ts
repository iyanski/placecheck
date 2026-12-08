// Amenities, schools, transport and noise sources around a point, from BetterGov's OpenStreetMap
// vector tiles (HOT exports, 12 layers) on Hugging Face. We read the z12 tiles covering the search
// radius with HTTP range requests; no Overpass, so no shared-server queueing or rate limits.
import { PMTiles } from 'pmtiles';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { cached } from './http';
import { distanceToGeometry, haversine, type LngLat } from './geo';

export const OSM_TILES = 'https://huggingface.co/datasets/bettergovph/ph-osm-pmtiles/resolve/main/ph_osm.pmtiles';
const Z = 12; // max zoom of the POI layers in this archive

export const RADIUS_M = 1000; // "walkable" radius for amenities and stops
const NOISE_RADIUS_M = 300;

export type Poi = LngLat & { id: string; name?: string; tags: Record<string, string>; distance: number; group: PoiGroup };
export type PoiGroup =
  | 'school' | 'college' | 'health' | 'pharmacy' | 'market' | 'supermarket' | 'mall' | 'bank'
  | 'worship' | 'police' | 'fire' | 'food'
  | 'rail' | 'bus' | 'ferry'
  | 'road_major' | 'airport' | 'nightlife';

type Tags = Record<string, string>;

export function groupOf(layer: string, t: Tags): PoiGroup | null {
  const am = t.amenity, sh = t.shop;
  switch (layer) {
    case 'education_facilities':
      // Only the campus (amenity=*) counts. building=school/university tags individual buildings, which
      // would count one campus many times (e.g. every Ateneo hall).
      if (am === 'college' || am === 'university') return 'college';
      if (am === 'school' || am === 'kindergarten') return 'school';
      return null;
    case 'health_facilities':
      if (am === 'pharmacy' || t.healthcare === 'pharmacy') return 'pharmacy';
      if (/^(hospital|clinic|doctors|health_post)$/.test(am ?? '') || /^(hospital|clinic|doctor|centre|birthing_centre)$/.test(t.healthcare ?? '')) return 'health';
      return null;
    case 'financial_services':
      return am === 'bank' ? 'bank' : null;
    case 'cultural_places':
      return am === 'place_of_worship' ? 'worship' : null;
    case 'railways':
      return t.railway === 'station' || t.railway === 'halt' ? 'rail' : null;
    case 'sea_ports':
      return am === 'ferry_terminal' ? 'ferry' : null;
    case 'airports':
      return t.aeroway === 'aerodrome' ? 'airport' : null;
    case 'roads':
      if (t.highway === 'bus_stop') return 'bus';
      if (/^(motorway|trunk|primary)$/.test(t.highway ?? '')) return 'road_major';
      return null;
    case 'points_of_interest':
      if (am === 'marketplace') return 'market';
      if (sh === 'supermarket') return 'supermarket';
      if (sh === 'mall' || sh === 'department_store') return 'mall';
      if (am === 'police') return 'police';
      if (am === 'fire_station') return 'fire';
      if (am === 'bus_station') return 'bus';
      if (am && /^(bar|nightclub|pub|karaoke_box)$/.test(am)) return 'nightlife';
      if (am && /^(restaurant|fast_food|cafe)$/.test(am)) return 'food';
      return null;
  }
  return null;
}

const archive = new PMTiles(OSM_TILES);

/** z12 tiles whose extent intersects a radius around p. */
export function tilesAround(p: LngLat, radiusM: number): [number, number][] {
  const dLat = radiusM / 110540, dLon = radiusM / (111320 * Math.cos((p.lat * Math.PI) / 180));
  const n = 2 ** Z;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const ty = (lat: number) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n); };
  const out: [number, number][] = [];
  for (let x = tx(p.lon - dLon); x <= tx(p.lon + dLon); x++)
    for (let y = ty(p.lat + dLat); y <= ty(p.lat - dLat); y++) out.push([x, y]);
  return out;
}

/** Tile-space geometry -> GeoJSON lon/lat geometry. */
function toLngLat(f: VectorTileFeature, x: number, y: number): GeoJSON.Geometry {
  const n = 2 ** Z, ext = f.extent;
  const conv = (pt: { x: number; y: number }) => {
    const lon = ((x + pt.x / ext) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + pt.y / ext)) / n))) * 180) / Math.PI;
    return [lon, lat];
  };
  const g = f.loadGeometry().map((ring) => ring.map(conv));
  if (f.type === 1) return { type: 'Point', coordinates: g[0][0] };
  if (f.type === 2) return { type: 'MultiLineString', coordinates: g };
  return { type: 'Polygon', coordinates: g };
}

function anchor(geom: GeoJSON.Geometry): LngLat {
  if (geom.type === 'Point') return { lon: geom.coordinates[0], lat: geom.coordinates[1] };
  const pts = geom.type === 'Polygon' || geom.type === 'MultiLineString' ? geom.coordinates.flat() : [];
  return { lon: pts.reduce((s, c) => s + c[0], 0) / pts.length, lat: pts.reduce((s, c) => s + c[1], 0) / pts.length };
}

function distanceTo(p: LngLat, geom: GeoJSON.Geometry): number {
  if (geom.type === 'Point') return haversine(p, anchor(geom));
  // Lines and outlines: distance to the nearest segment (a polygon you're inside reads as its edge distance).
  if (geom.type === 'MultiLineString' || geom.type === 'Polygon') return distanceToGeometry(p, { type: 'Polygon', coordinates: geom.coordinates });
  return Infinity;
}

const SKIP_LAYERS = new Set(['buildings', 'waterways', 'populated_places']);

/**
 * Decoded z12 tiles, shared by poisAround and healthAround so the wider health search doesn't fetch
 * the same tiles again (a city tile can be several MB). Keeps the most recent few.
 */
const tileCache = new Map<string, Promise<VectorTile | null>>();
const TILE_CACHE_MAX = 16;

function tileAt(x: number, y: number): Promise<VectorTile | null> {
  const key = `${x}/${y}`;
  let p = tileCache.get(key);
  if (p) { tileCache.delete(key); tileCache.set(key, p); return p; } // most recently used last
  p = archive.getZxy(Z, x, y).then((res) => (res ? new VectorTile(new PbfReader(new Uint8Array(res.data))) : null));
  p.catch(() => tileCache.delete(key)); // don't keep failures
  tileCache.set(key, p);
  while (tileCache.size > TILE_CACHE_MAX) tileCache.delete(tileCache.keys().next().value!);
  return p;
}

/** Features near p, in tiles within radiusM, that keep(group, distance) accepts; nearest first, one per OSM object. */
async function collect(p: LngLat, radiusM: number, layers: (name: string) => boolean, keep: (g: PoiGroup, d: number) => boolean): Promise<Poi[]> {
  const seen = new Map<string, Poi>();
  await Promise.all(tilesAround(p, radiusM).map(async ([x, y]) => {
    const vt = await tileAt(x, y);
    if (!vt) return;
    for (const [layerName, layer] of Object.entries(vt.layers)) {
      if (!layers(layerName)) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const tags = f.properties as Tags;
        const group = groupOf(layerName, tags);
        if (!group) continue;
        const geom = toLngLat(f, x, y);
        const distance = distanceTo(p, geom);
        if (!keep(group, distance)) continue;
        // One OSM object can sit in several layers (a bank is also a POI) and on both sides of a tile edge.
        const id = String(tags.id ?? `${layerName}/${f.id}`);
        const prev = seen.get(id);
        if (prev && prev.distance <= distance) continue;
        seen.set(id, { id, ...anchor(geom), name: tags.name, tags, group, distance });
      }
    }
  }));
  return [...seen.values()].sort((a, b) => a.distance - b.distance);
}

export async function poisAround(p: LngLat): Promise<Poi[]> {
  const key = `osm:${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  return cached(key, () => collect(p, RADIUS_M, (l) => !SKIP_LAYERS.has(l), (group, distance) =>
    distance <= (group === 'road_major' || group === 'nightlife' ? NOISE_RADIUS_M : group === 'airport' ? Infinity : RADIUS_M)));
}

/** Hospitals and clinics mapped in OpenStreetMap within radiusM (wider than the walking radius: people travel further for care). */
export async function healthAround(p: LngLat, radiusM: number): Promise<Poi[]> {
  const key = `osm-health:${radiusM}:${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  return cached(key, () => collect(p, radiusM, (l) => l === 'health_facilities', (group, distance) => group === 'health' && distance <= radiusM));
}

// ---- Derived summaries ----------------------------------------------------------

export const by = (pois: Poi[], ...groups: PoiGroup[]) => pois.filter((x) => groups.includes(x.group));
export const nearest = (pois: Poi[], ...groups: PoiGroup[]) => by(pois, ...groups)[0];

/** A reason as an English template and its values, so the site can show it in any language. */
export type NoiseReason = { msg: string; vars: Record<string, string | number> };
export type NoiseEstimate = { score: number; band: 'Quiet' | 'Moderate' | 'Busy' | 'Loud'; reasons: string[]; why: NoiseReason[] };

const fillIn = ({ msg, vars }: NoiseReason) => msg.replace(/\{(\w+)\}/g, (m, k: string) => String(vars[k] ?? m));

/**
 * GUESS: a heuristic, not a measurement. Points for proximity to the sources that dominate urban noise
 * in PH: major roads (distance to the mapped line), rail (stations as a proxy, since this tile set has
 * no rail lines), airports (distance to the aerodrome outline, only those inside the loaded tiles),
 * and nightlife clusters.
 */
export function noiseEstimate(pois: Poi[]): NoiseEstimate {
  let score = 0;
  const why: NoiseReason[] = [];
  const road = nearest(pois, 'road_major');
  if (road && road.distance <= NOISE_RADIUS_M) {
    score += road.distance < 75 ? 3 : road.distance < 150 ? 2 : 1;
    const vars = { name: road.name ?? '', kind: String(road.tags.highway), m: Math.round(road.distance) };
    why.push({ msg: road.name ? '{name} ({kind}) about {m} m away' : 'A major road ({kind}) about {m} m away', vars });
  }
  const rail = nearest(pois, 'rail');
  if (rail && rail.distance <= NOISE_RADIUS_M) {
    score += rail.distance < 150 ? 2 : 1;
    why.push({ msg: rail.name ? '{name} station about {m} m away' : 'A rail station about {m} m away', vars: { name: rail.name ?? '', m: Math.round(rail.distance) } });
  }
  const air = nearest(pois, 'airport');
  if (air && air.distance <= 5000) {
    score += air.distance < 2000 ? 3 : 1;
    why.push({ msg: air.name ? '{name} about {km} km away' : 'An airport about {km} km away', vars: { name: air.name ?? '', km: (air.distance / 1000).toFixed(1) } });
  }
  const night = by(pois, 'nightlife').filter((x) => x.distance <= NOISE_RADIUS_M);
  if (night.length >= 3) {
    score += 1;
    why.push({ msg: '{n} bars, clubs or karaoke venues within {m} m', vars: { n: night.length, m: NOISE_RADIUS_M } });
  }
  const band = score <= 1 ? 'Quiet' : score <= 3 ? 'Moderate' : score <= 5 ? 'Busy' : 'Loud';
  return { score, band, reasons: why.map(fillIn), why };
}

// ---- named roads, for the zonal value map's street view -----------------------------------------

export type NamedRoad = { id: string; name: string; highway: string; geometry: GeoJSON.MultiLineString };

/** z12 tiles covering a lon/lat box. */
export function tilesInBox([[w, s], [e, n]]: [[number, number], [number, number]]): [number, number][] {
  const k = 2 ** Z;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * k);
  const ty = (lat: number) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * k); };
  const out: [number, number][] = [];
  for (let x = tx(w); x <= tx(e); x++) for (let y = ty(n); y <= ty(s); y++) out.push([x, y]);
  return out;
}

/**
 * Every named road in the tiles covering a box (at most `maxTiles` of them, since a city tile can be
 * several MB). Pieces of one road split across tiles or OSM ways come back as separate entries.
 */
export async function namedRoadsIn(box: [[number, number], [number, number]], maxTiles = 9): Promise<NamedRoad[]> {
  const tiles = tilesInBox(box);
  if (tiles.length > maxTiles) return [];
  const out: NamedRoad[] = [];
  await Promise.all(tiles.map(async ([x, y]) => {
    const vt = await tileAt(x, y);
    const layer = vt?.layers.roads;
    if (!layer) return;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue;
      const tags = f.properties as Tags;
      if (!tags.name || !tags.highway || tags.highway === 'bus_stop') continue;
      out.push({ id: `${x}/${y}/${tags.id ?? f.id ?? i}`, name: String(tags.name), highway: String(tags.highway), geometry: toLngLat(f, x, y) as GeoJSON.MultiLineString });
    }
  }));
  return out;
}
