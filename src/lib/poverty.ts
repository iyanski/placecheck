// City and municipal poverty incidence (PSA small area estimates), converted by scripts/build-data.mjs.
import { cachedJson } from './http';
import { DATA_BASE } from './census';

/** [incidence %, coefficient of variation %, 90% CI lower, 90% CI upper] */
export type Est = [number, number | null, number | null, number | null];
type Doc = { source: string; sourceUrl: string; years: number[]; areas: Record<string, { name: string; est: Record<string, Est>; from?: 'districts' }> };

export type Poverty = {
  latest: { year: number; est: Est };
  series: { year: number; est: Est }[];
  /** Share of cities and municipalities with a higher incidence in the same year, 0-1. */
  lessPoorThan: number;
  peers: number;
  fromDistricts: boolean;
  /** Only 2018 is published for highly urbanised cities so far. */
  hucOnly2018: boolean;
};

/** PSA treats estimates with a coefficient of variation above 20% as less reliable. */
export const LOW_PRECISION_CV = 20;

export async function povertyFor(psgc: string): Promise<Poverty | undefined> {
  const doc = await cachedJson<Doc>(`${DATA_BASE}/poverty/sae.json`);
  const a = doc.areas[psgc];
  if (!a) return undefined;
  const series = Object.entries(a.est).map(([y, est]) => ({ year: Number(y), est })).sort((x, y) => x.year - y.year);
  const latest = series.at(-1)!;
  const peers = Object.values(doc.areas).map((o) => o.est[latest.year]?.[0]).filter((v): v is number => v != null);
  const lessPoorThan = peers.filter((v) => v > latest.est[0]).length / peers.length;
  const top = Math.max(...doc.years);
  return { latest, series, lessPoorThan, peers: peers.length, fromDistricts: a.from === 'districts', hucOnly2018: latest.year === 2018 && top > 2018 };
}
