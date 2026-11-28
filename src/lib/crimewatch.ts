// Crime (region level) and population (city/municipality level) from CrimeWatch's open-data API.
// PNP does not publish open crime data below the region, so neither do we.
import { cachedJson, cached, getText } from './http';
import type { AreaChain } from './boundaries';

export const CW = 'https://crimewatch.bettergov.ph';

type Obs = { d: string; g: string; i: string; p: string; s: string; v: number | null; f?: string[] };
type Indicator = { id: string; label: string; short: string; unit: string; description?: string; caveat?: string };

export type Metric = { id: string; label: string; unit: string; caveat?: string; description?: string; year: string; value: number; national?: number };

/** Indicators worth showing on an area report, in order. */
const CRIME_IDS = ['poi_index_rate', 'murder_rate', 'poi_rate', 'poi_index_cce', 'feel_safe'];

const obs = () => cachedJson<Obs[]>(`${CW}/data/v1/observations.json`);
const indicators = () => cachedJson<Indicator[]>(`${CW}/data/v1/indicators.json`);

function latest(rows: Obs[], geo: string, id: string): Obs | undefined {
  return rows
    .filter((o) => o.g === geo && o.i === id && o.v != null && o.s === 'ok')
    .sort((a, b) => b.p.localeCompare(a.p))[0];
}

export async function regionalCrime(regionPsgc: string): Promise<Metric[]> {
  const [rows, inds] = await Promise.all([obs(), indicators()]);
  return CRIME_IDS.flatMap((id): Metric[] => {
    const r = latest(rows, regionPsgc, id);
    const meta = inds.find((x) => x.id === id);
    if (!r || !meta) return [];
    const nat = rows.find((o) => o.g === 'PH' && o.i === id && o.p === r.p && o.v != null);
    return [{ id, label: meta.label, unit: meta.unit, caveat: meta.caveat, description: meta.description, year: r.p, value: r.v!, national: nat?.v ?? undefined }];
  });
}

// ---- Population ----------------------------------------------------------------

export type PopRow = { suspect?: boolean; slug: string; name: string; type: string; region: string; parent: string; pop2015?: number; pop2020?: number; pop2024?: number; growth?: number };

function parseCsv(text: string): string[][] {
  // Small RFC4180 parser: CrimeWatch quotes names that contain commas.
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1);
}

const num = (s: string) => (s === '' ? undefined : Number(s));

export const populationTable = () =>
  cached('cw:population', async () => {
    const [head, ...body] = parseCsv(await getText(`${CW}/data/v1/population.csv`));
    const ix = (k: string) => head.indexOf(k);
    return body.map((r): PopRow => ({
      slug: r[ix('slug')], name: r[ix('name')], type: r[ix('type')], region: r[ix('region_code')], parent: r[ix('parent')],
      pop2015: num(r[ix('pop_2015')]), pop2020: num(r[ix('pop_2020')]), pop2024: num(r[ix('pop_2024')]), growth: num(r[ix('growth_2020_2024_pct')]),
    }));
  });

/** Normalise PSA-style names: "City of Lapu-Lapu" ~ "Lapu-Lapu City", accents and punctuation dropped. */
export function normName(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\bcity of\b|\bcity\b|\bmunicipality of\b/g, ' ')
    .replace(/\bsta\.?\b/g, 'santa').replace(/\bsto\.?\b/g, 'santo')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * GUESS: CrimeWatch keys places by slug, not PSGC, so we join on normalised name within the region,
 * using the province name to break ties between same-named municipalities.
 */
export async function populationFor(chain: AreaChain): Promise<PopRow | undefined> {
  const m = chain.municity;
  if (!m) return undefined;
  const rows = await populationTable();
  const want = normName(m.name);
  const prov = chain.province ? normName(chain.province.name) : '';
  const named = rows.filter((r) => r.type !== 'province' && normName(r.name) === want);
  // Boundary vintages differ (e.g. Sulu moved from BARMM to Region IX in PSGC 3Q 2026), so fall back
  // to a province-name match anywhere when the region doesn't match.
  const inRegion = named.filter((r) => r.region === chain.region.psgc);
  const cands = inRegion.length ? inRegion : named.filter((r) => normName(r.parent) === prov);
  const hit = cands.length <= 1 ? cands[0] : cands.find((r) => normName(r.parent) === prov);
  if (!hit) return undefined;
  // CrimeWatch's table repeats one set of figures for some same-named municipalities (e.g. the three
  // "Quezon"s in Isabela, Nueva Vizcaya and Nueva Ecija). Flag those instead of showing them as fact.
  const suspect = named.some((r) => r !== hit && r.pop2020 === hit.pop2020 && r.pop2024 === hit.pop2024);
  return { ...hit, suspect };
}

export const placeUrl = (slug: string) => `${CW}/places/${slug}/`;
