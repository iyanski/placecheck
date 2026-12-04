// Schools, hospitals and amenities per place, from the home map's facilities.json (built by
// `npm run data -- facilities`) and population from map/places.json. Pure functions so the
// prerender (scripts/build-seo.mjs) and the app show the same figures.
import { cachedJson } from './http';
import { DATA_BASE } from './census';

export type FacDoc = { kinds: string[]; totals: number[]; towns: Record<string, number[]>; provinces: Record<string, number[]>; retrieved?: string };
export type PopDoc = { national: number[]; provinces: Record<string, number[]>; towns: Record<string, number[]> };

/** Counts of what is mapped or listed. health = every listed health facility (hospitals included); amenities = OSM shops and services only, since health has its own section. */
export type Facilities = { schools: number; hospitals: number; health: number; services: number; amenities: number; pop?: number };
export type FacilityView = { name: string; here: Facilities; compare: { name: string; f: Facilities }[] };
export type FacilityLevel = 'region' | 'province' | 'municity';

function counts(doc: FacDoc, row: number[] | undefined, pop?: number): Facilities | undefined {
  if (!row) return undefined;
  const at = (k: string) => row[doc.kinds.indexOf(k)] ?? 0;
  const health = at('health'), services = at('amenities');
  return { schools: at('schools'), hospitals: at('hospitals'), health, services, amenities: services, pop: pop || undefined };
}

const sumRows = (rows: number[][]) => rows.reduce((s, r) => s.map((v, i) => v + (r[i] ?? 0)), rows[0]?.map(() => 0) ?? []);

/** Figures for a region, province or city/municipality, with its province (for a town) and the Philippines to compare. */
export function facilityView(fac: FacDoc, pop: PopDoc, level: FacilityLevel, psgc: string, name: string, province?: { psgc: string; name: string }): FacilityView | undefined {
  let here: Facilities | undefined;
  if (level === 'municity') here = counts(fac, fac.towns[psgc], pop.towns[psgc]?.[0]);
  else if (level === 'province') here = counts(fac, fac.provinces[psgc], pop.provinces[psgc]?.[0]);
  else {
    const keys = Object.keys(fac.provinces).filter((k) => k.slice(0, 2) === psgc.slice(0, 2));
    if (keys.length) here = counts(fac, sumRows(keys.map((k) => fac.provinces[k])), keys.reduce((s, k) => s + (pop.provinces[k]?.[0] ?? 0), 0));
  }
  if (!here) return undefined;
  const compare: FacilityView['compare'] = [];
  if (level === 'municity' && province) {
    const p = counts(fac, fac.provinces[province.psgc], pop.provinces[province.psgc]?.[0]);
    if (p) compare.push({ name: province.name, f: p });
  }
  compare.push({ name: 'Philippines', f: counts(fac, fac.totals, pop.national[0])! });
  return { name, here, compare };
}

export const loadFacilityDocs = () =>
  Promise.all([cachedJson<FacDoc>(`${DATA_BASE}/map/facilities.json`), cachedJson<PopDoc>(`${DATA_BASE}/map/places.json`)]);

export async function facilitiesFor(level: FacilityLevel, psgc: string, name: string, province?: { psgc: string; name: string }) {
  const [fac, pop] = await loadFacilityDocs();
  return facilityView(fac, pop, level, psgc, name, province);
}

/** Per 10,000 people, or null without a population. */
export const per10k = (n: number, pop?: number) => (pop ? (n / pop) * 10_000 : null);
