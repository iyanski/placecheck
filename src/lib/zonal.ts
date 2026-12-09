// BIR zonal values, as converted by `npm run data -- zonal`: averages per region, province and town in
// one index, and every current entry of a town (by barangay, with its source) in one file per town.
import { cachedJson, HttpError } from './http';
import { DATA_BASE } from './census';

export type Group = 'res' | 'com' | 'ind' | 'agr' | 'all';
export type Level = 'province' | 'town' | 'barangay';
export const GROUPS: Group[] = ['res', 'com', 'ind', 'agr', 'all'];
export const GROUP_LABEL: Record<Group, string> = { res: 'Residential', com: 'Commercial', ind: 'Industrial', agr: 'Agricultural', all: 'All land' };
export const GROUP_HINT: Record<Group, string> = {
  res: 'Residential regular (RR) lots, including numbered tiers (RR1, RR2…)',
  com: 'Commercial regular (CR) lots, including numbered tiers (CR1, CR2…)',
  ind: 'Industrial (I) lots',
  agr: 'Agricultural land (A, A1 to A50)',
  all: 'Every land classification, condominium units and parking slots excepted',
};

/** [average, median, min, max, count] in pesos per square metre. */
export type Stats = [number, number, number, number, number];
export type Summary = Partial<Record<Group, Stats>>;

export type ZonalIndex = {
  source: string; sourceUrl: string; psgc: string; built: string;
  revisions: [number, number];
  /** Colour breaks per level: each level is shaded against its own peers. */
  breaks: Record<Level, Record<Group, number[] | null>>;
  /** The same cut within each region (keyed by region PSGC), for towns and barangays. */
  regional?: Record<string, Partial<Record<'town' | 'barangay', Record<Group, number[] | null>>>>;
  national: Summary;
  regions: Record<string, Summary>;
  provinces: Record<string, Summary>;
  /** y: year of the newest Department Order in force; nb: barangays with their own figures */
  towns: Record<string, { s: Summary; y?: number; nb: number }>;
};

export type Source = { rdo: string; do: string; sheet: string; workbook: string; url: string };
/** street / subdivision, vicinity, classification, ₱ per m², index into src, worksheet row */
export type Entry = [string, string, string, number, number, number];
/** m: why the label isn't one barangay: u unmatched, p town unresolved, c several barangays, a ambiguous */
/** b: barangay PSGC ('' when the label names none); m: why not; x: matched by PlaceCheck from the label. */
export type Zone = { b: string; l: string; m?: 'u' | 'p' | 'c' | 'a' | 'n'; x?: 1; r: Entry[] };
export type TownDoc = {
  code: string; name: string; province: string; region: string;
  src: Source[]; s: Summary;
  /** nb: no boundary shape for this barangay in the boundary files */
  b: Record<string, { n: string; s: Summary; nb?: 1 }>;
  z: Zone[];
};

export const loadZonalIndex = () => cachedJson<ZonalIndex>(`${DATA_BASE}/zonal/index.json`);
export const loadTown = (code: string) => cachedJson<TownDoc>(`${DATA_BASE}/zonal/towns/${code}.json`);

/**
 * A town's figures and each barangay's, without the entries (zonal/summary/<PSGC>.json): what area
 * reports and place pages load. y: year of the newest Department Order in force; e: entries in force;
 * u: entries the schedule doesn't tie to a single barangay (they count towards the town only).
 */
export type TownSummary = {
  code: string; name: string; y?: number;
  src: { rdo: string; do: string; url: string }[];
  s: Summary; e: number; u: number;
  b: Record<string, { n: string; s: Summary }>;
};

export const loadSummary = (code: string) => cachedJson<TownSummary>(`${DATA_BASE}/zonal/summary/${code}.json`);

/** Zonal values for a spot: the town's, and its barangay's when the schedule names that barangay. */
export type ZonalHere = { town: TownSummary; barangay?: { psgc: string; name: string; s: Summary } };

