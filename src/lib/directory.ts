// Places directory: the PSGC hierarchy (region -> province/district -> city/municipality -> barangay)
// from the same faeldon/philippines-json-maps files the report uses, so codes always agree.
import { loadFeatures, toArea, type Area, type AreaChain } from './boundaries';
import { cachedJson } from './http';
import { DATA_BASE } from './census';
import { interiorPoint, type LngLat } from './geo';

export type DirEntry = Area & { point?: LngLat };
const code = (psgc: string) => String(Number(psgc));
const byName = (a: Area, b: Area) => a.name.localeCompare(b.name, 'en');

export const regions = async (): Promise<DirEntry[]> =>
  (await loadFeatures('country/lowres/country.topo.0.001.json')).map((f) => toArea('region', f, 'adm1_psgc', 'adm1_en', false)).sort(byName);

export const provinces = async (region: string): Promise<DirEntry[]> =>
  (await loadFeatures(`regions/medres/provdists-region-${code(region)}.topo.0.01.json`)).map((f) => toArea('province', f, 'adm2_psgc', 'adm2_en', false)).sort(byName);

export const municities = async (province: string): Promise<DirEntry[]> =>
  (await loadFeatures(`provdists/medres/municities-provdist-${code(province)}.topo.0.01.json`)).map((f) => toArea('municity', f, 'adm3_psgc', 'adm3_en', false)).sort(byName);

export const barangays = async (municity: string): Promise<DirEntry[]> =>
  (await loadFeatures(`municities/medres/bgysubmuns-municity-${code(municity)}.topo.0.01.json`))
    .filter((f) => f.properties.geo_level === 'Bgy')
    .map((f) => ({ ...toArea('barangay', f, 'adm4_psgc', 'adm4_en', false), point: interiorPoint(f.geometry) ?? undefined }))
    .sort(byName);

/** Resolves a /places/ path's codes to areas; throws if a code isn't a child of its parent. */
export async function chainFor(codes: string[]): Promise<Partial<AreaChain>> {
  const [r, p, m] = codes;
  const find = (list: DirEntry[], c: string, what: string) => {
    const hit = list.find((x) => x.psgc === c);
    if (!hit) throw new Error(`No ${what} with PSGC ${c} here`);
    return hit;
  };
  const chain: Partial<AreaChain> = {};
  if (r) chain.region = find(await regions(), r, 'region');
  if (p) chain.province = find(await provinces(r), p, 'province or district');
  if (m) chain.municity = find(await municities(p), m, 'city or municipality');
  return chain;
}

export type CensusIndex = Record<string, { name: string; total: number; medianAge: number | null; barangays: number }>;
export const censusIndex = () => cachedJson<CensusIndex>(`${DATA_BASE}/pop2020/index.json`);
