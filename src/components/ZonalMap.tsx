// Zonal value map: BIR zonal values shaded green (lower) to red (higher) by the average peso value per
// square metre, from provinces down to towns, barangays and, where a schedule's street names match
// OpenStreetMap, the streets themselves. Each level loads as the map zooms into it. Loaded lazily
// (MapLibre is large) and never prerendered.
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadFeatures, pad, type Feat } from '../lib/boundaries';
import { cachedJson } from '../lib/http';
import { DATA_BASE } from '../lib/census';
import { pointInGeometry } from '../lib/geo';
import { namedRoadsIn } from '../lib/osm';
import { BOUNDARY_SRC, OSM_SRC } from '../lib/sources';
import {
  BIR_SRC, GROUPS, GROUP_HINT, GROUP_LABEL, NO_DATA, className, colorOf, filled, inGroup, loadTown, loadZonalIndex, php, phpShort, rampAt,
  statsOf, streetKeys, type Entry, type Group, type Stats, type Summary, type TownDoc, type ZonalIndex, type Zone,
} from '../lib/zonal';
import { Loading, Note, SourceLine } from './ui';
import { mapColor, recolor } from './mapStyle';
import { useTheme } from '../lib/theme';
import { t } from '../i18n';

maplibregl.setWorkerUrl(workerUrl);

// ---- places and shapes ------------------------------------------------------------------------

type Level = 'province' | 'town' | 'barangay';
type Box = [[number, number], [number, number]];
/** One drawable area. parent: region for a province, province for a town, town for a barangay. */
type Shape = { level: Level; id: string; name: string; parent: string; geometry: GeoJSON.Geometry; box: Box; pt?: [number, number] | null };
type Sel = { level: 'country' } | { level: Level; id: string };

type Hier = { regions: { psgc: string; name: string; children: { psgc: string; name: string; children: { psgc: string; name: string }[] }[] }[] };
type Places = {
  regions: Map<string, string>; provinces: Map<string, { name: string; region: string; towns: string[] }>;
  towns: Map<string, { name: string; province: string }>;
};
/** Region of each province and town, filled with the places list. */
const REGION = new Map<string, string>();
const loadPlaces = () => cachedJson<Hier>(`${DATA_BASE}/places/index.json`).then((h): Places => {
  const p: Places = { regions: new Map(), provinces: new Map(), towns: new Map() };
  for (const r of h.regions) {
    p.regions.set(r.psgc, r.name);
    for (const pr of r.children) {
      p.provinces.set(pr.psgc, { name: tidy(pr.name), region: r.psgc, towns: pr.children.map((m) => m.psgc) });
      REGION.set(pr.psgc, r.psgc);
      for (const m of pr.children) { p.towns.set(m.psgc, { name: m.name, province: pr.psgc }); REGION.set(m.psgc, r.psgc); }
    }
  }
  return p;
});

/** "NCR, Fourth District (Not a Province)" -> "NCR Fourth District". */
const tidy = (s: string) => s.replace(/\s*\(Not a Province\)/i, '').replace(/^NCR, /, 'NCR ').replace(/^NCR City of Manila, First District/, 'Manila (NCR First District)');

function bbox(g: GeoJSON.Geometry): Box {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') {
      const [x, y] = c as number[];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    } else (c as unknown[]).forEach(walk);
  };
  if ('coordinates' in g) walk(g.coordinates);
  return [[x0, y0], [x1, y1]];
}
const overlaps = (a: Box, b: Box) => a[0][0] <= b[1][0] && a[1][0] >= b[0][0] && a[0][1] <= b[1][1] && a[1][1] >= b[0][1];

/** One label point per area, on its largest island (the middle of the widest run through it). */
function labelPoint(g: GeoJSON.Geometry): [number, number] | null {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let best: GeoJSON.Position[][] | null = null, bestA = 0;
  for (const poly of polys) {
    const r = poly[0];
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = poly; }
  }
  if (!best) return null;
  const ys = best[0].map((c) => c[1]);
  let pick: [number, number] | null = null, width = 0;
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    const y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * f;
    const xs: number[] = [];
    for (const ring of best) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xa, ya] = ring[i], [xb, yb] = ring[j];
      if ((ya > y) !== (yb > y)) xs.push(xa + ((y - ya) / (yb - ya)) * (xb - xa));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > width) { width = xs[i + 1] - xs[i]; pick = [(xs[i] + xs[i + 1]) / 2, y]; }
  }
  return pick;
}

const shape = (level: Level, f: Feat, key: string, parent: string): Shape => ({
  level, id: pad(f.properties[`${key}_psgc`]), name: level === 'province' ? tidy(String(f.properties[`${key}_en`])) : String(f.properties[`${key}_en`]).trim(),
  parent, geometry: f.geometry, box: bbox(f.geometry),
});

// Loaded shapes and town files, kept for the session.
const SHAPES = { provinces: [] as Shape[], towns: new Map<string, Shape[]>(), barangays: new Map<string, Shape[]>() };
const DOCS = new Map<string, TownDoc | null>();
const pending = new Set<string>();

async function loadProvinceShapes(places: Places): Promise<Shape[]> {
  if (SHAPES.provinces.length) return SHAPES.provinces;
  const files = await Promise.all([...places.regions.keys()].map((r) => loadFeatures(`regions/lowres/provdists-region-${Number(r)}.topo.0.001.json`).catch(() => [] as Feat[])));
  SHAPES.provinces = files.flat().map((f) => shape('province', f, 'adm2', pad(f.properties.adm1_psgc ?? 0)));
  return SHAPES.provinces;
}

async function loadTownShapes(province: string): Promise<void> {
  const key = `t${province}`;
  if (SHAPES.towns.has(province) || pending.has(key)) return;
  pending.add(key);
  const n = Number(province);
  const feats = await loadFeatures(`provdists/lowres/municities-provdist-${n}.topo.0.001.json`)
    .catch(() => loadFeatures(`provdists/medres/municities-provdist-${n}.topo.0.01.json`)).catch(() => [] as Feat[]);
  SHAPES.towns.set(province, feats.map((f) => shape('town', f, 'adm3', province)));
  pending.delete(key);
}

async function loadBarangays(town: string): Promise<void> {
  const key = `b${town}`;
  if (SHAPES.barangays.has(town) || pending.has(key)) return;
  pending.add(key);
  const [feats, doc] = await Promise.all([
    loadFeatures(`municities/medres/bgysubmuns-municity-${Number(town)}.topo.0.01.json`).catch(() => [] as Feat[]),
    loadTown(town).catch(() => null),
  ]);
  // Manila's file also holds its 14 sub-municipalities, which overlap the barangays.
  SHAPES.barangays.set(town, feats.filter((f) => f.properties.geo_level === 'Bgy').map((f) => shape('barangay', f, 'adm4', town)));
  DOCS.set(town, doc);
  pending.delete(key);
}

const allTowns = () => [...SHAPES.towns.values()].flat();
/** A shape's region: a province's parent in the boundary files, else from the places list. */
const regionOf = (s: Shape) => (s.level === 'province' ? s.parent : REGION.get(s.level === 'town' ? s.id : s.parent));
const allBarangays = () => [...SHAPES.barangays.values()].flat();

/** A barangay's town as the boundary files have it (Manila's barangays sit in the city). */
function townOfBarangay(code: string, places: Places): string | undefined {
  for (const c of [`${code.slice(0, 7)}000`, `${code.slice(0, 5)}00000`]) if (places.towns.has(c)) return c;
  return undefined;
}

