// Share images (og:image) as satori element trees: the home page and one card per region, province
// and city/municipality. Pure: takes the data, returns elements; og/render.ts turns them into PNGs.
import { facilityView, per10k, type FacDoc, type PopDoc } from '../src/lib/facilities';

export const OG_W = 1200, OG_H = 630;

export type Shapes = { width: number; height: number; provinces: { psgc: string; region: string; d: string }[] };
export type Entry = { psgc: string; name: string; kind: string; children?: Entry[] };
/** logo: the markup of public/logo-white.svg. */
export type OgData = { regions: Entry[]; pop: PopDoc; fac: FacDoc | null; shapes: Shapes; logo: string };

type El = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown> | null, ...children: unknown[]): El =>
  ({ type, props: { style: style ?? undefined, children: children.length === 1 ? children[0] : children.length ? children : undefined } });

const NAVY_INK = '#08286e', NAVY = '#0b4fd9', MODAL = '#1d44b8';
const BLUES = ['#84b9f3', '#4f9aec', '#2370cd', '#1757ac', '#0e3d7e'];
const fmt = new Intl.NumberFormat('en');

/** "/places/07…/07022…/" -> the chain of directory entries it names, or null. */
export function resolvePlace(regions: Entry[], codes: string[]): Entry[] | null {
  const out: Entry[] = [];
  let level: Entry[] | undefined = regions;
  for (const c of codes) {
    const e: Entry | undefined = level?.find((x) => x.psgc === c);
    if (!e) return null;
    out.push(e);
    level = e.children;
  }
  return out.length ? out : null;
}

/** Schools per 10,000 people by province, as the home map's default layer. */
function schoolShade(d: OgData, psgc: string): string {
  const row = d.fac?.provinces[psgc], pop = d.pop.provinces[psgc]?.[0];
  if (!row || !pop || !d.fac) return BLUES[1];
  const v = (row[d.fac.kinds.indexOf('schools')] / pop) * 1e4;
  const br = (d.fac as FacDoc & { breaks?: Record<string, number[] | null> }).breaks?.schools ?? [4, 6, 8, 10];
  return BLUES[br.filter((b) => v >= b).length];
}

/** The Philippines as a backdrop; `lit` picks provinces to show bright, the rest stay dim. */
function map(d: OgData, height: number, lit?: (p: Shapes['provinces'][number]) => boolean): El {
  const width = Math.round((d.shapes.width / d.shapes.height) * height);
  // Lit provinces go last so their outline sits on top.
  const order = lit ? [...d.shapes.provinces].sort((a, b) => Number(lit(a)) - Number(lit(b))) : d.shapes.provinces;
  const el = h('svg', null, ...order.map((p) => {
    const on = lit ? lit(p) : true;
    return { type: 'path', props: { d: p.d, fill: lit ? (on ? '#ffffff' : '#2a4f9c') : schoolShade(d, p.psgc), 'fill-opacity': lit ? (on ? 1 : 0.85) : 0.95, stroke: lit && on ? '#ffffff' : NAVY_INK, 'stroke-width': lit && on ? 5 : 1.6, 'stroke-linejoin': 'round' } };
  }));
  el.props = { ...el.props, width, height, viewBox: `0 0 ${d.shapes.width} ${d.shapes.height}` };
  return el;
}

/** The logo as vector paths (an <img> of the SVG gets rasterised small and comes out blurry). */
function logo(d: OgData, height: number): El {
  const paths = [...d.logo.matchAll(/<path\b([^>]*?)\/?>/g)].map(([, attrs]) => ({
    type: 'path',
    props: Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])),
  }));
  const el = h('svg', null, ...paths);
  el.props = { ...el.props, width: Math.round((height * 272) / 60), height, viewBox: '0 0 272 60' };
  return el;
}
const mono = (size: number, color: string, extra: Record<string, unknown> = {}) => ({ fontFamily: 'JetBrains Mono', fontWeight: 500, fontSize: size, letterSpacing: size * 0.14, textTransform: 'uppercase', color, ...extra });
const domain = h('div', { display: 'flex', alignItems: 'center', gap: 12, ...mono(19, 'rgba(255,255,255,0.9)', { letterSpacing: 1, textTransform: 'none' }) },
  h('div', { width: 9, height: 9, borderRadius: 9, background: '#ffffff' }), 'placecheck.bettergov.ph');

