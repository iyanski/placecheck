// Home page map: every province and district shaded by schools, amenities, hospitals, regional crime
// (CrimeWatch, region level only) or population density,
// with a panel that ranks them. Pick a province to see its cities and municipalities; pick a town
// for its Places page. Loaded lazily (MapLibre is large) and never prerendered.
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadFeatures, pad, type Feat } from '../lib/boundaries';
import { cachedJson } from '../lib/http';
import { fmt } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { placesUrl } from '../lib/urls';
import { useTheme } from '../lib/theme';
import { mapColor, recolor } from './mapStyle';
import { CW, crimeByRegion, regionUrl, type CrimeLayer } from '../lib/crimewatch';
import { regions as loadRegions } from '../lib/directory';
import { BOUNDARY_SRC, CENSUS_SRC, CW_SRC, HEALTH_SRC, OSM_SRC, SAE_SRC } from '../lib/sources';
import { Loading, Note, SourceLine } from './ui';
import { geoRank } from '../lib/regions';
import { t } from '../i18n';

maplibregl.setWorkerUrl(workerUrl);

// ---- data -----------------------------------------------------------------------------------

/** [population 2020, poverty %, year, share of population the poverty figure covers] */
type Agg = [number | null, number?, number?, number?];
type MapDoc = { years: number[]; national: Agg; provinces: Record<string, Agg>; towns: Record<string, Agg> };

export type Metric = 'schools' | 'hospitals' | 'health' | 'amenities' | 'poverty' | 'crime' | 'density';
const FACILITY: Metric[] = ['schools', 'hospitals', 'health', 'amenities'];
// Amenities are too thinly mapped in OpenStreetMap outside cities (about 380 towns have none), so
// they are counted but not shown. Health comes from the critical-facilities set when the file has it.
const shownFacilities = (d: FacDoc | null): Metric[] => (d ? (d.kinds.includes('hospitals') ? ['schools', 'amenities', 'hospitals'] : ['schools']) : []);

/** Facilities per area, in the order of kinds: schools, health facilities, amenities, hospitals. */
type FacDoc = { kinds: string[]; breaks: Record<string, number[] | null>; towns: Record<string, number[]>; provinces: Record<string, number[]> };
let FAC: FacDoc | null = null;
const rawCount = (row: number[] | undefined, m: Metric) => { const i = FAC?.kinds.indexOf(m) ?? -1; return i < 0 ? undefined : row?.[i]; };
/** Amenities, as the report lists them: health facilities (critical-facilities) plus OSM pharmacies, markets, supermarkets, malls, banks, police and fire stations. */
const countOf = (row: number[] | undefined, m: Metric) => (m === 'amenities' && FAC?.kinds.includes('hospitals') ? (rawCount(row, 'health') ?? 0) + (rawCount(row, 'amenities') ?? 0) : rawCount(row, m));
const facCount = (a: Area, m: Metric) => countOf(FAC?.towns[a.id] ?? FAC?.provinces[a.id], m);

/** One shaded area, as the map and the panel both see it. */
type Area = { id: string; name: string; region: string; km2: number; pop: number | null; pi?: number; year?: number; cover?: number; geometry: GeoJSON.Geometry };

/** CrimeWatch's index crime rate per region, fetched when the Crime layer is first picked. */
let CRIME: CrimeLayer | null = null;
const crimeScale = (c: CrimeLayer, breaks: number[]): Scale => ({
  ...facilityScale(breaks, t('{label}, {period}, by region', { label: t(c.label), period: c.period }), 'crime rate'),
  unit: (v) => (v >= 10 ? v.toFixed(0) : v.toFixed(1)),
});

function value(a: Area, m: Metric): number | undefined {
  if (m === 'poverty') return a.pi;
  if (m === 'crime') return CRIME?.regions[a.region];
  if (m === 'density') return a.pop != null && a.km2 > 0 ? a.pop / a.km2 : undefined;
  const c = facCount(a, m);
  return c != null && a.pop ? (c / a.pop) * 1e4 : undefined;
}

