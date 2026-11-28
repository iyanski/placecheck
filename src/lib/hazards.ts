// Project NOAH hazard classes at a point, read live from BetterGov's PMTiles mirror on Hugging Face.
// Each layer is a separate PMTiles archive; we fetch one z14 tile per layer (HTTP range requests)
// and test the point against its polygons.
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { pointInRings, tileFor, type LngLat } from './geo';

export const NOAH_BASE = 'https://huggingface.co/datasets/bettergovph/project-noah-hazard-maps/resolve/main/PMTiles/layers';

export type HazardLevel = 0 | 1 | 2 | 3; // 0 = no mapped hazard polygon at the point
export type HazardKey = 'flood_5yr' | 'flood_25yr' | 'flood_100yr' | 'landslide' | 'debris_flow' | 'storm_surge';

export const HAZARD_LAYERS: { key: HazardKey; label: string; files: string[]; field: string; levels: Record<number, string> }[] = [
  { key: 'flood_5yr', label: 'Flood, 5-year rain', files: ['flood_5yr'], field: 'Var', levels: { 1: 'Low (up to 0.5 m)', 2: 'Medium (0.5 to 1.5 m)', 3: 'High (over 1.5 m)' } },
  { key: 'flood_25yr', label: 'Flood, 25-year rain', files: ['flood_25yr'], field: 'Var', levels: { 1: 'Low (up to 0.5 m)', 2: 'Medium (0.5 to 1.5 m)', 3: 'High (over 1.5 m)' } },
  { key: 'flood_100yr', label: 'Flood, 100-year rain', files: ['flood_100yr'], field: 'Var', levels: { 1: 'Low (up to 0.5 m)', 2: 'Medium (0.5 to 1.5 m)', 3: 'High (over 1.5 m)' } },
  { key: 'landslide', label: 'Landslide', files: ['landslide'], field: 'HAZ', levels: { 1: 'Low', 2: 'Medium', 3: 'High (no-dwelling zone)' } },
  { key: 'debris_flow', label: 'Debris flow / alluvial fan', files: ['debris_flow'], field: 'HAZ', levels: { 1: 'Low', 2: 'Medium', 3: 'High' } },
  // SSA 1-4 are increasingly severe storm-surge scenarios; report the worst class across them, and the
  // lowest advisory level at which the point is affected.
  { key: 'storm_surge', label: 'Storm surge', files: ['storm_surge_ssa1', 'storm_surge_ssa2', 'storm_surge_ssa3', 'storm_surge_ssa4'], field: 'HAZ', levels: { 1: 'Low', 2: 'Medium', 3: 'High' } },
];

export type HazardResult = { key: HazardKey; level: HazardLevel; detail?: string; error?: string };

const archives = new Map<string, PMTiles>();
const archive = (f: string) => {
  let a = archives.get(f);
  if (!a) { a = new PMTiles(`${NOAH_BASE}/${f}.pmtiles`); archives.set(f, a); }
  return a;
};

/** Max hazard value of the polygons containing p in one archive, 0 if none. */
export async function hazardAt(file: string, field: string, p: LngLat): Promise<HazardLevel> {
  const a = archive(file);
  const h = await a.getHeader();
  const z = Math.min(14, h.maxZoom);
  const t = tileFor(p, z);
  const res = await a.getZxy(z, t.x, t.y);
  if (!res) return 0;
  const vt = new VectorTile(new PbfReader(new Uint8Array(res.data)));
  let max = 0;
  for (const name of Object.keys(vt.layers)) {
    const layer = vt.layers[name];
    const scale = layer.extent / 4096;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      const v = Number(f.properties[field] ?? 0);
      if (v <= max) continue;
      const rings = f.loadGeometry().map((ring) => ring.map((pt) => [pt.x, pt.y]));
      if (pointInRings(t.px * scale, t.py * scale, rings)) max = v;
    }
  }
  return Math.max(0, Math.min(3, max)) as HazardLevel;
}

export async function hazardsAt(p: LngLat): Promise<HazardResult[]> {
  return Promise.all(
    HAZARD_LAYERS.map(async (L): Promise<HazardResult> => {
      try {
        const vals = await Promise.all(L.files.map((f) => hazardAt(f, L.field, p)));
        const level = Math.max(...vals) as HazardLevel;
        let detail: string | undefined;
        if (L.key === 'storm_surge' && level > 0) {
          const first = vals.findIndex((v) => v > 0);
          detail = `Affected from Storm Surge Advisory ${first + 1} (${['2 to 3 m', '3 to 4 m', '4 to 5 m', 'over 5 m'][first]} surge)`;
        }
        return { key: L.key, level, detail };
      } catch (e) {
        return { key: L.key, level: 0, error: (e as Error).message };
      }
    }),
  );
}