/** The landing page: the search dialog over the map, as people first see the site. */
export function homeCard(d: OgData): El {
  return h('div', { width: OG_W, height: OG_H, display: 'flex', position: 'relative', background: NAVY_INK, fontFamily: 'Inter', color: '#fff' },
    h('div', { position: 'absolute', right: 30, top: -40, display: 'flex' }, map(d, 720)),
    h('div', { position: 'absolute', left: 0, top: 0, width: OG_W, height: OG_H, display: 'flex', background: 'rgba(8,40,110,0.3)' }),
    h('div', { position: 'absolute', left: 56, top: 50, width: 700, display: 'flex', flexDirection: 'column', background: MODAL, padding: '40px 48px 34px', boxShadow: '0 24px 60px rgba(0,0,0,0.45)' },
      logo(d, 42),
      h('div', { marginTop: 26, display: 'flex', flexDirection: 'column', fontFamily: 'Figtree', fontWeight: 700, fontSize: 66, lineHeight: 1.0, letterSpacing: -1.5 }, h('div', null, 'What’s it like'), h('div', null, 'to live here?')),
      h('div', { marginTop: 16, fontSize: 22, lineHeight: 1.4, color: 'rgba(255,255,255,0.88)' }, 'Schools, transport, amenities, population, flood risk and crime context for any address in the Philippines.'),
      h('div', { marginTop: 26, display: 'flex', height: 60 },
        h('div', { flex: 1, display: 'flex', alignItems: 'center', background: '#ffffff', color: '#5b6577', fontSize: 22, fontStyle: 'italic', paddingLeft: 20 }, 'Try: Session Road, Baguio'),
        h('div', { display: 'flex', alignItems: 'center', marginLeft: 8, padding: '0 22px', background: NAVY_INK, fontFamily: 'Figtree', fontWeight: 700, fontSize: 22, border: '2px solid rgba(255,255,255,0.85)' }, 'Check this place')),
      h('div', { marginTop: 24, paddingTop: 20, borderTop: '1px solid rgba(255,255,255,0.3)', display: 'flex' }, domain)));
}

const stat = (label: string, value: string, hint?: string) =>
  h('div', { display: 'flex', flexDirection: 'column', borderTop: '3px solid #ffffff', paddingTop: 14, width: 210 },
    h('div', mono(14, 'rgba(255,255,255,0.72)'), label),
    h('div', { marginTop: 10, fontFamily: 'Figtree', fontWeight: 700, fontSize: 44, lineHeight: 1 }, value),
    ...(hint ? [h('div', { marginTop: 8, fontSize: 17, color: 'rgba(255,255,255,0.78)' }, hint)] : []));

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : fmt.format(n));
const rate = (v: number | null) => (v == null ? '' : `${v.toFixed(v < 1 ? 2 : 1)} per 10,000`);

/** A region, province or city/municipality page. */
export function placeCard(d: OgData, chain: Entry[]): El {
  const here = chain[chain.length - 1];
  const level = chain.length === 1 ? 'region' : chain.length === 2 ? 'province' : 'municity';
  const tidy = (s: string) => s.replace(/\s*\(Not a Province\)/i, '');
  const where = level === 'region' ? `${here.children?.length ?? 0} provinces and districts`
    : level === 'province' ? `${here.kind === 'District' ? 'District' : 'Province'} in ${chain[0].name}`
    : `${here.kind || 'Place'} in ${tidy(chain[1].name)}`;
  const fv = d.fac ? facilityView(d.fac, d.pop, level, here.psgc, here.name, chain[1] && { psgc: chain[1].psgc, name: chain[1].name }) : undefined;
  const pop = fv?.here.pop ?? (level === 'municity' ? d.pop.towns[here.psgc]?.[0] : level === 'province' ? d.pop.provinces[here.psgc]?.[0] : undefined) ?? undefined;
  const stats = [
    ...(pop ? [stat('People, 2020', compact(pop))] : []),
    ...(fv ? [stat('Schools', fmt.format(fv.here.schools), rate(per10k(fv.here.schools, pop)))] : []),
    ...(fv ? [stat('Amenities', fmt.format(fv.here.amenities), rate(per10k(fv.here.amenities, pop)))] : []),
  ];
  const lit = level === 'region' ? (p: Shapes['provinces'][number]) => p.region === here.psgc : (p: Shapes['provinces'][number]) => p.psgc === chain[1].psgc;
  const name = tidy(here.name);
  const size = name.length > 34 ? 52 : name.length > 22 ? 64 : 80;
  return h('div', { width: OG_W, height: OG_H, display: 'flex', position: 'relative', background: NAVY_INK, fontFamily: 'Inter', color: '#fff' },
    h('div', { position: 'absolute', right: 56, top: 8, display: 'flex' }, map(d, 614, lit)),
    h('div', { position: 'absolute', left: 0, top: 0, width: 10, height: OG_H, background: NAVY, display: 'flex' }),
    h('div', { position: 'absolute', left: 80, top: 60, width: 760, height: 520, display: 'flex', flexDirection: 'column' },
      logo(d, 46),
      h('div', { marginTop: 48, ...mono(18, 'rgba(255,255,255,0.75)') }, where),
      h('div', { marginTop: 14, fontFamily: 'Figtree', fontWeight: 700, fontSize: size, lineHeight: 1.02, letterSpacing: -1.5 }, name),
      h('div', { marginTop: 'auto', display: 'flex', gap: 28 }, ...stats),
      h('div', { marginTop: 30, display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
        h('div', { fontSize: 19, color: 'rgba(255,255,255,0.82)' }, level === 'municity' ? 'Area reports for every barangay' : 'What’s it like to live here?'),
        domain)));
}