// Sequential single-hue scale, light to dark, checked with the dataviz palette validator.
const COLORS = ['#84b9f3', '#4f9aec', '#2370cd', '#1757ac', '#0e3d7e'];
const NO_DATA = '#d3d9e2';
/** title and short are English (translated where shown); the legend's class labels come from the ticks. */
type Scale = { breaks: number[]; ticks: string[]; title: string; short: string; unit: (v: number) => string };
const per10k = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));
const num = (v: number) => String(Number(v.toPrecision(3)));
const facilityScale = (breaks: number[], title: string, short: string): Scale => ({
  breaks,
  ticks: breaks.map(num),
  title, short, unit: per10k,
});
const SCALE: Record<Metric, Scale> = {
  // Facility breaks are replaced by the data's own quintiles when facilities.json loads.
  schools: facilityScale([2, 4, 6, 8], 'Schools per 10,000 people', 'schools'),
  hospitals: facilityScale([0.1, 0.2, 0.4, 0.8], 'Hospitals per 10,000 people', 'hospitals'),
  health: facilityScale([1, 2, 3, 4], 'Health facilities per 10,000 people', 'health facilities'),
  amenities: facilityScale([1, 2, 4, 8], 'Amenities per 10,000 people', 'amenities'),
  poverty: {
    breaks: [5, 10, 20, 30],
    ticks: ['5%', '10%', '20%', '30%'],
    title: 'Poverty incidence',
    short: 'poverty',
    unit: (v) => `${v.toFixed(1)}%`,
  },
  crime: facilityScale([20, 40, 60, 80], 'Index crimes per 100,000 people, by region', 'crime rate'),
  density: {
    breaks: [100, 300, 1000, 5000],
    ticks: ['100', '300', '1,000', '5,000'],
    title: 'People per km²',
    short: 'density',
    unit: (v) => fmt.format(Math.round(v)),
  },
};

const PH_BOUNDS: maplibregl.LngLatBoundsLike = [[116.9, 4.6], [126.6, 21.1]];

const loadDoc = () => cachedJson<MapDoc>('/data/map/places.json');
/** Optional: built on demand (npm run data -- facilities). Without it the facility layers are hidden. */
const loadFac = () => cachedJson<FacDoc>('/data/map/facilities.json').then((d) => {
  FAC = d;
  for (const m of FACILITY) { const b = d.breaks[m]; if (b?.length === 4) SCALE[m] = facilityScale(b, SCALE[m].title, SCALE[m].short); }
  return d;
}, () => null);

/** Readable class breaks at the 20/40/60/80th percentiles of the town rates (as scripts/lib/facilities.mjs does). */
function quintileBreaks(rates: number[]): number[] | null {
  const v = rates.filter((x) => x > 0).sort((a, b) => a - b);
  if (v.length < 10) return null;
  const ladder = [-2, -1, 0, 1, 2, 3].flatMap((e) => [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8].map((x) => Number((x * 10 ** e).toPrecision(3))));
  const out: number[] = [];
  for (const q of [0.2, 0.4, 0.6, 0.8]) {
    const t = v[Math.floor(q * (v.length - 1))];
    let i = ladder.reduce((b, x, j) => (Math.abs(Math.log(x / t)) < Math.abs(Math.log(ladder[b] / t)) ? j : b), 0);
    while (out.length && ladder[i] <= out[out.length - 1]) i++;
    out.push(ladder[i]);
  }
  return out;
}
const LABEL: Record<Metric, string> = { schools: 'Schools', hospitals: 'Hospitals', health: 'Health facilities', amenities: 'Amenities', poverty: 'Poverty', crime: 'Crime', density: 'Density' };

async function loadProvinces(doc: MapDoc): Promise<Area[]> {
  const regions = [...new Set(Object.keys(doc.provinces).map((c) => c.slice(0, 2)))];
  const files = await Promise.all(regions.map((r) => loadFeatures(`regions/lowres/provdists-region-${Number(r + '00000000')}.topo.0.001.json`)));
  return files.flat().map((f) => toArea(f, 'adm2', doc.provinces));
}

async function loadTowns(doc: MapDoc, province: Area): Promise<Area[]> {
  const n = Number(province.id);
  const feats = await loadFeatures(`provdists/lowres/municities-provdist-${n}.topo.0.001.json`)
    .catch(() => loadFeatures(`provdists/medres/municities-provdist-${n}.topo.0.01.json`));
  return feats.map((f) => ({ ...toArea(f, 'adm3', doc.towns), region: province.region }));
}

function toArea(f: Feat, level: 'adm2' | 'adm3', figures: Record<string, Agg>): Area {
  const p = f.properties;
  const id = pad(p[`${level}_psgc`]);
  const [pop = null, pi, year, cover] = figures[id] ?? [];
  return { id, name: tidy(String(p[`${level}_en`])), region: pad(p.adm1_psgc ?? 0), km2: Number(p.area_km2) || 0, pop, pi, year, cover, geometry: f.geometry };
}

/** "NCR, Fourth District (Not a Province)" -> "NCR Fourth District". */
const tidy = (s: string) => s.replace(/\s*\(Not a Province\)/i, '').replace(/^NCR, /, 'NCR ').replace(/^NCR City of Manila, First District/, 'Manila (NCR First District)');