// ---- figures ----------------------------------------------------------------------------------

function summaryOf(index: ZonalIndex, s: Shape): Summary | undefined {
  if (s.level === 'province') return index.provinces[s.id];
  if (s.level === 'town') return index.towns[s.id]?.s;
  return DOCS.get(s.parent)?.b[s.id]?.s;
}

const groupProps = (s: Summary | undefined) => Object.fromEntries(GROUPS.map((g) => [g, s?.[g]?.[0] ?? -1]));

function collection(index: ZonalIndex, shapes: Shape[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: shapes.map((s) => ({
      type: 'Feature', geometry: s.geometry,
      properties: {
        id: s.id, name: s.name, r: regionOf(s) ?? '', ...groupProps(summaryOf(index, s)),
        // d: this town's barangays are drawn, so its own fill steps aside when zoomed in.
        d: s.level === 'town' && SHAPES.barangays.has(s.id) && (index.towns[s.id]?.nb ?? 0) > 0 ? 1 : 0,
      },
    })),
  };
}

const labels = (shapes: Shape[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: shapes.flatMap((s) => {
    if (s.pt === undefined) s.pt = labelPoint(s.geometry);
    return s.pt ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: s.pt }, properties: { id: s.id, name: s.name } }] : [];
  }),
});

// ---- streets ----------------------------------------------------------------------------------

/** One OSM road piece matched to a schedule street. lvl: matched in its own barangay, or elsewhere in the town. */
type StreetHit = { id: string; name: string; label: string; bgy: string; town: string; lvl: 'bgy' | 'town'; entries: Entry[]; geometry: GeoJSON.MultiLineString };
const STREETS = new Map<string, StreetHit>();
/** street key -> entries, per barangay and per town (built once per town file). */
const streetIndex = new Map<string, { bgy: Map<string, Map<string, { label: string; e: Entry[] }>>; town: Map<string, { label: string; e: Entry[] }> }>();

function indexStreets(doc: TownDoc) {
  let ix = streetIndex.get(doc.code);
  if (ix) return ix;
  ix = { bgy: new Map(), town: new Map() };
  const add = (m: Map<string, { label: string; e: Entry[] }>, label: string, e: Entry) => {
    for (const k of streetKeys(label)) {
      let x = m.get(k);
      if (!x) m.set(k, (x = { label, e: [] }));
      x.e.push(e);
    }
  };
  for (const z of doc.z as Zone[]) {
    for (const { street, e } of filled(z)) {
      if (!street) continue;
      add(ix.town, street, e);
      if (z.b) {
        let m = ix.bgy.get(z.b);
        if (!m) ix.bgy.set(z.b, (m = new Map()));
        add(m, street, e);
      }
    }
  }
  streetIndex.set(doc.code, ix);
  return ix;
}

/** Middle vertex of the longest part of a road: where it is "in" a barangay. */
function midOf(g: GeoJSON.MultiLineString): { lon: number; lat: number } | null {
  const line = g.coordinates.reduce((a, b) => (b.length > a.length ? b : a), [] as GeoJSON.Position[]);
  const p = line[Math.floor(line.length / 2)];
  return p ? { lon: p[0], lat: p[1] } : null;
}

/** Matches named OSM roads in a box to the schedules of the barangays they run through. */
async function matchStreets(box: Box, barangays: Shape[]): Promise<number> {
  if (!barangays.length) return 0;
  const roads = await namedRoadsIn(box, 6);
  let added = 0;
  for (const r of roads) {
    if (STREETS.has(r.id)) continue;
    const mid = midOf(r.geometry);
    if (!mid) continue;
    const b = barangays.find((s) => mid.lon >= s.box[0][0] && mid.lon <= s.box[1][0] && mid.lat >= s.box[0][1] && mid.lat <= s.box[1][1] && pointInGeometry(mid, s.geometry));
    const doc = b && DOCS.get(b.parent);
    if (!b || !doc) continue;
    const ix = indexStreets(doc);
    const keys = streetKeys(r.name);
    let hit: { label: string; e: Entry[] } | undefined, lvl: 'bgy' | 'town' = 'bgy';
    const own = ix.bgy.get(b.id);
    for (const k of keys) if ((hit = own?.get(k))) break;
    if (!hit) { lvl = 'town'; for (const k of keys) if ((hit = ix.town.get(k))) break; }
    if (!hit) continue;
    STREETS.set(r.id, { id: r.id, name: r.name, label: hit.label, bgy: b.id, town: b.parent, lvl, entries: hit.e, geometry: r.geometry });
    added++;
  }
  // Keep the map light: forget the oldest pieces past a few thousand.
  while (STREETS.size > 6000) STREETS.delete(STREETS.keys().next().value!);
  return added;
}

const avgIn = (entries: Entry[], g: Group) => statsOf(entries.filter((e) => inGroup(e[2], g)).map((e) => e[3]));

const streetCollection = (): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [...STREETS.values()].map((s) => ({
    type: 'Feature', geometry: s.geometry,
    properties: { id: s.id, name: s.name, lvl: s.lvl, r: REGION.get(s.town) ?? '', ...Object.fromEntries(GROUPS.map((g) => [g, avgIn(s.entries, g)?.[0] ?? -1])) },
  })),
});

// ---- styling ----------------------------------------------------------------------------------

const PH_BOUNDS: Box = [[116.9, 4.6], [126.6, 21.1]];
const GLYPHS = 'https://raw.githubusercontent.com/openmaptiles/fonts/gh-pages/{fontstack}/{range}.pbf';
const INK = '#0c1b33';
/** Zooms where each level takes over. */
const Z_TOWN = 7.4, Z_BGY = 10.8, Z_STREET = 12.5;
const levelAt = (z: number): Level => (z >= Z_BGY ? 'barangay' : z >= Z_TOWN ? 'town' : 'province');
type Scale = 'region' | 'all';

type Paint = maplibregl.DataDrivenPropertyValueSpecification<string>;
const fillColor = (g: Group, breaks: number[] | null): Paint => {
  if (!breaks) return NO_DATA;
  return ['case', ['<', ['get', g], 0], NO_DATA, ['step', ['get', g], rampAt(0, breaks.length), ...breaks.flatMap((b, i) => [b, rampAt(i + 1, breaks.length)])]] as Paint;
};
/** Each feature on its own region's scale (property r), or the nationwide one where a region has none. */
const regionFill = (g: Group, level: 'town' | 'barangay', ix: ZonalIndex): Paint => {
  const nation = fillColor(g, ix.breaks[level][g]);
  const arms = Object.entries(ix.regional ?? {}).flatMap(([r, lv]) => (lv[level]?.[g] ? [r, fillColor(g, lv[level]![g])] : []));
  return (arms.length ? ['match', ['get', 'r'], ...arms, nation] : nation) as Paint;
};
const hover = ['boolean', ['feature-state', 'hover'], false] as maplibregl.ExpressionSpecification;

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const LEVEL_NAME: Record<Level, string> = { province: 'Province', town: 'City or municipality', barangay: 'Barangay' };

// ---- component --------------------------------------------------------------------------------

