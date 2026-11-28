// Region -> province/district -> city/municipality names and PSGC codes, from the same
// faeldon/philippines-json-maps files the app reads. Cached in data/raw/places-hierarchy.json, so an
// offline build still works after the first one. Used by build-seo (directory pages) and build-data
// (map aggregates).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const BOUNDARY_BASE = 'https://raw.githubusercontent.com/faeldon/philippines-json-maps/master/latest/topojson';
export const pad = (c) => String(c).padStart(10, '0');
const KIND = { Reg: 'Region', Prov: 'Province', Dist: 'District', City: 'City', Mun: 'Municipality', SubMun: 'Sub-municipality' };
const byName = (a, b) => a.name.localeCompare(b.name, 'en');

async function topoProps(path) {
  const res = await fetch(`${BOUNDARY_BASE}/${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
  const topo = await res.json();
  return Object.values(topo.objects)[0].geometries.map((g) => g.properties);
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** Fetches the hierarchy, falling back to the cached copy. Returns [] when neither works. */
export async function hierarchy(rawDir, log = 'hierarchy') {
  const cache = join(rawDir, 'places-hierarchy.json');
  try {
    const regions = (await topoProps('country/lowres/country.topo.0.001.json'))
      .map((p) => ({ psgc: pad(p.adm1_psgc), name: String(p.adm1_en), kind: 'Region' })).sort(byName);
    await pool(regions, 6, async (r) => {
      r.children = (await topoProps(`regions/medres/provdists-region-${Number(r.psgc)}.topo.0.01.json`))
        .map((p) => ({ psgc: pad(p.adm2_psgc), name: String(p.adm2_en), kind: KIND[p.geo_level] ?? String(p.geo_level ?? '') })).sort(byName);
    });
    await pool(regions.flatMap((r) => r.children), 8, async (p) => {
      p.children = (await topoProps(`provdists/medres/municities-provdist-${Number(p.psgc)}.topo.0.01.json`))
        .map((m) => ({ psgc: pad(m.adm3_psgc), name: String(m.adm3_en), kind: KIND[m.geo_level] ?? String(m.geo_level ?? '') })).sort(byName);
    });
    mkdirSync(rawDir, { recursive: true });
    writeFileSync(cache, JSON.stringify({ retrieved: new Date().toISOString(), regions }));
    return regions;
  } catch (e) {
    if (existsSync(cache)) {
      const c = JSON.parse(readFileSync(cache, 'utf8'));
      console.warn(`${log}: place names unavailable (${e.message}); using the copy from ${c.retrieved}`);
      return c.regions;
    }
    console.warn(`${log}: place names unavailable (${e.message}) and nothing cached`);
    return [];
  }
}
