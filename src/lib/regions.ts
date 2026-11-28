// Region cards for the places directory: short codes, island groups and per-region counts.
// Pure functions over the PSGC hierarchy (places/index.json, or the same tree in build-seo) and
// 2020 census population per town (map/places.json, which also covers towns created since 2020),
// so the browser and the prerender agree.

export type HierTown = { psgc: string; name: string; kind: string };
export type HierProv = HierTown & { children: HierTown[] };
export type HierRegion = HierTown & { children: HierProv[] };
/** map/places.json: towns[psgc] = [population 2020, ...]. */
export type TownPop = { towns: Record<string, (number | null)[] | undefined> };

export type IslandGroup = 'luzon' | 'visayas' | 'mindanao';

export const GROUPS: { id: IslandGroup; name: string; lede: string }[] = [
  { id: 'luzon', name: 'Luzon', lede: 'The largest island group, from Batanes in the north to Palawan and Masbate in the south, with Metro Manila at its centre.' },
  { id: 'visayas', name: 'Visayas', lede: 'The central islands: Panay, Negros, Cebu, Bohol, Leyte and Samar, with the cities of Cebu, Iloilo and Bacolod.' },
  { id: 'mindanao', name: 'Mindanao', lede: 'The southern island group, from Zamboanga and Cagayan de Oro to Davao, General Santos and the Sulu archipelago.' },
];

/** Keyed by the region's two-digit PSGC prefix: badge code, everyday name, island group. */
const META: Record<string, { code: string; short: string; group: IslandGroup }> = {
  13: { code: 'NCR', short: 'Metro Manila', group: 'luzon' },
  14: { code: 'CAR', short: 'Cordillera', group: 'luzon' },
  '01': { code: 'I', short: 'Ilocos Region', group: 'luzon' },
  '02': { code: 'II', short: 'Cagayan Valley', group: 'luzon' },
  '03': { code: 'III', short: 'Central Luzon', group: 'luzon' },
  '04': { code: 'IV-A', short: 'CALABARZON', group: 'luzon' },
  17: { code: 'IV-B', short: 'MIMAROPA', group: 'luzon' },
  '05': { code: 'V', short: 'Bicol Region', group: 'luzon' },
  '06': { code: 'VI', short: 'Western Visayas', group: 'visayas' },
  18: { code: 'NIR', short: 'Negros Island Region', group: 'visayas' },
  '07': { code: 'VII', short: 'Central Visayas', group: 'visayas' },
  '08': { code: 'VIII', short: 'Eastern Visayas', group: 'visayas' },
  '09': { code: 'IX', short: 'Zamboanga Peninsula', group: 'mindanao' },
  10: { code: 'X', short: 'Northern Mindanao', group: 'mindanao' },
  11: { code: 'XI', short: 'Davao Region', group: 'mindanao' },
  12: { code: 'XII', short: 'SOCCSKSARGEN', group: 'mindanao' },
  16: { code: 'XIII', short: 'Caraga', group: 'mindanao' },
  19: { code: 'BARMM', short: 'Bangsamoro', group: 'mindanao' },
};
/** Order within each island group: roughly north to south, as people know them. */
export const ORDER = ['13', '14', '01', '02', '03', '04', '17', '05', '06', '18', '07', '08', '09', '10', '11', '12', '16', '19'];

/** Sort key for a region PSGC in north-to-south order (unknown codes last). */
export const geoRank = (psgc: string) => { const i = ORDER.indexOf(psgc.slice(0, 2)); return i < 0 ? ORDER.length : i; };

export type RegionCard = {
  psgc: string;
  name: string;
  short: string;
  code: string;
  group: IslandGroup;
  /** Province names, or for Metro Manila (districts, not provinces) its largest cities. */
  includes: string[];
  provinces: number;
  districts: number;
  cities: number;
  municipalities: number;
  population?: number;
};

export type DirectorySummary = {
  regions: RegionCard[];
  totals: { regions: number; provinces: number; cities: number; municipalities: number; population?: number };
};

/** "NCR, Fourth District (Not a Province)" -> "Fourth District". */
const clean = (name: string) => name.replace(/^NCR,\s*/, '').replace(/\s*\(Not a Province\)\s*$/, '').replace(/^City of Manila, /, '');
const add = (xs: (number | undefined)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : undefined);

export function summarize(tree: HierRegion[], doc?: TownPop): DirectorySummary {
  const pop = (psgc: string) => doc?.towns[psgc]?.[0] ?? undefined;
  const cards = tree.map((r): RegionCard => {
    const m = META[r.psgc.slice(0, 2)] ?? { code: r.psgc.slice(0, 2), short: r.name, group: 'luzon' as const };
    const towns = r.children.flatMap((p) => p.children);
    const provs = r.children.filter((p) => p.kind === 'Province');
    const includes = provs.length
      ? provs.map((p) => clean(p.name))
      : towns.filter((t) => t.kind === 'City').sort((a, b) => (pop(b.psgc) ?? 0) - (pop(a.psgc) ?? 0)).slice(0, 4).map((t) => t.name);
    return {
      psgc: r.psgc, name: r.name, short: m.short, code: m.code, group: m.group, includes,
      provinces: provs.length,
      districts: r.children.length - provs.length,
      cities: towns.filter((t) => t.kind === 'City').length,
      municipalities: towns.filter((t) => t.kind !== 'City').length,
      population: add(towns.map((t) => pop(t.psgc))),
    };
  }).sort((a, b) => geoRank(a.psgc) - geoRank(b.psgc));
  return {
    regions: cards,
    totals: {
      regions: cards.length,
      provinces: cards.reduce((s, c) => s + c.provinces, 0),
      cities: cards.reduce((s, c) => s + c.cities, 0),
      municipalities: cards.reduce((s, c) => s + c.municipalities, 0),
      population: add(cards.map((c) => c.population)),
    },
  };
}

/** 13,484,462 -> "13.5M"; 98,000 -> "98K". */
export const millions = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M` : `${Math.round(n / 1e3)}K`);

export type TownHit = { name: string; kind: string; href: string; where: string };

/** Every city, municipality and province, for the directory's "jump to a place" box. */
export function placeIndex(tree: HierRegion[], url: (...codes: string[]) => string): TownHit[] {
  return tree.flatMap((r) => {
    const short = META[r.psgc.slice(0, 2)]?.short ?? r.name;
    return r.children.flatMap((p) => [
      ...(p.kind === 'Province' ? [{ name: p.name, kind: 'Province', href: url(r.psgc, p.psgc), where: short }] : []),
      ...p.children.map((t) => ({ name: t.name, kind: t.kind || 'Municipality', href: url(r.psgc, p.psgc, t.psgc), where: p.kind === 'Province' ? `${p.name}, ${short}` : short })),
    ]);
  });
}

/** Case- and accent-insensitive match; names that start with the query come first. */
export function findPlaces(index: TownHit[], q: string, limit = 8): TownHit[] {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^city of /, '');
  const n = norm(q.trim());
  if (n.length < 2) return [];
  const hits = index.filter((h) => norm(h.name).includes(n));
  return hits.sort((a, b) => Number(!norm(a.name).startsWith(n)) - Number(!norm(b.name).startsWith(n)) || a.name.length - b.name.length).slice(0, limit);
}