export default function ZonalMap() {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const theme = useTheme();
  const [index, setIndex] = useState<ZonalIndex | null>(null);
  const [places, setPlaces] = useState<Places | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0); // bumps when shapes, town files or streets arrive
  const bump = () => setTick((n) => n + 1);
  const initial = useMemo(() => {
    const q = new URLSearchParams(location.search);
    const g = q.get('class') as Group | null;
    return { area: q.get('area'), group: g && GROUPS.includes(g) ? g : 'res', scale: q.get('scale') === 'all' ? 'all' as const : 'region' as const };
  }, []);
  const [group, setGroup] = useState<Group>(initial.group);
  const [sel, setSel] = useState<Sel>({ level: 'country' });
  const [streetsBusy, setStreetsBusy] = useState(false);
  const [vp, setVp] = useState<{ z: number; box: Box }>({ z: 5, box: PH_BOUNDS });
  const zoom = vp.z;
  // 'region' (the default) shades towns and barangays against others in their own region; 'all'
  // compares them nationwide, where Metro Manila's prices crowd the top steps. Provinces are always
  // compared nationwide: most regions have too few for a scale of their own.
  const [scale, setScale] = useState<Scale>(initial.scale);
  const level = levelAt(zoom);
  const brk = (l: Level, region?: string): number[] | null =>
    (scale === 'region' && l !== 'province' && region && index?.regional?.[region]?.[l]?.[group]) || index?.breaks[l][group] || null;
  // The legend shows the scale of the region under the middle of the map.
  const midRegion = useMemo(() => {
    const [[x0, y0], [x1, y1]] = vp.box;
    const c = { lon: (x0 + x1) / 2, lat: (y0 + y1) / 2 };
    return SHAPES.provinces.find((p) => c.lon >= p.box[0][0] && c.lon <= p.box[1][0] && c.lat >= p.box[0][1] && c.lat <= p.box[1][1] && pointInGeometry(c, p.geometry))?.parent;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp, tick]);

  const live = useRef({ index, places, group, sel, brk });
  live.current = { index, places, group, sel, brk };

  useEffect(() => {
    Promise.all([loadZonalIndex(), loadPlaces()]).then(async ([ix, pl]) => {
      await loadProvinceShapes(pl);
      setPlaces(pl);
      setIndex(ix);
    }).catch((e: Error) => setError(e.message));
  }, []);

  // A shared link (?area=<PSGC>) opens on that province, town or barangay.
  useEffect(() => {
    if (!index || !places || !initial.area) return;
    const code = initial.area;
    (async () => {
      if (places.provinces.has(code)) { await loadTownShapes(code); return setSel({ level: 'province', id: code }); }
      if (places.towns.has(code)) {
        await loadTownShapes(places.towns.get(code)!.province);
        await loadBarangays(code);
        bump();
        return setSel({ level: 'town', id: code });
      }
      const town = townOfBarangay(code, places);
      if (!town) return;
      await loadTownShapes(places.towns.get(town)!.province);
      await loadBarangays(town);
      bump();
      if (SHAPES.barangays.get(town)?.some((b) => b.id === code)) setSel({ level: 'barangay', id: code });
      else setSel({ level: 'town', id: town });
    })();
  }, [index, places, initial.area]);

  // Keep the address bar shareable.
  useEffect(() => {
    if (!index) return;
    const q = new URLSearchParams(location.search);
    if (sel.level === 'country') q.delete('area'); else q.set('area', sel.id);
    if (group === 'res') q.delete('class'); else q.set('class', group);
    if (scale === 'region') q.delete('scale'); else q.set('scale', scale);
    const s = q.toString();
    history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`);
  }, [sel, group, scale, index]);

  // Map setup, once.
  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: {
        version: 8, glyphs: GLYPHS,
        sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
        layers: [
          { id: 'sea', type: 'background', paint: { 'background-color': '#eef3f9' } },
          // The street map fades in once there are streets worth seeing; greyed so the shading leads.
          { id: 'osm', type: 'raster', source: 'osm', minzoom: 8, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0, 10, 0.9], 'raster-saturation': -0.85, 'raster-contrast': -0.1 } },
        ],
      },
      bounds: PH_BOUNDS,
      fitBoundsOptions: { padding: 16 },
      minZoom: 4.5,
      maxZoom: 18,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: true },
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'pc-tip', offset: 12, maxWidth: '300px' });
    let hovered: { source: string; id: string } | null = null;
    const unhover = () => {
      if (hovered) m.setFeatureState(hovered, { hover: false });
      hovered = null;
      tip.remove();
      m.getCanvas().style.cursor = '';
    };

    m.on('load', () => {
      for (const s of ['provinces', 'towns', 'barangays', 'streets', 'provinces-pt', 'towns-pt', 'barangays-pt', 'sel']) m.addSource(s, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' });
      m.addLayer({ id: 'land-shadow', type: 'line', source: 'provinces', maxzoom: 9, paint: { 'line-color': 'rgba(8, 40, 110, 0.14)', 'line-width': 3, 'line-blur': 3, 'line-translate': [0, 1.5] } });
      m.addLayer({ id: 'provinces-fill', type: 'fill', source: 'provinces', maxzoom: Z_TOWN + 0.3, paint: { 'fill-color': NO_DATA, 'fill-opacity': ['case', hover, 0.75, 0.95] } });
      m.addLayer({ id: 'provinces-line', type: 'line', source: 'provinces', paint: { 'line-color': ['step', ['zoom'], '#ffffff', Z_TOWN, '#3d4f6e'], 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 9, 1.8, 13, 2.5] } });
      m.addLayer({
        id: 'towns-fill', type: 'fill', source: 'towns', minzoom: Z_TOWN,
        paint: { 'fill-color': NO_DATA, 'fill-opacity': ['step', ['zoom'], ['case', hover, 0.68, 0.86], 11, ['case', ['==', ['get', 'd'], 1], 0, ['case', hover, 0.4, 0.55]]] },
      }, 'provinces-line');
      m.addLayer({ id: 'towns-line', type: 'line', source: 'towns', minzoom: Z_TOWN, paint: { 'line-color': ['step', ['zoom'], '#ffffff', 11, '#3d4f6e'], 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.4, 11, 1.2, 15, 2.2] } }, 'provinces-line');
      m.addLayer({
        id: 'barangays-fill', type: 'fill', source: 'barangays', minzoom: Z_BGY,
        paint: { 'fill-color': NO_DATA, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], Z_BGY, ['case', hover, 0.55, 0.72], 14, ['case', hover, 0.32, 0.45], 16.5, ['case', hover, 0.16, 0.24]] },
      }, 'provinces-line');
      m.addLayer({ id: 'barangays-line', type: 'line', source: 'barangays', minzoom: Z_BGY, paint: { 'line-color': '#ffffff', 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 1.6] } }, 'provinces-line');
      m.addLayer({ id: 'streets-casing', type: 'line', source: 'streets', minzoom: Z_STREET, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': INK, 'line-opacity': ['case', ['<', ['get', 'res'], 0], 0, 0.55], 'line-width': ['interpolate', ['linear'], ['zoom'], Z_STREET, 3, 15, 6, 18, 12] } });
      m.addLayer({ id: 'streets-line', type: 'line', source: 'streets', minzoom: Z_STREET, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': NO_DATA, 'line-width': ['interpolate', ['linear'], ['zoom'], Z_STREET, ['case', hover, 3, 1.8], 15, ['case', hover, 6, 4], 18, ['case', hover, 12, 9]] } });
      for (const s of ['provinces', 'towns', 'barangays']) m.addLayer({ id: `${s}-hover`, type: 'line', source: s, paint: { 'line-color': INK, 'line-width': ['case', hover, 2.2, 0] } });
      m.addLayer({ id: 'sel-halo', type: 'line', source: 'sel', paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 } });
      m.addLayer({ id: 'sel-line', type: 'line', source: 'sel', paint: { 'line-color': '#08286e', 'line-width': 3 } });
      const label = (source: string, minzoom: number, maxzoom: number, size: [number, number]): maplibregl.SymbolLayerSpecification => ({
        id: `${source}-label`, type: 'symbol', source: `${source}-pt`, minzoom, maxzoom,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Open Sans Semibold'], 'text-max-width': 7, 'text-padding': 6, 'text-size': ['interpolate', ['linear'], ['zoom'], minzoom, size[0], minzoom + 3, size[1]] },
        paint: { 'text-color': INK, 'text-halo-color': 'rgba(255, 255, 255, 0.92)', 'text-halo-width': 1.4, 'text-halo-blur': 0.5 },
      });
      m.addLayer(label('provinces', 5.8, Z_TOWN + 0.3, [10, 13]));
      m.addLayer(label('towns', Z_TOWN + 0.3, 12, [10.5, 13]));
      m.addLayer(label('barangays', 12.6, 15.5, [10.5, 12.5]));
      track();
      setReady(true);
    });

    /** The area (or street) under the pointer at the level the map is showing. */
    const hitAt = (pt: maplibregl.PointLike): { source: 'provinces' | 'towns' | 'barangays' | 'streets'; id: string } | null => {
      const z = m.getZoom();
      const layers = [z >= Z_STREET && 'streets-line', z >= Z_BGY && 'barangays-fill', z >= Z_TOWN && 'towns-fill', z < Z_TOWN + 0.3 && 'provinces-fill'].filter(Boolean) as string[];
      for (const f of m.queryRenderedFeatures(pt, { layers })) {
        if (f.layer.id === 'towns-fill' && z >= 11 && f.properties.d === 1) continue; // its barangays are on top
        if (f.layer.id === 'streets-line' && Number(f.properties[live.current.group]) < 0) continue;
        return { source: f.source as 'provinces', id: String(f.properties.id) };
      }
      return null;
    };

    const track = () => {
      const b = m.getBounds();
      setVp({ z: m.getZoom(), box: [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]] });
    };

    m.on('mousemove', (e) => {
      const { index: ix, places: pl, group: g, brk: bk } = live.current;
      const hit = ix && pl ? hitAt(e.point) : null;
      if (!hit || !ix || !pl) return unhover();
      if (hovered?.id !== hit.id || hovered.source !== hit.source) {
        unhover();
        hovered = hit;
        m.setFeatureState(hovered, { hover: true });
      }
      m.getCanvas().style.cursor = 'pointer';
      tip.setLngLat(e.lngLat).setHTML(tipHtml(hit, ix, pl, g, bk)).addTo(m);
    });
    m.getCanvas().addEventListener('mouseleave', unhover);

    m.on('click', (e) => {
      const hit = hitAt(e.point);
      if (!hit) return;
      unhover();
      if (hit.source === 'streets') {
        const s = STREETS.get(hit.id);
        if (s && s.lvl === 'bgy') setSel({ level: 'barangay', id: s.bgy });
        return;
      }
      setSel({ level: hit.source === 'provinces' ? 'province' : hit.source === 'towns' ? 'town' : 'barangay', id: hit.id });
    });

    // Load the next level down for whatever is in view.
    let busy = false;
    const fill = async () => {
      const { index: ix, places: pl } = live.current;
      if (!ix || !pl || busy) return;
      busy = true;
      try {
        const z = m.getZoom();
        const b = m.getBounds();
        const box: Box = [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]];
        if (z >= Z_TOWN - 0.8) {
          const provs = SHAPES.provinces.filter((p) => overlaps(p.box, box) && !SHAPES.towns.has(p.id)).slice(0, 30);
          if (provs.length) { await Promise.all(provs.map((p) => loadTownShapes(p.id))); bump(); }
        }
        if (z >= Z_BGY - 0.6) {
          const towns = allTowns().filter((s) => overlaps(s.box, box) && !SHAPES.barangays.has(s.id) && ix.towns[s.id]).slice(0, 24);
          if (towns.length) { await Promise.all(towns.map((s) => loadBarangays(s.id))); bump(); }
        }
        if (z >= 14) {
          const bgys = allBarangays().filter((s) => overlaps(s.box, box));
          setStreetsBusy(true);
          if (await matchStreets(box, bgys)) bump();
          setStreetsBusy(false);
        }
      } catch { setStreetsBusy(false); }
      busy = false;
    };
    m.on('moveend', () => { track(); fill(); });
    m.on('idle', () => { if (!busy) fill(); });

    map.current = m;
    if (import.meta.env.DEV) (window as unknown as { __pcZonal: maplibregl.Map }).__pcZonal = m;
    return () => { setReady(false); tip.remove(); m.remove(); };
  }, []);

  // Data and colours.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !index) return;
    const towns = allTowns(), bgys = allBarangays();
    (m.getSource('provinces') as maplibregl.GeoJSONSource).setData(collection(index, SHAPES.provinces));
    (m.getSource('provinces-pt') as maplibregl.GeoJSONSource).setData(labels(SHAPES.provinces));
    (m.getSource('towns') as maplibregl.GeoJSONSource).setData(collection(index, towns));
    (m.getSource('towns-pt') as maplibregl.GeoJSONSource).setData(labels(towns));
    (m.getSource('barangays') as maplibregl.GeoJSONSource).setData(collection(index, bgys));
    (m.getSource('barangays-pt') as maplibregl.GeoJSONSource).setData(labels(bgys));
    (m.getSource('streets') as maplibregl.GeoJSONSource).setData(streetCollection());
  }, [ready, index, tick]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !index) return;
    const bf = (l: 'town' | 'barangay') => (scale === 'region' ? regionFill(group, l, index) : fillColor(group, index.breaks[l][group]));
    m.setPaintProperty('provinces-fill', 'fill-color', fillColor(group, index.breaks.province[group]));
    // A town still showing among drawn barangays takes the barangay scale, so neighbours compare.
    m.setPaintProperty('towns-fill', 'fill-color', ['step', ['zoom'], bf('town'), Z_BGY, bf('barangay')] as Paint);
    m.setPaintProperty('barangays-fill', 'fill-color', bf('barangay'));
    m.setPaintProperty('streets-line', 'line-color', bf('barangay'));
    m.setPaintProperty('streets-casing', 'line-opacity', ['case', ['<', ['get', group], 0], 0, 0.55]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, index, group, scale]);

  // After the colours above, so the dark theme swaps theirs too.
  useEffect(() => {
    if (map.current && ready) recolor(map.current, theme);
  }, [ready, theme, index, group, scale]);

  // The selected area: outline it, fly to it, and load what sits inside it.
  const selShape = useMemo(() => findShape(sel), [sel, tick]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('sel') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: selShape ? [{ type: 'Feature', geometry: selShape.geometry, properties: {} }] : [] });
  }, [ready, selShape]);

  const lastFlown = useRef<string>('');
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !index) return;
    const key = sel.level === 'country' ? 'country' : sel.id;
    if (sel.level === 'country') {
      if (lastFlown.current && lastFlown.current !== 'country') m.fitBounds(PH_BOUNDS, { padding: 16, animate: !reducedMotion(), duration: 1000 });
      lastFlown.current = key;
      return;
    }
    if (!selShape || lastFlown.current === key) return;
    lastFlown.current = key;
    const maxZoom = sel.level === 'province' ? 9.5 : sel.level === 'town' ? 12.8 : 16;
    m.fitBounds(selShape.box, { padding: 48, maxZoom, animate: !reducedMotion(), duration: 1100 });
  }, [ready, index, sel, selShape]);

  useEffect(() => {
    if (sel.level === 'province') loadTownShapes(sel.id).then(bump);
    if (sel.level === 'town') loadBarangays(sel.id).then(bump);
  }, [sel]);

  // A chosen barangay gets its streets matched even when it is too big to reach street zoom.
  useEffect(() => {
    if (sel.level !== 'barangay' || !selShape) return;
    let ok = true;
    setStreetsBusy(true);
    matchStreets(selShape.box, [selShape]).then((n) => { if (ok) { setStreetsBusy(false); if (n) bump(); } }, () => ok && setStreetsBusy(false));
    return () => { ok = false; };
  }, [sel, selShape]);

  // Hovering a row in the panel outlines that area on the map.
  const lit = useRef<{ source: string; id: string } | null>(null);
  const highlight = (source: string, id: string | null) => {
    const m = map.current;
    if (!m || !ready) return;
    if (lit.current) m.setFeatureState(lit.current, { hover: false });
    lit.current = id ? { source, id } : null;
    if (lit.current) m.setFeatureState(lit.current, { hover: true });
  };

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_clamp(400px,34vw,540px)] max-lg:grid-cols-[minmax(0,1fr)_380px] max-md:flex max-md:h-auto max-md:flex-col">
      <div className="relative min-h-0 max-md:h-[64svh] max-md:min-h-[400px]">
        <div className="absolute inset-0"><div ref={el} className="h-full w-full" role="img"
          aria-label={t('Map of BIR zonal values, shaded from green (lower) to red (higher) by the average value per square metre. The panel beside it lists the same figures.')} /></div>
        <div className="pointer-events-none absolute left-3 right-14 top-3 flex flex-col items-start gap-2 max-md:left-2 max-md:right-12 max-md:top-2">
          <fieldset className="pointer-events-auto m-0 flex min-w-0 max-w-full overflow-x-auto border border-ed-line bg-ed-paper p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <legend className="sr-only">{t('Shade the map by')}</legend>
            {GROUPS.map((g) => (
              <label key={g} title={t(GROUP_HINT[g])} className={`relative shrink-0 cursor-pointer px-3 py-1.5 text-[13px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ed-navy ${group === g ? 'bg-ed-navy-ink text-white' : 'text-ed-ink hover:bg-ed-navy-tint'}`}>
                <input type="radio" name="zv-group" value={g} checked={group === g} onChange={() => setGroup(g)} className="sr-only" />
                {t(GROUP_LABEL[g])}
              </label>
            ))}
          </fieldset>
          <ZoomHint z={zoom} busy={streetsBusy} />
        </div>
        {index && places && <Legend group={group} level={level} breaks={brk(level, midRegion)} scale={scale} setScale={setScale}
          region={level !== 'province' && midRegion ? places.regions.get(midRegion) ?? null : null} own={!!(midRegion && index.regional?.[midRegion]?.[level as 'town']?.[group])} />}
        {!index && !error && <div className="absolute inset-0 grid place-items-center"><Loading>{t('Loading zonal values…')}</Loading></div>}
        {error && <div className="absolute inset-x-4 top-16"><Note tone="error">{t('Couldn’t load the zonal values: {error}', { error })}</Note></div>}
      </div>

      <aside aria-labelledby="zv-h" className="flex min-h-0 flex-col border-l border-ed-rule bg-ed-paper max-md:border-l-0 max-md:border-t">
        {index && places
          ? <Panel index={index} places={places} sel={sel} setSel={setSel} group={group} brk={brk} highlight={highlight} tick={tick} />
          : <div className="p-5"><Loading /></div>}
      </aside>
    </div>
  );
}

function findShape(sel: Sel): Shape | undefined {
  if (sel.level === 'country') return undefined;
  if (sel.level === 'province') return SHAPES.provinces.find((s) => s.id === sel.id);
  if (sel.level === 'town') return allTowns().find((s) => s.id === sel.id);
  return allBarangays().find((s) => s.id === sel.id);
}

function tipHtml(hit: { source: string; id: string }, ix: ZonalIndex, pl: Places, g: Group, brk: (l: Level, region?: string) => number[] | null): string {
  const what = t(GROUP_LABEL[g]).toLowerCase();
  if (hit.source === 'streets') {
    const s = STREETS.get(hit.id);
    if (!s) return '';
    const st = avgIn(s.entries, g);
    const classes = [...new Set(s.entries.map((e) => e[2]))].slice(0, 6).map((c) => {
      const v = statsOf(s.entries.filter((e) => e[2] === c).map((e) => e[3]))!;
      return `${esc(c)} ${v[2] === v[3] ? php(v[2]) : `${php(v[2])}–${php(v[3])}`}`;
    }).join(' · ');
    const bgy = DOCS.get(s.town)?.b[s.bgy]?.n;
    return `<div class="pc-tip-name">${esc(s.name)}</div>` +
      (st ? `<div class="pc-tip-row"><span class="pc-tip-sw" style="background:${colorOf(st[0], brk('barangay', REGION.get(s.town)))}"></span><span><b>${php(st[0])}</b> ${esc(t('per m², {what}', { what }))}</span></div>` : '') +
      `<div class="pc-tip-none" style="margin-top:4px">${classes}</div>` +
      `<div class="pc-tip-hint">${esc(s.lvl === 'bgy' ? t('BIR schedule: “{label}”, {bgy}', { label: s.label, bgy: bgy ?? '' }) : t('Matched by name elsewhere in the town’s schedule (“{label}”)', { label: s.label }))}</div>`;
  }
  const level: Level = hit.source === 'provinces' ? 'province' : hit.source === 'towns' ? 'town' : 'barangay';
  const sh = level === 'province' ? SHAPES.provinces.find((s) => s.id === hit.id) : level === 'town' ? allTowns().find((s) => s.id === hit.id) : allBarangays().find((s) => s.id === hit.id);
  if (!sh) return '';
  const st = summaryOf(ix, sh)?.[g];
  const where = level === 'barangay' ? pl.towns.get(sh.parent)?.name : level === 'town' ? pl.provinces.get(sh.parent)?.name : pl.regions.get(sh.parent);
  const figure = st
    ? `<b>${php(st[0])}</b> ${esc(t('average per m², {what}', { what }))}<div class="pc-tip-none">${esc(t('median {med} · {n} entries', { med: php(st[1]), n: st[4].toLocaleString('en') }))}</div>`
    : `<span class="pc-tip-none">${esc(level === 'barangay' ? t('No {what} entries matched to this barangay', { what }) : t('No {what} entries', { what }))}</span>`;
  const hint = level === 'province' ? t('Click to see its towns') : level === 'town' ? t('Click to see its barangays') : t('Click for its streets and every entry');
  return `<div class="pc-tip-name">${esc(sh.name)}</div>${where ? `<div class="pc-tip-none" style="margin:-2px 0 4px">${esc(where)}</div>` : ''}` +
    `<div class="pc-tip-row"><span class="pc-tip-sw" style="background:${colorOf(st?.[0], brk(level, regionOf(sh)))}"></span><span>${figure}</span></div>` +
    `<div class="pc-tip-hint">${esc(hint)}</div>`;
}

function ZoomHint({ z, busy }: { z: number; busy: boolean }) {
  const level = z >= 14 ? t('Streets') : z >= Z_BGY ? t('Barangays') : z >= Z_TOWN ? t('Cities and municipalities') : t('Provinces');
  return (
    <p className="pointer-events-auto m-0 border border-ed-rule bg-ed-paper/95 px-2.5 py-1 text-[12px] text-ed-ink-2 shadow-[0_2px_10px_rgb(12_27_51/0.08)]">
      <span className="font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{t('Showing')}</span> {level}
      {busy && <span className="ml-2 animate-pulse text-ed-ink-3">{t('matching streets…')}</span>}
      {z < 14 && <span className="text-ed-ink-3"> · {t('zoom in for {next}', { next: z >= Z_BGY ? t('streets') : z >= Z_TOWN ? t('barangays') : t('towns') })}</span>}
    </p>
  );
}

const LEVEL_PLURAL: Record<Level, string> = { province: 'provinces', town: 'cities and municipalities', barangay: 'barangays' };

function Legend({ group, level, breaks, scale, setScale, region, own }: {
  group: Group; level: Level; breaks: number[] | null; scale: Scale; setScale: (s: Scale) => void;
  /** The region in the middle of the map, when towns or barangays are showing; own: it has its own scale. */
  region: string | null; own: boolean;
}) {
  const theme = useTheme();
  if (!breaks) return null;
  const ticks = breaks.map(phpShort);
  const labels = [t('Under {v}', { v: ticks[0] }), ...ticks.slice(1).map((x, i) => `${ticks[i]}–${x}`), t('{v} and over', { v: ticks[ticks.length - 1] })];
  const what = t(LEVEL_PLURAL[level]);
  const note = scale === 'all'
    ? t('Colours compare {level} nationwide. The greens split the cheaper half into equal groups; from yellow up, each step is the same multiple of the last, so the dearest stand apart.', { level: what })
    : level === 'province'
      ? t('Provinces are compared nationwide. Zoom in to compare towns and barangays with others in their own region.')
      : region && own
        ? t('Each region has its own scale, so colours compare {level} within their region. This is {region}.', { level: what, region })
        : region
          ? t('{region} has too few {level} with figures for a scale of its own, so these are nationwide.', { level: what, region })
          : t('Each region has its own scale, so colours compare {level} within their region.', { level: what });
  return (
    <figure className="absolute bottom-7 left-3 m-0 w-[480px] border border-ed-rule bg-ed-paper/95 px-3.5 pb-3 pt-2.5 text-ed-ink shadow-[0_2px_10px_rgb(12_27_51/0.08)] backdrop-blur-sm max-md:bottom-10 max-md:left-2 max-md:w-[calc(100%-16px)] max-md:px-3 max-md:pb-2 max-md:pt-2">
      <figcaption className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('Average zonal value per m², {what}', { what: t(GROUP_LABEL[group]).toLowerCase() })}</figcaption>
      <div className="mt-2 flex gap-[2px]" role="list" aria-label={t('Colour scale')}>
        {labels.map((l, i) => <span key={l} role="listitem" aria-label={l} title={l} className={`h-3 flex-1 ${i === 0 ? 'rounded-l-full' : ''} ${i === labels.length - 1 ? 'rounded-r-full' : ''}`} style={{ background: rampAt(i, breaks.length) }} />)}
      </div>
      {/* Every cut point on wider screens; every other one on a phone, where ten would collide. */}
      <div aria-hidden="true" className="relative mt-1 h-4 font-sans-ed text-[10px] tabular-nums tracking-[-0.02em] text-ed-ink-2">
        {ticks.map((x, i) => <span key={x} className={`absolute -translate-x-1/2 ${ticks.length > 6 && i % 2 ? 'max-md:hidden' : ''}`} style={{ left: `${((i + 1) / labels.length) * 100}%` }}>{x}</span>)}
      </div>
      <fieldset className="m-0 mt-2 flex items-center gap-2 border-0 p-0 text-[11px]">
        <legend className="float-left mr-1 p-0 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{t('Compare')}</legend>
        <span className="inline-flex border border-ed-rule">
          {(['region', 'all'] as const).map((s) => (
            <label key={s} className={`cursor-pointer px-2 py-0.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ed-navy ${scale === s ? 'bg-ed-navy-ink text-white' : 'text-ed-ink-2 hover:bg-ed-navy-tint'}`}>
              <input type="radio" name="zv-scale" value={s} checked={scale === s} onChange={() => setScale(s)} className="sr-only" />
              {s === 'all' ? t('Nationwide') : t('Per region')}
            </label>
          ))}
        </span>
      </fieldset>
      <p className="m-0 mt-1.5 text-[11px] leading-snug text-ed-ink-3 max-md:sr-only">{note}</p>
      <p className="m-0 mt-1.5 flex items-center gap-1.5 text-[11px] text-ed-ink-3">
        <span aria-hidden="true" className="font-semibold text-[#1a9850]">{t('Lower')}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-ed-rule" />
        <span aria-hidden="true" className="font-semibold text-[#c81a1c] dark:text-[#ff7a6b]">{t('Higher')}</span>
        <span aria-hidden="true" className="ml-3 inline-block h-2.5 w-4 rounded-full" style={{ background: mapColor(NO_DATA, theme) }} />{t('No figure')}
      </p>
    </figure>
  );
}

// ---- side panel -------------------------------------------------------------------------------

type Row = { id: string; name: string; st?: Stats; source: 'provinces' | 'towns' | 'barangays'; level: Level };

function Panel({ index, places, sel, setSel, group, brk, highlight, tick }: {
  index: ZonalIndex; places: Places; sel: Sel; setSel: (s: Sel) => void; group: Group; brk: (l: Level, region?: string) => number[] | null; highlight: (source: string, id: string | null) => void; tick: number;
}) {
  const [filter, setFilter] = useState('');
  useEffect(() => setFilter(''), [sel]);
  const town = sel.level === 'town' ? sel.id : sel.level === 'barangay' ? townOfBarangay(sel.id, places) : undefined;
  const doc = town ? DOCS.get(town) : undefined;
  const province = sel.level === 'province' ? sel.id : town ? places.towns.get(town)?.province : undefined;
  const region = province ? places.provinces.get(province)?.region : undefined;

  const summary: Summary | undefined = sel.level === 'country' ? index.national : sel.level === 'province' ? index.provinces[sel.id]
    : sel.level === 'town' ? index.towns[sel.id]?.s : doc?.b[sel.id]?.s;
  const st = summary?.[group];
  const title = sel.level === 'country' ? t('Philippines') : sel.level === 'province' ? places.provinces.get(sel.id)?.name
    : sel.level === 'town' ? places.towns.get(sel.id)?.name : doc?.b[sel.id]?.n ?? allBarangays().find((b) => b.id === sel.id)?.name;

  // The level below, ranked by the average for the chosen group.
  const rows: Row[] | null = useMemo(() => {
    if (sel.level === 'country') {
      return [...places.provinces].map(([id, p]) => ({ id, name: p.name, st: index.provinces[id]?.[group], source: 'provinces' as const, level: 'province' as const }));
    }
    if (sel.level === 'province') {
      return (places.provinces.get(sel.id)?.towns ?? []).map((id) => ({ id, name: places.towns.get(id)?.name ?? id, st: index.towns[id]?.s[group], source: 'towns' as const, level: 'town' as const }));
    }
    if (sel.level === 'town') {
      if (!DOCS.has(sel.id)) return null;
      const d = DOCS.get(sel.id);
      const shapes = SHAPES.barangays.get(sel.id) ?? [];
      const ids = new Set([...shapes.map((s) => s.id), ...Object.keys(d?.b ?? {})]);
      return [...ids].map((id) => ({ id, name: d?.b[id]?.n ?? shapes.find((s) => s.id === id)?.name ?? id, st: d?.b[id]?.s[group], source: 'barangays' as const, level: 'barangay' as const }));
    }
    return [];
    // tick: town files arrive asynchronously
  }, [sel, group, index, places, tick]);
  const ranked = useMemo(() => (rows ?? [])
    .filter((r) => !filter || r.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (b.st?.[0] ?? -1) - (a.st?.[0] ?? -1) || a.name.localeCompare(b.name)), [rows, filter]);
  const max = Math.max(...ranked.map((r) => r.st?.[0] ?? 0), 1);
  const withFigure = (rows ?? []).filter((r) => r.st).length;
  const childName = sel.level === 'country' ? t('Provinces and districts') : sel.level === 'province' ? t('Cities and municipalities') : t('Barangays');

  const crumbs: { label: string; to?: Sel }[] = [{ label: t('Philippines'), to: { level: 'country' } }];
  if (region) crumbs.push({ label: places.regions.get(region) ?? region });
  if (province) crumbs.push({ label: places.provinces.get(province)?.name ?? province, to: { level: 'province', id: province } });
  if (town && sel.level === 'barangay') crumbs.push({ label: places.towns.get(town)?.name ?? town, to: { level: 'town', id: town } });

  const revision = town ? index.towns[town]?.y : undefined;
  const what = t(GROUP_LABEL[group]).toLowerCase();

  return (
    <>
      <div className="border-b border-ed-rule px-5 pb-4 pt-5">
        <nav aria-label={t('Map level')} className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-sans-ed text-[13px] text-ed-ink-3">
          {crumbs.map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              {i > 0 && <span aria-hidden="true">›</span>}
              {c.to && (sel.level !== c.to.level || (c.to.level !== 'country' && sel.level !== 'country' && sel.id !== c.to.id))
                ? <button type="button" onClick={() => setSel(c.to!)} className="cursor-pointer border-0 bg-transparent p-0 text-ed-navy underline underline-offset-2 hover:text-ed-navy-ink dark:hover:text-ed-ink">{c.label}</button>
                : <span>{c.label}</span>}
            </span>
          ))}
        </nav>
        <p className="m-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{sel.level === 'country' ? t('Nationwide') : t(LEVEL_NAME[sel.level])}</p>
        <h2 id="zv-h" className="m-0 mt-1 font-serif-ed text-[24px] font-bold leading-tight tracking-[-0.01em] text-ed-ink">{title ?? '…'}</h2>
        <dl className="m-0 mt-4 grid grid-cols-3 gap-3">
          <Tile label={t('Average / m²')} value={st ? phpShort(st[0]) : '–'} swatch={st && sel.level !== 'country' ? colorOf(st[0], brk(sel.level, region)) : undefined} />
          <Tile label={t('Median / m²')} value={st ? phpShort(st[1]) : '–'} />
          <Tile label={t('Entries')} value={st ? st[4].toLocaleString('en') : '–'} />
        </dl>
        <p className="m-0 mt-3 text-[12px] leading-snug text-ed-ink-3">
          {st
            ? t('{what} zonal values from {min} to {max} per m². {hint}.', { what: t(GROUP_LABEL[group]), min: php(st[2]), max: php(st[3]), hint: t(GROUP_HINT[group]) })
            : sel.level === 'barangay'
              ? t('No {what} entries in the BIR schedule are matched to this barangay. The town’s schedule may list them under a zone or sitio name instead; see the entries below.', { what })
              : t('No {what} entries here.', { what })}
          {revision ? ` ${t('Newest revision in force: {y}.', { y: revision })}` : ''}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {sel.level === 'barangay' && (doc === undefined ? <div className="p-5"><Loading /></div> : doc ? <BarangayEntries doc={doc} id={sel.id} group={group} breaks={brk('barangay', region)} /> : <div className="p-5"><Note>{t('No zonal value file for this town.')}</Note></div>)}
        {sel.level === 'town' && doc && <TownSources doc={doc} />}
        {sel.level !== 'barangay' && (
          <>
            <div className="flex items-baseline justify-between gap-3 px-5 pb-2 pt-4">
              <h3 className="m-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.16em] text-ed-ink-3">{t('{level}, by average {what} value', { level: childName, what })}</h3>
              {rows && <span className="shrink-0 text-[12px] text-ed-ink-3">{t('{n} of {total} with figures', { n: withFigure, total: rows.length })}</span>}
            </div>
            {rows && rows.length > 12 && (
              <div className="px-5 pb-2">
                <label className="sr-only" htmlFor="zv-filter">{t('Filter the list')}</label>
                <input id="zv-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('Filter {level}…', { level: childName.toLowerCase() })}
                  className="w-full border border-ed-rule-strong bg-ed-paper px-3 py-1.5 text-[14px] text-ed-ink placeholder:text-ed-ink-3 focus:border-ed-navy" />
              </div>
            )}
            <div className="px-3 pb-4">
              {!rows ? <Loading>{t('Loading barangays…')}</Loading> : (
                <ul className="m-0 list-none p-0">
                  {ranked.map((r) => (
                    <li key={r.id} className="border-b border-ed-rule">
                      <button type="button" onClick={() => { highlight(r.source, null); setSel({ level: r.level, id: r.id }); }}
                        onMouseEnter={() => highlight(r.source, r.id)} onMouseLeave={() => highlight(r.source, null)} onFocus={() => highlight(r.source, r.id)} onBlur={() => highlight(r.source, null)}
                        className="block w-full cursor-pointer border-0 bg-transparent px-2 py-2 text-left text-[14px] text-ed-ink hover:bg-ed-navy-tint focus-visible:bg-ed-navy-tint">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate">{r.name}</span>
                          <span className="shrink-0 font-medium tabular-nums text-ed-ink">{r.st ? php(r.st[0]) : <span className="text-ed-ink-3">–</span>}</span>
                        </span>
                        <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ed-paper-3">
                          <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${r.st ? Math.max((r.st[0] / max) * 100, 2) : 0}%`, background: colorOf(r.st?.[0], brk(r.level, region)) }} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {sel.level === 'town' && doc && <UnplacedZones doc={doc} group={group} breaks={brk('barangay', region)} />}
          </>
        )}
      </div>

      <div className="border-t border-ed-rule px-5 py-3">
        <p className="m-0 mb-2 text-[12px] leading-snug text-ed-ink-3">
          {t('Zonal values are what the BIR uses as the minimum value of land for taxes on sales and transfers, revised per town every few years. They are not market prices and often trail them. Averages are of the schedule entries, so a town with many commercial streets counts each one.')}
        </p>
        <SourceLine sources={[BIR_SRC, BOUNDARY_SRC, ...(sel.level === 'barangay' ? [OSM_SRC] : [])]} />
      </div>
    </>
  );
}

