// Place names and PSGC codes: search and lookup over public/data/places/index.json (regions,
// provinces/districts, cities/municipalities) plus the per-city census files for barangays.
import { cachedJson, HttpError } from '../src/lib/http';
import { DATA_BASE, type CensusDoc } from '../src/lib/census';
import { normName } from '../src/lib/crimewatch';

type Node = { psgc: string; name: string; kind: string; children?: Node[] };
type Doc = { regions: Node[] };

export type Level = 'region' | 'province' | 'municity' | 'barangay';
export type PlaceRef = { psgc: string; name: string; kind: string; level: Level };
/** A place with every level above it. */
export type PlaceEntry = PlaceRef & { region: PlaceRef; province?: PlaceRef; municity?: PlaceRef };

/** normName drops bracketed text; keep it here so "Central Visayas" and "NCR" still match region names. */
const norm = (s: string) => normName(s.replace(/[()]/g, ' '));

const ref = (n: Node, level: Level): PlaceRef => ({ psgc: n.psgc, name: n.name, kind: n.kind, level });

let flat: Promise<PlaceEntry[]> | undefined;
export function allPlaces(): Promise<PlaceEntry[]> {
  flat ??= cachedJson<Doc>(`${DATA_BASE}/places/index.json`).then((doc) => {
    const out: PlaceEntry[] = [];
    for (const r of doc.regions) {
      const region = ref(r, 'region');
      out.push({ ...region, region });
      for (const p of r.children ?? []) {
        const province = ref(p, 'province');
        out.push({ ...province, region, province });
        for (const m of p.children ?? []) out.push({ ...ref(m, 'municity'), region, province });
      }
    }
    return out;
  });
  flat.catch(() => { flat = undefined; });
  return flat;
}

export const isPsgc = (s: string) => /^\d{9,10}$/.test(s.trim());
const pad = (s: string) => s.trim().padStart(10, '0');
/** RRPPMMMBBB: a barangay's city/municipality is its first seven digits. */
export const municityOf = (bgy: string) => `${pad(bgy).slice(0, 7)}000`;

export async function censusDoc(municity: string): Promise<CensusDoc | undefined> {
  try {
    return await cachedJson<CensusDoc>(`${DATA_BASE}/pop2020/${pad(municity)}.json`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return undefined;
    throw e;
  }
}

/** Any PSGC code from region to barangay, with its parents. */
export async function placeByPsgc(code: string): Promise<PlaceEntry | undefined> {
  const psgc = pad(code);
  const all = await allPlaces();
  const hit = all.find((p) => p.psgc === psgc);
  if (hit) return hit.level === 'municity' ? { ...hit, municity: ref(hit, 'municity') } : hit;
  const town = all.find((p) => p.psgc === municityOf(psgc) && p.level === 'municity');
  const bgy = town && (await censusDoc(town.psgc))?.barangays[psgc];
  if (!town || !bgy) return undefined;
  return { psgc, name: bgy.name, kind: 'Barangay', level: 'barangay', region: town.region, province: town.province, municity: ref(town, 'municity') };
}

function score(name: string, want: string): number {
  const n = norm(name);
  if (n === want) return 3;
  if (n.startsWith(want)) return 2;
  if (n.split(' ').some((w) => w.startsWith(want)) || n.includes(want)) return 1;
  return 0;
}

const LEVEL_ORDER: Record<Level, number> = { municity: 0, province: 1, region: 2, barangay: 3 };
const withParents = (p: PlaceEntry) => [p.province?.name, p.region.name].filter(Boolean).join(' ');

/**
 * Name search. "Lahug, Cebu City" or "San Isidro, Nueva Ecija" narrows by the parts after the comma;
 * barangays are searched inside the cities those parts match.
 */
export async function searchPlaces(query: string, opts: { level?: Level; limit?: number } = {}): Promise<PlaceEntry[]> {
  const limit = Math.min(opts.limit ?? 10, 50);
  const [head, ...rest] = query.split(',').map((s) => norm(s)).filter(Boolean);
  if (!head) return [];
  const all = await allPlaces();
  const within = (p: PlaceEntry) => rest.every((r) => norm(withParents(p)).includes(r));
  const ranked: { p: PlaceEntry; s: number }[] = [];
  if (opts.level !== 'barangay') {
    for (const p of all) {
      if (opts.level && p.level !== opts.level) continue;
      const s = score(p.name, head);
      if (s && within(p)) ranked.push({ p: p.level === 'municity' ? { ...p, municity: ref(p, 'municity') } : p, s });
    }
  }
  // Barangays: only when the query names the city (census files are per city), or asks for barangays.
  if (rest.length && (opts.level === 'barangay' || !opts.level)) {
    const towns = all
      .filter((t) => t.level === 'municity')
      .map((t) => ({ t, s: score(t.name, rest[0]) }))
      .filter((x) => x.s && rest.slice(1).every((r) => norm(withParents(x.t)).includes(r)))
      .sort((a, b) => b.s - a.s)
      .slice(0, 3);
    for (const { t, s: ts } of towns) {
      const doc = await censusDoc(t.psgc);
      for (const [psgc, b] of Object.entries(doc?.barangays ?? {})) {
        const s = score(b.name, head);
        if (s) ranked.push({ p: { psgc, name: b.name, kind: 'Barangay', level: 'barangay', region: t.region, province: t.province, municity: ref(t, 'municity') }, s: s + ts / 10 });
      }
    }
  }
  return ranked
    .sort((a, b) => b.s - a.s || LEVEL_ORDER[a.p.level] - LEVEL_ORDER[b.p.level] || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map((x) => x.p);
}
