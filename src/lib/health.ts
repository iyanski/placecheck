// Hospitals, clinics and health centres near a point, from two sources merged into one list:
//  - OpenStreetMap (BetterGov ph-osm-pmtiles, health_facilities layer): good on private hospitals
//    and clinics in cities, with whatever mappers added (public or private, speciality).
//  - UP WebGIS critical facilities (BetterGov critical-facilities): about 20,000 facilities,
//    including rural health units and barangay health stations that OSM mostly lacks. Name and
//    point only. Hosted here in 0.2° cells (npm run data -- health; scripts/lib/health.mjs).
import { cachedJson } from './http';
import { DATA_BASE } from './census';
import { haversine, type LngLat } from './geo';
import { healthAround, type Poi } from './osm';

/** How far the list reaches. Wider than the 1 km walking radius: people travel further for care. */
export const HEALTH_RADIUS_M = 2000;
/** How far to look for the nearest hospital when there is none in the list. */
export const HOSPITAL_SEARCH_M = 10_000;
export const CELL_DEG = 0.2; // must match scripts/lib/health.mjs

export const cellKey = (lon: number, lat: number) => `${Math.floor(lon / CELL_DEG)}_${Math.floor(lat / CELL_DEG)}`;

export type HealthKind = 'hospital' | 'clinic' | 'birthing' | 'centre' | 'station';
export type Ownership = 'public' | 'private';
export type HealthFacility = LngLat & {
  name: string;
  kind: HealthKind;
  distance: number;
  ownership?: Ownership;
  /** OSM healthcare:speciality, as words ("dentistry, paediatrics"). */
  speciality?: string;
  /** OSM object ("node/123") when the facility is mapped there. */
  osmId?: string;
  sources: ('osm' | 'upwebgis')[];
};
export type HealthNearby = {
  /** Everything within HEALTH_RADIUS_M, nearest first. */
  list: HealthFacility[];
  /** The nearest hospital within HOSPITAL_SEARCH_M, which may be outside the list. */
  nearestHospital?: HealthFacility;
  counts: Record<HealthKind, number>;
};

// ---- classification ------------------------------------------------------------------------

/** The source has many typos ("Heatlh", "Halth Center", "Helthcenter"); fix the common ones first. */
const tidy = (name: string) =>
  name.toLowerCase()
    .replace(/\b(heatlh|healtth|halth|helth|heath|healh)(?=\s|center|centre|$)/g, 'health')
    .replace(/health(cent(er|re))/g, 'health $1')
    .replace(/\s+/g, ' ');

const RX: [HealthKind, RegExp][] = [
  ['station', /\b(barangay|brgy|bgy)\b.*\bhealth\b|\bhealth (station|post|sub[- ]?station)\b|\bbhs\b|\bsub[- ]?station\b/],
  ['hospital', /\b(hospital|hosp|medical cent(er|re)|infirmary|medical city|sanitarium|pagamutan)\b/],
  ['birthing', /\b(birthing|lying[- ]?in|paanakan|bemonc|midwife|maternity (and newborn )?(clinic|home|cent(er|re)))\b/],
  ['clinic', /\b(clinic|klinik|k-linik|diagnostic|dental|laboratory|animal bite)\b/],
  ['centre', /\b(rural health|rhu|health (cent(er|re)|office|department|unit|facility|care|plus)|wellness cent(er|re)|main health)\b/],
];

/** Kind from the name, then OSM tags; a facility we can't place is a clinic (OSM) or health centre (UP WebGIS). */
export function classify(name: string | undefined, tags?: Record<string, string>): HealthKind {
  const n = tidy(name ?? '');
  for (const [kind, rx] of RX) if (rx.test(n)) return kind;
  const am = tags?.amenity, hc = tags?.healthcare;
  if (am === 'hospital' || hc === 'hospital') return 'hospital';
  if (hc === 'birthing_centre') return 'birthing';
  if (am === 'health_post') return 'station';
  if (hc === 'centre') return 'centre';
  return tags ? 'clinic' : 'centre';
}

const PUBLIC_NAME = /\b(provincial|district|regional|municipal|city) (general )?hospital\b|\b(doh|department of health|pnp|afp|veterans memorial|philippine general)\b/;
const COMPANY = /\b(inc|corp|corporation|co|ltd)\b\.?\s*$|\b(inc|corp)\./;

/**
 * Public or private only when we know: OSM operator:type, a company name ("Inc."), barangay health
 * stations and rural health units named as such (run by LGUs), and hospitals whose name says
 * provincial, district, regional, municipal or city hospital. Otherwise undefined: many private
 * hospitals have names that sound public.
 */
export function ownershipOf(kind: HealthKind, name: string | undefined, tags?: Record<string, string>): Ownership | undefined {
  const op = tags?.operator_type ?? tags?.['operator:type'];
  if (op && /^(public|government)$/.test(op)) return 'public';
  if (op && /^private/.test(op)) return 'private';
  const n = tidy(name ?? '');
  if (COMPANY.test(n)) return 'private';
  if ((kind === 'station' || kind === 'centre') && RX.find(([k]) => k === kind)![1].test(n)) return 'public';
  if (kind === 'hospital' && PUBLIC_NAME.test(n)) return 'public';
  return undefined;
}

const specialityOf = (tags: Record<string, string>) => {
  const s = tags.healthcare_speciality ?? tags['healthcare:speciality'];
  const all = s ? s.split(';').map((x) => x.trim().replace(/_/g, ' ')).filter(Boolean) : [];
  return all.length ? all.slice(0, 3).join(', ') + (all.length > 3 ? ', …' : '') : undefined;
};

// ---- merging -------------------------------------------------------------------------------