const Tile = ({ label, value, swatch }: { label: string; value: string; swatch?: string }) => (
  <div className="min-w-0 border-t-2 border-ed-line pt-2">
    <dt className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-3">{label}</dt>
    <dd className="m-0 mt-1 flex items-center gap-2 font-serif-ed text-[20px] font-bold leading-none tabular-nums text-ed-ink">
      {swatch && <span aria-hidden="true" className="inline-block size-3 shrink-0 rounded-sm" style={{ background: swatch }} />}
      {value}
    </dd>
  </div>
);

function TownSources({ doc }: { doc: TownDoc }) {
  return (
    <div className="border-b border-ed-rule px-5 py-3 text-[13px] leading-snug text-ed-ink-2">
      <p className="m-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('Schedule in force')}</p>
      <ul className="m-0 mt-1.5 list-none p-0">
        {doc.src.map((s, i) => (
          <li key={i} className="mt-1">
            <span className="font-medium text-ed-ink">{s.do || s.sheet}</span>, {s.rdo}{' '}
            <a href={s.url} className="text-ed-navy underline underline-offset-2" rel="noreferrer">{t('BIR file')} ↗</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A table of schedule entries: street, vicinity, class, value, with the worksheet row as source. */
function EntryTable({ zone, doc, group, onlyGroup, breaks }: { zone: Zone; doc: TownDoc; group: Group; onlyGroup: boolean; breaks: number[] | null }) {
  const rows = filled(zone).filter(({ e }) => !onlyGroup || inGroup(e[2], group));
  if (!rows.length) return null;
  return (
    <table className="w-full border-collapse text-[13px]">
      <thead>
        <tr className="border-b border-ed-rule-strong">
          <th scope="col" className="py-1.5 pr-2 text-left font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{t('Street or area')}</th>
          <th scope="col" className="py-1.5 pr-2 text-left font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{t('Class')}</th>
          <th scope="col" className="py-1.5 text-right font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{t('₱ / m²')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ street, vicinity, e, carried }, i) => {
          const src = doc.src[e[4]];
          return (
            <tr key={i} className="border-b border-ed-rule align-top">
              <td className="py-1.5 pr-2">
                <span className={carried ? 'text-ed-ink-3' : 'text-ed-ink'}>{street || <span className="text-ed-ink-3">{t('(whole zone)')}</span>}</span>
                {vicinity && <span className="block text-[12px] text-ed-ink-3">{vicinity}</span>}
              </td>
              <td className="py-1.5 pr-2" title={className(e[2])}><span className="font-mono-ed text-[12px]">{e[2]}</span></td>
              <td className="py-1.5 text-right tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  {inGroup(e[2], group) && <span aria-hidden="true" className="inline-block size-2 rounded-sm" style={{ background: colorOf(e[3], breaks) }} />}
                  <a href={src?.url} rel="noreferrer" title={t('{workbook}, {sheet}, row {row}', { workbook: src?.workbook ?? '', sheet: src?.sheet ?? '', row: e[5] })} className="text-ed-ink no-underline hover:underline">{php(e[3])}</a>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function BarangayEntries({ doc, id, group, breaks }: { doc: TownDoc; id: string; group: Group; breaks: number[] | null }) {
  const [onlyGroup, setOnlyGroup] = useState(false);
  const zones = doc.z.filter((z) => z.b === id);
  const streets = [...STREETS.values()].filter((s) => s.bgy === id && s.lvl === 'bgy');
  const named = new Set(streets.map((s) => s.label));
  const total = zones.reduce((n, z) => n + z.r.length, 0);
  return (
    <div className="px-5 pb-4 pt-4">
      <p className="m-0 text-[13px] leading-snug text-ed-ink-2">
        {zones.length
          ? t('{n} entries in the BIR schedule for this barangay.', { n: total.toLocaleString('en') })
          : t('The BIR schedule lists nothing under this barangay’s name. Its streets may sit under a zone or sitio name in the town’s schedule.')}
        {' '}{named.size ? t('{n} of its streets are drawn on the map from OpenStreetMap.', { n: named.size }) : zones.length ? t('Street names that match OpenStreetMap are drawn on the map when you zoom in.') : ''}
      </p>
      {zones.length > 0 && (
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-[13px] text-ed-ink-2">
          <input type="checkbox" checked={onlyGroup} onChange={(e) => setOnlyGroup(e.target.checked)} />
          {t('Only {what} entries', { what: t(GROUP_LABEL[group]).toLowerCase() })}
        </label>
      )}
      {zones.map((z, i) => (
        <div key={i} className="mt-4">
          {(zones.length > 1 || z.x) && (
            <p className="m-0 mb-1 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-3">
              {z.l}
              {z.x && <span className="ml-1.5 normal-case tracking-normal" title={t('The BIR file wasn’t matched to this barangay in the source data; PlaceCheck placed it here because the zone label names this barangay and no other in the town.')}>· {t('placed by its label')}</span>}
            </p>
          )}
          <EntryTable zone={z} doc={doc} group={group} onlyGroup={onlyGroup} breaks={breaks} />
        </div>
      ))}
      <SourceNote doc={doc} />
    </div>
  );
}

const ZONE_WHY: Record<string, string> = {
  u: 'Not matched to a barangay', p: 'Town unresolved', c: 'Covers several barangays', a: 'More than one barangay by that name', n: 'No barangay named',
};

/** Entries whose zone label names no single barangay of the town: listed by their BIR label, not drawn. */
function UnplacedZones({ doc, group, breaks }: { doc: TownDoc; group: Group; breaks: number[] | null }) {
  const zones = doc.z.filter((z) => !z.b);
  const [open, setOpen] = useState<number | null>(null);
  if (!zones.length) return null;
  const n = zones.reduce((t, z) => t + z.r.length, 0);
  return (
    <div className="border-t border-ed-rule px-5 pb-4 pt-4">
      <h3 className="m-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.16em] text-ed-ink-3">{t('Zones not matched to one barangay')}</h3>
      <p className="m-0 mt-1 text-[12px] leading-snug text-ed-ink-3">{t('{n} entries under {z} zone labels that don’t name a single barangay. They count towards the town’s figures but aren’t drawn.', { n: n.toLocaleString('en'), z: zones.length })}</p>
      <ul className="m-0 mt-2 list-none p-0">
        {zones.map((z, i) => {
          const st = statsOf(z.r.filter((e) => inGroup(e[2], group)).map((e) => e[3]));
          return (
            <li key={i} className="border-b border-ed-rule">
              <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="flex w-full cursor-pointer items-baseline justify-between gap-3 border-0 bg-transparent px-0 py-2 text-left text-[13px] text-ed-ink hover:text-ed-navy">
                <span className="min-w-0">{z.l || t('(no label)')}<span className="block text-[11px] text-ed-ink-3">{t(ZONE_WHY[z.m ?? 'u'] ?? ZONE_WHY.u)} · {t('{n} entries', { n: z.r.length })}</span></span>
                <span className="shrink-0 tabular-nums">{st ? php(st[0]) : '–'}</span>
              </button>
              {open === i && <div className="pb-3"><EntryTable zone={z} doc={doc} group={group} onlyGroup={false} breaks={breaks} /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SourceNote({ doc }: { doc: TownDoc }): ReactNode {
  return (
    <p className="m-0 mt-4 text-[12px] leading-snug text-ed-ink-3">
      {t('From {list}. Each value links to the BIR file it comes from; hover it for the worksheet and row. Grey street names repeat the row above, as the schedule does.', {
        list: doc.src.map((s) => `${s.do || s.sheet} (${s.rdo})`).join('; '),
      })}
    </p>
  );
}