function bbox(g: GeoJSON.Geometry): [[number, number], [number, number]] {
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

/**
 * One label point per area, on its largest island: the middle of the widest horizontal run through
 * that island's middle. Labelling the polygons directly repeats a name on every island.
 */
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
      const [x1, y1] = ring[i], [x2, y2] = ring[j];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > width) { width = xs[i + 1] - xs[i]; pick = [(xs[i] + xs[i + 1]) / 2, y]; }
  }
  return pick;
}

const labels = (areas: Area[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: areas.flatMap((a) => { const pt = labelPoint(a.geometry); return pt ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: pt }, properties: { id: a.id, name: a.name } }] : []; }),
});

const fc = (areas: Area[], m: Metric): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: areas.map((a) => ({ type: 'Feature', geometry: a.geometry, properties: { id: a.id, name: a.name, v: value(a, m) ?? -1 } })),
});

const fill = (m: Metric): maplibregl.ExpressionSpecification => {
  const { breaks } = SCALE[m];
  return ['case', ['<', ['get', 'v'], 0], NO_DATA, ['step', ['get', 'v'], COLORS[0], breaks[0], COLORS[1], breaks[1], COLORS[2], breaks[2], COLORS[3], breaks[3], COLORS[4]]];
};

// Label glyphs: OpenMapTiles' fonts, served from GitHub like the boundary files.
const GLYPHS = 'https://raw.githubusercontent.com/openmaptiles/fonts/gh-pages/{fontstack}/{range}.pbf';
const INK = '#0c1b33';
const colorOf = (v: number | undefined, m: Metric) => (v == null ? NO_DATA : COLORS[classOf(v, SCALE[m].breaks)]);

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- component ------------------------------------------------------------------------------