/** undefined when BIR has no schedule for the town in the handover (about 40 towns). */
export async function zonalFor(town: string, barangay?: string): Promise<ZonalHere | undefined> {
  const doc = await loadSummary(town).catch((e: unknown) => {
    if (e instanceof HttpError && e.status === 404) return undefined;
    throw e;
  });
  if (!doc) return undefined;
  const b = barangay ? doc.b[barangay] : undefined;
  return { town: doc, ...(b && { barangay: { psgc: barangay!, name: b.n, s: b.s } }) };
}

/** The land classes worth showing for a place, in order, with all land only when nothing else is listed. */
export const shownGroups = (s: Summary): Group[] => {
  const g = (['res', 'com', 'ind', 'agr'] as const).filter((k) => s[k]);
  return g.length ? g : s.all ? ['all'] : [];
};

/** A schedule this many years old or more gets a warning: BIR is meant to revise them every three years. */
export const STALE_AFTER_YEARS = 5;
export const isStale = (year?: number, now = new Date()) => year != null && now.getFullYear() - year >= STALE_AFTER_YEARS;

/** Link to the zonal values map, opened on a town or barangay. */
export const zonalMapUrl = (psgc: string) => `/zonal/?area=${psgc}`;

export const BIR_SRC = { label: 'BIR zonal values (Department Orders per Revenue District Office), with PSGC codes', href: 'https://www.bir.gov.ph/zonal-values' };

/** Which classifications count towards a map layer (mirrors scripts/lib/zonal.mjs). */
export function inGroup(cls: string, g: Group): boolean {
  if (cls === 'RC' || cls === 'CC' || cls === 'PS') return false;
  if (g === 'all') return true;
  if (g === 'res') return /^RR?\d*$/.test(cls);
  if (g === 'com') return /^CR\d*$/.test(cls);
  if (g === 'ind') return /^I\d*$/.test(cls);
  return cls.split('/').every((c) => /^A\d*$/.test(c));
}

// Dark green (affordable) through yellow to deep red (expensive), eleven steps that darken towards
// both ends so the order still reads without colour vision; every figure is also written out on hover
// and in the panel. The red half gets six steps because that is where prices spread widest, and it
// stays red rather than turning maroon.
export const RAMP = ['#00683a', '#1a9850', '#66bd63', '#a6d96a', '#d9ef8b', '#fee08b', '#fdae61', '#f46d43', '#e6332a', '#c81a1c', '#a50f15'];
export const NO_DATA = '#d3d9e2';

export const classOf = (v: number, breaks: number[]) => {
  let i = 0;
  while (i < breaks.length && v >= breaks[i]) i++;
  return i;
};
/** Colour of step i on a scale with n cut points; a shorter scale is spread so it still runs green to red. */
export const rampAt = (i: number, n: number) => RAMP[n === RAMP.length - 1 ? i : Math.round((i * (RAMP.length - 1)) / Math.max(n, 1))];
export const colorOf = (v: number | undefined | null, breaks: number[] | null) => (v == null || !breaks ? NO_DATA : rampAt(classOf(v, breaks), breaks.length));

const peso = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });
export const php = (v: number) => `₱${peso.format(v)}`;
/** ₱1.2M, ₱35K, ₱820 */
export function phpShort(v: number): string {
  if (v >= 1e6) return `₱${Number((v / 1e6).toPrecision(2))}M`;
  if (v >= 1e4) return `₱${Math.round(v / 1e3)}K`;
  if (v >= 1e3) return `₱${Number((v / 1e3).toPrecision(2))}K`;
  return `₱${Math.round(v)}`;
}

export const CLASS_NAME: Record<string, string> = {
  RR: 'Residential', CR: 'Commercial', I: 'Industrial', X: 'Institutional', GP: 'General purpose',
  RC: 'Residential condominium', CC: 'Commercial condominium', PS: 'Parking slot', A: 'Agricultural', CL: 'Cemetery',
};
export const className = (cls: string) => CLASS_NAME[cls] ?? (/^A\d+$/.test(cls) ? `Agricultural (${cls})` : /^RR\d+$/.test(cls) ? `Residential (${cls})` : /^CR\d+$/.test(cls) ? `Commercial (${cls})` : cls);

