// Province outlines for the share images (og/), projected once to SVG path strings so the image
// function draws them without any geometry code. Built from the same faeldon boundary files as the
// app and cached in data/raw/og-shapes.json for offline builds.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { feature } from 'topojson-client';
import { BOUNDARY_BASE, pad } from './hierarchy.mjs';

const REGIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '16', '17', '18', '19'];
const [W, E, S, N] = [116.9, 126.65, 4.55, 21.15];
export const OG_SHAPES_HEIGHT = 1000;

/** Files the share-image function needs beside its bundle, by repo path (see og/load.ts). */
export const OG_FILES = {
  fonts: ['figtree/files/figtree-latin-700-normal.woff', 'inter/files/inter-latin-400-normal.woff', 'inter/files/inter-latin-400-italic.woff', 'jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff']
    .map((f) => `node_modules/@fontsource/${f}`),
  wasm: 'node_modules/@resvg/resvg-wasm/index_bg.wasm',
  logo: 'public/logo-white.svg',
};

/** Returns { width, height, provinces: [{ psgc, region, d }] } in a 1000-unit-tall frame. */
export async function ogShapes(rawDir) {
  const cache = join(rawDir, 'og-shapes.json');
  try {
    const k = OG_SHAPES_HEIGHT / (N - S), kx = Math.cos((12.5 * Math.PI) / 180);
    const P = ([x, y]) => `${Math.round((x - W) * k * kx)},${Math.round((N - y) * k)}`;
    const provinces = [];
    for (const r of REGIONS) {
      const res = await fetch(`${BOUNDARY_BASE}/regions/lowres/provdists-region-${Number(r + '00000000')}.topo.0.001.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status} for region ${r}`);
      const topo = await res.json();
      for (const f of feature(topo, Object.values(topo.objects)[0]).features) {
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        const d = polys.flatMap((poly) => poly.map((ring) => {
          const pts = ring.map(P).filter((p, i, a) => i === 0 || p !== a[i - 1]);
          return pts.length > 2 ? `M${pts.join('L')}Z` : '';
        })).join('');
        if (d) provinces.push({ psgc: pad(f.properties.adm2_psgc), region: pad(f.properties.adm1_psgc), d });
      }
    }
    const doc = { width: Math.round((E - W) * k * kx), height: OG_SHAPES_HEIGHT, provinces };
    mkdirSync(rawDir, { recursive: true });
    writeFileSync(cache, JSON.stringify(doc));
    return doc;
  } catch (e) {
    if (existsSync(cache)) { console.warn(`og-shapes: ${e.message}; using the cached copy`); return JSON.parse(readFileSync(cache, 'utf8')); }
    throw e;
  }
}