export default function ExploreMap({ actions }: { actions?: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const theme = useTheme();
  const [doc, setDoc] = useState<MapDoc | null>(null);
  const [provinces, setProvinces] = useState<Area[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>('density');
  const [crime, setCrime] = useState<{ layer: CrimeLayer; names: Record<string, string> } | 'loading' | 'error' | null>(null);
  const [shown, setShown] = useState<Metric[]>([]);
  const [selected, setSelected] = useState<Area | null>(null);
  const [towns, setTowns] = useState<Area[] | null>(null);
  // The layer row scrolls on a phone; fade its right edge while more layers sit off-screen.
  const tabs = useRef<HTMLFieldSetElement>(null);
  const [more, setMore] = useState(false);
  const edge = () => {
    const f = tabs.current;
    if (f) setMore(f.scrollLeft + f.clientWidth < f.scrollWidth - 4);
  };
  useEffect(() => {
    edge();
    addEventListener('resize', edge);
    return () => removeEventListener('resize', edge);
  }, [shown]);

  // Handlers registered once read the latest state through this ref.
  const live = useRef({ selected, towns, provinces, metric });
  live.current = { selected, towns, provinces, metric };

  useEffect(() => {
    Promise.all([loadDoc(), loadFac()]).then(async ([d, f]) => {
      const sh = shownFacilities(f);
      if (f?.kinds.includes('hospitals')) {
        const b = quintileBreaks(Object.entries(f.towns).flatMap(([c, row]) => { const pop = d.towns[c]?.[0], n = countOf(row, 'amenities'); return pop && n != null ? [(n / pop) * 1e4] : []; }));
        if (b) SCALE.amenities = facilityScale(b, SCALE.amenities.title, SCALE.amenities.short);
      }
      if (sh.length) { setShown(sh); setMetric('schools'); }
      setDoc(d);
      setProvinces(await loadProvinces(d));
    }).catch((e: Error) => setError(e.message));
  }, []);

  // Crime comes live from CrimeWatch, only once someone asks for it.
  useEffect(() => {
    if (metric !== 'crime' || crime) return;
    setCrime('loading');
    Promise.all([crimeByRegion(), loadRegions().catch(() => [])]).then(([layer, rs]) => {
      if (!layer) return setCrime('error');
      const b = quintileBreaks(Object.values(layer.regions));
      CRIME = layer;
      SCALE.crime = crimeScale(layer, b ?? SCALE.crime.breaks);
      setCrime({ layer, names: Object.fromEntries(rs.map((r) => [r.psgc, r.name])) });
    }, () => setCrime('error'));
  }, [metric, crime]);

  useEffect(() => {
    if (!selected || !doc) { setTowns(null); return; }
    let ok = true;
    setTowns(null);
    loadTowns(doc, selected).then((t) => ok && setTowns(t), (e: Error) => ok && setError(e.message));
    return () => { ok = false; };
  }, [selected, doc]);

  // Map setup, once.
  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'sea', type: 'background', paint: { 'background-color': '#f1f5fa' } }] },
      bounds: PH_BOUNDS,
      fitBoundsOptions: { padding: 16 },
      minZoom: 4,
      maxZoom: 12,
      cooperativeGestures: true,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: false,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'pc-tip', offset: 12, maxWidth: '260px' });
    let hovered: { source: string; id: string } | null = null;
    const unhover = () => {
      if (hovered) m.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: false });
      hovered = null;
      tip.remove();
      m.getCanvas().style.cursor = '';
    };

    m.on('load', () => {
      const hover = ['boolean', ['feature-state', 'hover'], false] as maplibregl.ExpressionSpecification;
      for (const source of ['provinces', 'towns', 'provinces-pt', 'towns-pt']) m.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' });
      // A soft shadow under the islands lifts them off the sea.
      m.addLayer({ id: 'land-shadow', type: 'line', source: 'provinces', paint: { 'line-color': 'rgba(8, 40, 110, 0.14)', 'line-width': 3, 'line-blur': 3, 'line-translate': [0, 1.5] } });
      for (const source of ['provinces', 'towns']) {
        const towns = source === 'towns';
        m.addLayer({ id: `${source}-fill`, type: 'fill', source, paint: { 'fill-color': fill('poverty'), 'fill-opacity': ['case', hover, 0.78, 1], 'fill-opacity-transition': { duration: 150 } } });
        m.addLayer({ id: `${source}-line`, type: 'line', source, paint: { 'line-color': '#ffffff', 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], towns ? 7 : 5, towns ? 0.4 : 0.5, towns ? 11 : 9, towns ? 1.4 : 1.8] } });
        m.addLayer({ id: `${source}-hover`, type: 'line', source, paint: { 'line-color': INK, 'line-width': ['case', hover, 2, 0] } });
      }
      const label = (source: string, minzoom: number, size: [number, number]): maplibregl.SymbolLayerSpecification => ({
        id: `${source}-label`, type: 'symbol', source: `${source}-pt`, minzoom,
        layout: {
          'text-field': ['get', 'name'], 'text-font': ['Open Sans Semibold'], 'text-max-width': 7, 'text-padding': 6,
          'text-size': ['interpolate', ['linear'], ['zoom'], minzoom, size[0], minzoom + 3, size[1]],
        },
        paint: { 'text-color': INK, 'text-halo-color': 'rgba(255, 255, 255, 0.92)', 'text-halo-width': 1.4, 'text-halo-blur': 0.5 },
      });
      m.addLayer(label('provinces', 6.3, [10, 13]));
      m.addLayer(label('towns', 7, [10, 12.5]));
      setReady(true);
    });

    const areaAt = (e: maplibregl.MapMouseEvent) => {
      const layers = live.current.towns ? ['towns-fill', 'provinces-fill'] : ['provinces-fill'];
      const f = m.queryRenderedFeatures(e.point, { layers })[0];
      if (!f) return null;
      const source = f.source;
      const list = source === 'towns' ? live.current.towns : live.current.provinces;
      const a = list?.find((x) => x.id === f.properties.id);
      return a ? { source, a } : null;
    };

    m.on('mousemove', (e) => {
      const hit = areaAt(e);
      if (!hit || (hit.source === 'provinces' && hit.a.id === live.current.selected?.id)) return unhover();
      if (hovered?.id !== hit.a.id) {
        unhover();
        hovered = { source: hit.source, id: hit.a.id };
        m.setFeatureState(hovered, { hover: true });
      }
      m.getCanvas().style.cursor = 'pointer';
      const { metric: mt } = live.current;
      const v = value(hit.a, mt);
      const level = hit.source === 'provinces' ? 'province' : 'town';
      const sc = SCALE[mt];
      const figure = v == null
        ? `<span class="pc-tip-none">${esc(mt === 'poverty' ? t('No PSA estimate') : mt === 'crime' ? t('No CrimeWatch figure for this region') : t('No census figure'))}</span>`
        : mt === 'crime' ? `${esc(t('{v} index crimes per 100,000', { v: '\u0000' })).replace('\u0000', `<b>${sc.unit(v)}</b>`)} <span class="pc-tip-none">(${esc(t('whole region, {period}', { period: CRIME?.period ?? '' }))})</span>`
        : mt === 'poverty' ? `<b>${sc.unit(v)}</b> ${esc(t('poverty'))}${hit.a.year ? `, ${hit.a.year}` : ''}${level === 'province' ? ` (${esc(t('town average'))})` : ''}`
        : mt === 'density' ? `<b>${sc.unit(v)}</b> ${esc(t('people per km²'))}`
        : `${esc(t('{v} {what} per 10,000 people', { v: '\u0000', what: t(sc.short) })).replace('\u0000', `<b>${sc.unit(v)}</b>`)} <span class="pc-tip-none">(${esc(t('{n} mapped', { n: fmt.format(facCount(hit.a, mt) ?? 0) }))})</span>`;
      tip.setLngLat(e.lngLat).setHTML(
        `<div class="pc-tip-name">${esc(hit.a.name)}</div>` +
        `<div class="pc-tip-row"><span class="pc-tip-sw" style="background:${colorOf(v, mt)}"></span><span>${figure}</span></div>` +
        `<div class="pc-tip-hint">${esc(mt === 'crime' ? t('PNP publishes crime by region only') : level === 'province' ? t('Click to see its towns') : t('Click for census figures and area reports'))}</div>`,
      ).addTo(m);
    });
    m.getCanvas().addEventListener('mouseleave', unhover);

    m.on('click', (e) => {
      const hit = areaAt(e);
      if (!hit) return;
      unhover();
      if (hit.source === 'towns') {
        const p = live.current.selected;
        if (p) navigate(placesUrl(p.region, p.id, hit.a.id));
      } else if (hit.a.id !== live.current.selected?.id) setSelected(hit.a);
    });

    map.current = m;
    if (import.meta.env.DEV) (window as unknown as { __pcExplore: maplibregl.Map }).__pcExplore = m;
    return () => { setReady(false); tip.remove(); m.remove(); };
  }, []);

  // Data and colours.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('provinces') as maplibregl.GeoJSONSource).setData(fc(provinces ?? [], metric));
    (m.getSource('provinces-pt') as maplibregl.GeoJSONSource).setData(labels(provinces ?? []));
    (m.getSource('towns') as maplibregl.GeoJSONSource).setData(fc(towns ?? [], metric));
    (m.getSource('towns-pt') as maplibregl.GeoJSONSource).setData(labels(towns ?? []));
    m.setPaintProperty('towns-fill', 'fill-color', fill(metric));
    // While a province is open, the rest of the country fades back.
    m.setPaintProperty('provinces-fill', 'fill-color', selected ? '#dde3ec' : fill(metric));
    m.setPaintProperty('provinces-fill', 'fill-opacity', selected ? ['case', ['==', ['get', 'id'], selected.id], 0, ['boolean', ['feature-state', 'hover'], false], 0.7, 1] : ['case', ['boolean', ['feature-state', 'hover'], false], 0.78, 1]);
    m.setFilter('provinces-label', selected ? ['!=', ['get', 'id'], selected.id] : null);
    m.setPaintProperty('provinces-label', 'text-color', selected ? '#5b6577' : INK);
    m.setPaintProperty('land-shadow', 'line-opacity', selected ? 0.5 : 1);
    recolor(m, theme);
  }, [ready, provinces, towns, metric, selected, crime, theme]);

  // Camera.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const animate = !reducedMotion();
    if (selected) m.fitBounds(bbox(selected.geometry), { padding: 48, maxZoom: 10, animate, duration: 1100 });
    else m.fitBounds(PH_BOUNDS, { padding: 16, animate, duration: 1100 });
  }, [ready, selected]);

  const level: Area[] | null = selected ? towns : provinces;
  // crime is a dependency because loading it fills the module-level CRIME that value() reads.
  const ranked = useMemo(() => (level ?? []).map((a) => ({ a, v: value(a, metric) })).sort((x, y) => (y.v ?? -1) - (x.v ?? -1) || x.a.name.localeCompare(y.a.name)), [level, metric, crime]);
  const crimeRows = useMemo(() => (crime && typeof crime === 'object'
    ? Object.entries(crime.layer.regions).map(([psgc, v]) => ({ psgc, v, name: crime.names[psgc] ?? psgc })).sort((x, y) => geoRank(x.psgc) - geoRank(y.psgc)) : []), [crime]);
  const max = Math.max(...ranked.map((r) => r.v ?? 0), 1);
  const headline = selected ? { pop: selected.pop, km2: selected.km2, pi: selected.pi, year: selected.year, cover: selected.cover } : doc && provinces ? { pop: doc.national[0], km2: provinces.reduce((t, p) => t + p.km2, 0) } : null;
  const scale = SCALE[metric];

  // Hovering a row in the list outlines that area on the map.
  const lit = useRef<{ source: string; id: string } | null>(null);
  const highlight = (id: string | null) => {
    const m = map.current;
    if (!m || !ready) return;
    if (lit.current) m.setFeatureState(lit.current, { hover: false });
    lit.current = id ? { source: selected ? 'towns' : 'provinces', id } : null;
    if (lit.current) m.setFeatureState(lit.current, { hover: true });
  };

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_clamp(420px,34vw,520px)] max-lg:grid-cols-[minmax(0,1fr)_380px] max-md:flex max-md:h-auto max-md:flex-col">
      <div className="relative min-h-0 max-md:h-[62svh] max-md:min-h-[380px]">
        {/* MapLibre makes its container position: relative, so the absolute box wraps it. */}
        <div className="absolute inset-0"><div ref={el} className="h-full w-full" role="img" aria-label={selected
          ? t('Map of the Philippines shaded by {what}, showing the towns of {place}. The list beside it has the same figures.', { what: t(scale.title).toLowerCase(), place: selected.name })
          : t('Map of the Philippines shaded by {what}, by province. The list beside it has the same figures.', { what: t(scale.title).toLowerCase() })} /></div>
        {/* right-14 keeps the layer row clear of the zoom buttons; on a phone the row scrolls sideways. */}
        <div className="pointer-events-none absolute left-3 right-14 top-3 flex flex-col items-start gap-2 max-md:left-2 max-md:right-12 max-md:top-2">
          <fieldset ref={tabs} onScroll={edge} className={`pointer-events-auto m-0 flex min-w-0 max-w-full overflow-x-auto overscroll-x-contain border border-ed-line bg-ed-paper p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${more ? '[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]' : ''}`}>
            <legend className="sr-only">{t('Shade the map by')}</legend>
            {([...shown, 'crime', 'density'] as Metric[]).map((k) => (
              <label key={k} className={`relative shrink-0 cursor-pointer px-3 py-1.5 text-[13px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ed-navy ${metric === k ? 'bg-ed-navy-ink text-white' : 'text-ed-ink hover:bg-ed-navy-tint'}`}>
                <input type="radio" name="metric" value={k} checked={metric === k} onChange={(e) => { setMetric(k); e.currentTarget.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }} className="sr-only" />
                {t(LABEL[k])}
              </label>
            ))}
          </fieldset>
          {actions && <div className="pointer-events-auto">{actions}</div>}
        </div>
        <Legend metric={metric} />
        <p className="absolute bottom-1 right-2 m-0 text-[10px] text-ed-ink-3">{t('Boundaries: NAMRIA, PSA via OCHA')}</p>
        {!provinces && !error && <div className="absolute inset-0 grid place-items-center"><Loading>{t('Loading the map…')}</Loading></div>}
      </div>

      <aside aria-labelledby="explore-h" className="flex min-h-0 flex-col border-l border-ed-rule bg-ed-paper max-md:border-l-0 max-md:border-t">
        <div className="border-b border-ed-rule px-5 pb-4 pt-5">
          <nav aria-label={t('Map level')} className="mb-2 font-sans-ed text-[13px] text-ed-ink-3">
            {selected ? (
              <button type="button" onClick={() => setSelected(null)} className="cursor-pointer border-0 bg-transparent p-0 text-ed-navy underline underline-offset-2 hover:text-ed-navy-ink dark:hover:text-ed-ink">← {t('All of the Philippines')}</button>
            ) : <span>{t('All provinces and districts')}</span>}
          </nav>
          <h2 id="explore-h" className="m-0 font-serif-ed text-[24px] font-bold leading-tight tracking-[-0.01em] text-ed-ink">{selected ? selected.name : t('Philippines')}</h2>
          {headline && (
            <dl className="m-0 mt-4 grid grid-cols-3 gap-3">
              <Tile label={t('People, 2020')} value={headline.pop != null ? compact(headline.pop) : '–'} />
              <Tile label={t('Per km²')} value={headline.pop != null && headline.km2 ? fmt.format(Math.round(headline.pop / headline.km2)) : '–'} />
              {selected ? <Tile label={`${t('Poverty')}${selected.year ? `, ${selected.year}` : ''}`} value={selected.pi != null ? `${selected.pi.toFixed(1)}%` : '–'} />
                : <Tile label={t('Provinces & districts')} value={String(provinces?.length ?? '–')} />}
            </dl>
          )}
          {selected && selected.pi != null && (
            <p className="m-0 mt-3 text-[12px] leading-snug text-ed-ink-3">
              {selected.cover != null && selected.cover < 1
                ? t('Poverty is the average of PSA’s town estimates weighted by population, covering {pct}% of residents (highly urbanised cities only have 2018 figures).', { pct: Math.round(selected.cover * 100) })
                : t('Poverty is the average of PSA’s town estimates weighted by population.')}
            </p>
          )}
          {selected && (
            <p className="m-0 mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px]">
              <Link href={placesUrl(selected.region, selected.id)} className="text-ed-navy underline underline-offset-2">{t('{place} in the places directory', { place: selected.name })}</Link>
              <a href={regionUrl(selected.region)} className="text-ed-navy underline underline-offset-2">{t('Regional crime on CrimeWatch')} ↗</a>
            </p>
          )}
        </div>

        <div className="flex items-baseline justify-between px-5 pb-2 pt-4">
          <h3 className="m-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.16em] text-ed-ink-3">{metric === 'crime' ? t('Regions, north to south') : t(selected ? 'Cities and municipalities, by {what}' : 'Provinces and districts, by {what}', { what: t(SCALE[metric].short) })}</h3>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 max-md:max-h-[420px]">
          {error && <Note tone="error">{t('Couldn’t load the map data: {error}', { error })}</Note>}
          {!error && !level && <Loading>{selected ? t('Loading towns…') : t('Loading…')}</Loading>}
          {metric === 'crime' && (
            crime === 'error' ? <Note tone="error">{t('Couldn’t load crime figures from CrimeWatch.')} <a href={CW} className="text-ed-navy underline">{t('Open CrimeWatch')} ↗</a></Note>
            : crime === 'loading' || !crime ? <Loading>{t('Loading crime figures from CrimeWatch…')}</Loading>
            : <CrimeList rows={crimeRows} here={selected?.region} max={Math.max(...crimeRows.map((r) => r.v), 1)} />
          )}
          {level && metric !== 'crime' && (
            <ul className="m-0 list-none p-0">
              {ranked.map(({ a, v }) => {
                const label = (
                  <span className="flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate">{a.name}</span>
                        <span className="shrink-0 font-medium tabular-nums text-ed-ink">{v == null ? '–' : scale.unit(v)}</span>
                      </span>
                      <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ed-paper-3">
                        <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${v == null ? 0 : Math.max((v / max) * 100, 2)}%`, background: colorOf(v, metric) }} />
                      </span>
                    </span>
                  </span>
                );
                const cls = 'block w-full cursor-pointer border-0 bg-transparent px-2 py-2 text-left text-[14px] text-ed-ink no-underline hover:bg-ed-navy-tint focus-visible:bg-ed-navy-tint';
                const hov = { onMouseEnter: () => highlight(a.id), onMouseLeave: () => highlight(null), onFocus: () => highlight(a.id), onBlur: () => highlight(null) };
                return (
                  <li key={a.id} className="border-b border-ed-rule">
                    {selected
                      ? <Link href={placesUrl(selected.region, selected.id, a.id)} className={cls} {...hov}>{label}</Link>
                      : <button type="button" onClick={() => { highlight(null); setSelected(a); }} className={cls} {...hov}>{label}</button>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-ed-rule px-5 py-3">
          {metric === 'crime' && (
            <div className="mb-2 text-[12px] leading-snug text-ed-ink-3">
              <p className="m-0">{crime && typeof crime === 'object' ? `${t(crime.layer.label)} (${t(crime.layer.unit)}), ${crime.layer.period}${crime.layer.national != null ? `; ${t('Philippines {v}', { v: SCALE.crime.unit(crime.layer.national) })}` : ''}. ` : ''}{t('The PNP publishes crime by region only, so every province in a region shares its colour. Recorded crime also depends on how often crimes are reported.')}</p>
              <p className="m-0 mt-2 text-[14px]"><a href={CW} className="font-semibold text-ed-navy underline underline-offset-2">{t('Explore crime trends on CrimeWatch')} ↗</a></p>
            </div>
          )}
          {metric === 'schools' && <p className="m-0 mb-2 text-[12px] leading-snug text-ed-ink-3">{t('School campuses mapped in OpenStreetMap per 10,000 residents. City schools are larger, so cities rank lower here; rural towns are mapped less thoroughly.')}</p>}
          {metric === 'amenities' && <p className="m-0 mb-2 text-[12px] leading-snug text-ed-ink-3">{t('Health facilities, pharmacies, markets, supermarkets, banks, police and fire stations per 10,000 residents. Health facilities come from the UP WebGIS list; the rest are mapped in OpenStreetMap, which is thinner in rural towns.')}</p>}
          {(metric === 'hospitals' || metric === 'health') && <p className="m-0 mb-2 text-[12px] leading-snug text-ed-ink-3">{metric === 'hospitals'
            ? t('Facilities named hospital, medical center or infirmary per 10,000 residents, from the UP WebGIS facility list. Not a measure of beds or quality.')
            : t('Hospitals, rural health units and barangay health stations per 10,000 residents, from the UP WebGIS facility list. Not a measure of beds or quality.')}</p>}
          <SourceLine sources={metric === 'crime' ? [CW_SRC, BOUNDARY_SRC] : metric === 'poverty' ? [SAE_SRC, BOUNDARY_SRC] : metric === 'density' ? [CENSUS_SRC, BOUNDARY_SRC] : metric === 'schools' ? [OSM_SRC, CENSUS_SRC, BOUNDARY_SRC] : metric === 'amenities' ? [HEALTH_SRC, OSM_SRC, CENSUS_SRC, BOUNDARY_SRC] : [HEALTH_SRC, CENSUS_SRC, BOUNDARY_SRC]} />
        </div>
      </aside>
    </div>
  );
}

function Legend({ metric }: { metric: Metric }) {
  const theme = useTheme();
  const s = SCALE[metric];
  const last = s.ticks.length - 1;
  const labels = [t('Under {v}', { v: s.ticks[0] }), ...s.ticks.slice(1).map((x, i) => `${s.ticks[i]}–${x}`), t('{v} and over', { v: s.ticks[last] })];
  return (
    <figure className="absolute bottom-6 left-3 m-0 w-[272px] border border-ed-rule bg-ed-paper/95 px-3.5 pb-3 pt-2.5 text-ed-ink shadow-[0_2px_10px_rgb(12_27_51/0.08)] backdrop-blur-sm max-md:bottom-5 max-md:left-2 max-md:w-[calc(100%-16px)]">
      <figcaption className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t(s.title)}</figcaption>
      <div className="mt-2 flex gap-[2px]" role="list" aria-label={t('Colour scale')}>
        {labels.map((l, i) => (
          <span key={l} role="listitem" aria-label={l} title={l} className={`h-2.5 flex-1 ${i === 0 ? 'rounded-l-full' : ''} ${i === labels.length - 1 ? 'rounded-r-full' : ''}`} style={{ background: COLORS[i] }} />
        ))}
      </div>
      <div aria-hidden="true" className="relative mt-1 h-4 font-sans-ed text-[11px] tabular-nums text-ed-ink-2">
        {s.ticks.map((t, i) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${((i + 1) / labels.length) * 100}%` }}>{t}</span>
        ))}
      </div>
      <p className="m-0 mt-1.5 flex items-center gap-1.5 text-[11px] text-ed-ink-3">
        <span aria-hidden="true" className="inline-block h-2.5 w-4 rounded-full" style={{ background: mapColor(NO_DATA, theme) }} />{t('No figure')}
        {metric === 'crime' && <a href={CW} className="ml-auto font-medium text-ed-navy underline underline-offset-2">{t('Data: CrimeWatch')} ↗</a>}
      </p>
    </figure>
  );
}

