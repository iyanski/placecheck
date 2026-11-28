// Point -> region / province / city-municipality / barangay, live from faeldon/philippines-json-maps.
// Four small TopoJSON fetches walk the hierarchy; every level carries its PSGC code.
import { feature } from 'topojson-client';
import type { Topology, GeometryObject } from 'topojson-specification';
import { distanceToGeometry, pointInGeometry, type LngLat } from './geo';
import { cachedJson } from './http';

export const BOUNDARY_BASE = 'https://raw.githubusercontent.com/faeldon/philippines-json-maps/master/latest/topojson';

export type AreaLevel = 'region' | 'province' | 'municity' | 'barangay';
export type Area = {
  level: AreaLevel;
  psgc: string; // 10-digit, zero padded
  name: string;
  kind: string; // geo_level from the source: Reg, Prov, Dist, City, Mun, SubMun, Bgy
  areaKm2: number;
  geometry: GeoJSON.Geometry;
  /** true when the point fell just outside every polygon and the nearest one was taken (coastlines, simplification) */
  approximate: boolean;
};
export type AreaChain = { region: Area; province?: Area; municity?: Area; barangay?: Area };

/** faeldon writes codes as integers; PSA and CrimeWatch use 10-digit strings. */
export const pad = (code: number | string) => String(code).padStart(10, '0');

type Props = Record<string, string | number>;
export type Feat = GeoJSON.Feature<GeoJSON.Geometry, Props>;

export async function loadFeatures(path: string): Promise<Feat[]> {
  const topo = await cachedJson<Topology>(`${BOUNDARY_BASE}/${path}`);
  const obj = Object.values(topo.objects)[0] as GeometryObject;
  const fc = feature(topo, obj) as unknown as GeoJSON.FeatureCollection<GeoJSON.Geometry, Props>;
  return fc.features;
}

const MAX_SNAP_M = 3000;

function pick(p: LngLat, feats: Feat[], filter?: (f: Feat) => boolean) {
  const candidates = filter ? feats.filter(filter) : feats;
  const hit = candidates.find((f) => pointInGeometry(p, f.geometry));
  if (hit) return { f: hit, approximate: false };
  // Simplified coastlines drop shoreline points; snap to the nearest polygon within a few km.
  let best: Feat | undefined;
  let bestD = Infinity;
  for (const f of candidates) {
    const d = distanceToGeometry(p, f.geometry);
    if (d < bestD) { bestD = d; best = f; }
  }
  return best && bestD <= MAX_SNAP_M ? { f: best, approximate: true } : undefined;
}

export function toArea(level: AreaLevel, f: Feat, codeKey: string, nameKey: string, approximate: boolean): Area {
  const pr = f.properties;
  const area = Number(pr.area_crs) > 0 ? Number(pr.area_crs) / 1e6 : Number(pr.area_km2);
  return { level, psgc: pad(pr[codeKey]), name: String(pr[nameKey]), kind: String(pr.geo_level ?? ''), areaKm2: area, geometry: f.geometry, approximate };
}

const code = (a: Area) => String(Number(a.psgc)); // back to faeldon's unpadded form for file names

export async function locate(p: LngLat): Promise<AreaChain | null> {
  // Lowres country file (137 KB) first; fall back to medres (1.2 MB) only near coasts and small islands.
  let r = pick(p, await loadFeatures('country/lowres/country.topo.0.001.json'));
  if (!r || r.approximate) r = pick(p, await loadFeatures('country/medres/country.topo.0.01.json')) ?? r;
  if (!r) return null;
  const region = toArea('region', r.f, 'adm1_psgc', 'adm1_en', r.approximate);
  const chain: AreaChain = { region };

  const provs = await loadFeatures(`regions/medres/provdists-region-${code(region)}.topo.0.01.json`);
  const pv = pick(p, provs);
  if (!pv) return chain;
  chain.province = toArea('province', pv.f, 'adm2_psgc', 'adm2_en', pv.approximate);

  const munis = await loadFeatures(`provdists/medres/municities-provdist-${code(chain.province)}.topo.0.01.json`);
  const m = pick(p, munis);
  if (!m) return chain;
  chain.municity = toArea('municity', m.f, 'adm3_psgc', 'adm3_en', m.approximate);

  try {
    const bgys = await loadFeatures(`municities/medres/bgysubmuns-municity-${code(chain.municity)}.topo.0.01.json`);
    // Manila's file also holds its 14 sub-municipalities, which overlap the barangays.
    const b = pick(p, bgys, (f) => f.properties.geo_level === 'Bgy');
    if (b) chain.barangay = toArea('barangay', b.f, 'adm4_psgc', 'adm4_en', b.approximate);
  } catch {
    // Some municipalities have no barangay shapes in the source; the chain stops at city level.
  }
  return chain;
}