/** Stats of the entries that count towards a group (for a street, or a hand-picked set). */
export function statsOf(values: number[]): Stats | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  const med = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return [Math.round(v.reduce((t, x) => t + x, 0) / v.length), Math.round(med), v[0], v[v.length - 1], v.length];
}

/**
 * BIR schedules leave a cell blank when it repeats the row above (same street, next vicinity or
 * class). Fills those in, so each entry can stand on its own. A new zone starts fresh.
 */
export function filled(z: Zone): { street: string; vicinity: string; e: Entry; carried: boolean }[] {
  let street = '', vicinity = '';
  return z.r.map((e) => {
    const carried = !e[0] && !!street;
    if (e[0]) { street = e[0]; vicinity = e[1]; } // a new street; a blank vicinity means all of it
    else if (e[1]) vicinity = e[1]; // same street, next stretch
    return { street, vicinity, e, carried };
  });
}

// ---- street names -----------------------------------------------------------------------------

const ABBR: [RegExp, string][] = [
  [/\bST\b/g, 'STREET'], [/\bSTS\b/g, 'STREETS'], [/\bAVE?\b/g, 'AVENUE'], [/\bRD\b/g, 'ROAD'], [/\bBLVD\b/g, 'BOULEVARD'],
  [/\bHWY\b/g, 'HIGHWAY'], [/\bEXT\b/g, 'EXTENSION'], [/\bDR\b/g, 'DRIVE'], [/\bGEN\b/g, 'GENERAL'], [/\bSTA\b/g, 'SANTA'],
  [/\bSTO\b/g, 'SANTO'], [/\bSAN\b/g, 'SAN'], [/\bPRES\b/g, 'PRESIDENT'], [/\bSEN\b/g, 'SENATOR'], [/\bCOL\b/g, 'COLONEL'],
  [/\bCAPT?\b/g, 'CAPTAIN'], [/\bSGT\b/g, 'SERGEANT'], [/\bJR\b/g, 'JUNIOR'], [/\bBRGY\b|\bBGY\b/g, 'BARANGAY'],
  [/\bNAT'?L\b/g, 'NATIONAL'], [/\bMT\b/g, 'MOUNT'], [/\bCOR\b/g, 'CORNER'],
];
/** Words that make a schedule label something other than one named street. */
const GENERIC = /^(ALL (OTHER )?(LOTS|STREETS|ROADS)|INTERIOR|OTHERS?|BARANGAY ROAD|NATIONAL ROAD|PROVINCIAL ROAD|MUNICIPAL ROAD|CITY ROAD|ALONG .*|ALL LOTS.*|FARM ?LOTS?|RIVERBANKS?|SEASHORE|BEACH ?LOTS?|COASTAL.*)$/;

/** "GEN. LUNA ST." and "General Luna Street" -> "GENERAL LUNA STREET"; '' for generic labels. */
export function streetKey(s: string): string {
  let k = s.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, ' ').replace(/[.,'’"`]/g, ' ').replace(/[^A-Z0-9 &-]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, w] of ABBR) k = k.replace(re, w);
  k = k.replace(/\s+/g, ' ').trim();
  return k.length < 3 || GENERIC.test(k) ? '' : k;
}

/** Keys to try for a schedule label: the whole label, and each name in "RIZAL ST / BONIFACIO ST". */
export function streetKeys(label: string): string[] {
  const parts = [label, ...label.split(/\s*(?:\/|&|\bAND\b|;)\s*/i)];
  const out = new Set<string>();
  for (const p of parts) {
    const k = streetKey(p);
    if (!k) continue;
    out.add(k);
    // OSM often drops the "STREET" the schedule carries, or the other way round.
    out.add(k.replace(/ (STREET|ROAD|AVENUE)$/, ''));
  }
  return [...out].filter(Boolean);
}