/** Crime is region-level: rank the regions, each linking to its CrimeWatch page. */
function CrimeList({ rows, here, max }: { rows: { psgc: string; name: string; v: number }[]; here?: string; max: number }) {
  return (
    <ul className="m-0 list-none p-0">
      {rows.map((r) => (
        <li key={r.psgc} className="border-b border-ed-rule">
          <a href={regionUrl(r.psgc)} aria-current={r.psgc === here ? 'true' : undefined}
            className={`block px-2 py-2 text-[14px] text-ed-ink no-underline hover:bg-ed-navy-tint focus-visible:bg-ed-navy-tint ${r.psgc === here ? 'bg-ed-navy-tint' : ''}`}>
            <span className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{r.name}{r.psgc === here && <span className="ml-2 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{t('this region')}</span>}</span>
                  <span className="shrink-0 font-medium tabular-nums text-ed-ink">{SCALE.crime.unit(r.v)} <span aria-hidden="true" className="text-ed-ink-3">↗</span></span>
                </span>
                <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ed-paper-3">
                  <span className="block h-full rounded-full" style={{ width: `${Math.max((r.v / max) * 100, 2)}%`, background: colorOf(r.v, 'crime') }} />
                </span>
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const Tile = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0 border-t-2 border-ed-line pt-2">
    <dt className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-3">{label}</dt>
    <dd className="m-0 mt-1 font-serif-ed text-[20px] font-bold leading-none tabular-nums text-ed-ink">{value}</dd>
  </div>
);

const classOf = (v: number, breaks: number[]) => breaks.filter((b) => v >= b).length;
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : fmt.format(n));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