const GENERIC = new Set(['hospital', 'medical', 'center', 'centre', 'clinic', 'health', 'station', 'barangay', 'brgy', 'bgy', 'rural', 'unit', 'rhu', 'bhs', 'the', 'of', 'and', 'inc', 'de', 'la', 'del', 'san', 'santa', 'sta', 'sto', 'city', 'main', 'general', 'family', 'care']);
const tokens = (name: string) => new Set(tidy(name).replace(/[^a-z0-9ñ ]+/g, ' ').split(' ').filter((w) => w.length > 1 && !GENERIC.has(w)));

/** The same facility listed in both sources: close together and named alike. */
export function sameFacility(a: { name: string } & LngLat, b: { name: string } & LngLat): boolean {
  const d = haversine(a, b);
  if (d > 250) return false;
  if (tidy(a.name) === tidy(b.name)) return true;
  const ta = tokens(a.name), tb = tokens(b.name);
  if (!ta.size || !tb.size) return false;
  const shared = [...ta].filter((w) => tb.has(w)).length;
  return shared / Math.min(ta.size, tb.size) >= 0.6;
}

export type UpRow = [name: string, lon: number, lat: number];

export function fromOsm(p: Poi): HealthFacility | null {
  if (!p.name) return null; // an unnamed clinic isn't something anyone can look for
  const kind = classify(p.name, p.tags);
  return { lon: p.lon, lat: p.lat, name: p.name, kind, distance: p.distance, ownership: ownershipOf(kind, p.name, p.tags), speciality: specialityOf(p.tags), osmId: p.id, sources: ['osm'] };
}

export function fromUp([name, lon, lat]: UpRow, at: LngLat): HealthFacility {
  const kind = classify(name);
  return { lon, lat, name, kind, distance: haversine(at, { lon, lat }), ownership: ownershipOf(kind, name), sources: ['upwebgis'] };
}

/** Both sources -> one list within HEALTH_RADIUS_M, with OSM's details kept when a facility is in both. */
export function mergeHealth(at: LngLat, osm: Poi[], up: UpRow[]): HealthNearby {
  const list: HealthFacility[] = [];
  for (const f of osm.map(fromOsm)) {
    // OSM sometimes has a hospital twice (its campus and its main building).
    if (f && f.distance <= HEALTH_RADIUS_M && !list.some((o) => sameFacility(o, f))) list.push(f);
  }
  const fromOsmCount = list.length;
  let nearestHospital: HealthFacility | undefined;
  for (const row of up) {
    const f = fromUp(row, at);
    if (f.distance > HOSPITAL_SEARCH_M) continue;
    if (f.kind === 'hospital' && (!nearestHospital || f.distance < nearestHospital.distance)) nearestHospital = f;
    if (f.distance > HEALTH_RADIUS_M) continue;
    const twin = list.slice(0, fromOsmCount).find((o) => sameFacility(o, f));
    if (twin) {
      if (!twin.sources.includes('upwebgis')) twin.sources.push('upwebgis');
      // UP WebGIS knows what a facility is better than a bare amenity=clinic tag does.
      if (twin.kind === 'clinic' && f.kind !== 'centre') twin.kind = f.kind;
      twin.ownership ??= f.ownership;
      continue;
    }
    list.push(f);
  }
  list.sort((a, b) => a.distance - b.distance);
  const osmHospital = list.find((f) => f.kind === 'hospital');
  if (osmHospital && (!nearestHospital || osmHospital.distance <= nearestHospital.distance)) nearestHospital = osmHospital;
  // The UP WebGIS hospital may be the same one OSM has: prefer the list's copy, with its details.
  if (nearestHospital) nearestHospital = list.find((f) => sameFacility(f, nearestHospital!)) ?? nearestHospital;
  const counts: Record<HealthKind, number> = { hospital: 0, clinic: 0, birthing: 0, centre: 0, station: 0 };
  for (const f of list) counts[f.kind]++;
  return { list, nearestHospital, counts };
}

// ---- loading -------------------------------------------------------------------------------

type HealthIndex = { cellDeg: number; cells: string[] };

/** Cells within radiusM of p. */
export function cellsAround(p: LngLat, radiusM: number): string[] {
  const dLat = radiusM / 110540, dLon = radiusM / (111320 * Math.cos((p.lat * Math.PI) / 180));
  const out: string[] = [];
  for (let x = Math.floor((p.lon - dLon) / CELL_DEG); x <= Math.floor((p.lon + dLon) / CELL_DEG); x++)
    for (let y = Math.floor((p.lat - dLat) / CELL_DEG); y <= Math.floor((p.lat + dLat) / CELL_DEG); y++) out.push(`${x}_${y}`);
  return out;
}

async function upWebGisAround(p: LngLat): Promise<UpRow[]> {
  const index = await cachedJson<HealthIndex>(`${DATA_BASE}/health/index.json`);
  if (index.cellDeg !== CELL_DEG) throw new Error('health/index.json was built with a different cell size');
  const have = new Set(index.cells);
  const rows = await Promise.all(cellsAround(p, HOSPITAL_SEARCH_M).filter((k) => have.has(k)).map((k) => cachedJson<UpRow[]>(`${DATA_BASE}/health/cells/${k}.json`)));
  return rows.flat();
}

/** Health facilities near p. Either source may fail on its own; only both failing is an error. */
export async function healthNear(p: LngLat): Promise<HealthNearby> {
  const [osm, up] = await Promise.allSettled([healthAround(p, HEALTH_RADIUS_M), upWebGisAround(p)]);
  if (osm.status === 'rejected' && up.status === 'rejected') throw osm.reason instanceof Error ? osm.reason : new Error(String(osm.reason));
  return mergeHealth(p, osm.status === 'fulfilled' ? osm.value : [], up.status === 'fulfilled' ? up.value : []);
}
