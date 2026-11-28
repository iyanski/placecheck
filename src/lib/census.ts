// 2020 barangay census, converted by scripts/build-data.mjs and hosted with the app.
import { cachedJson, HttpError } from './http';
import type { AreaChain } from './boundaries';
import { normName } from './crimewatch';

export type BgyPop = { name: string; total: number; male: number; female: number; age0to14: number; age15to64: number; age65plus: number; medianAge: number | null };
type Totals = Omit<BgyPop, 'name'>;
export type CensusDoc = { source: string; sourceUrl: string; year: number; municity: { psgc: string; name: string }; totals: Totals; barangays: Record<string, BgyPop> };
export type BgyCensus = { barangay?: BgyPop; matchedBy?: 'psgc' | 'name'; city: Totals; rank?: number; count: number; source: string; sourceUrl: string; year: number };

// import.meta.env only exists under Vite; the MCP server bundle runs without it.
export const DATA_BASE = `${import.meta.env?.BASE_URL ?? '/'}data`;

export async function barangayCensus(chain: AreaChain): Promise<BgyCensus | undefined> {
  if (!chain.municity) return undefined;
  let doc: CensusDoc;
  try {
    doc = await cachedJson<CensusDoc>(`${DATA_BASE}/pop2020/${chain.municity.psgc}.json`);
  } catch (e) {
    // 404, or a dev server answering a missing file with index.html
    if ((e instanceof HttpError && e.status === 404) || e instanceof SyntaxError) return undefined;
    throw e;
  }
  const list = Object.entries(doc.barangays);
  let barangay: BgyPop | undefined, matchedBy: BgyCensus['matchedBy'];
  if (chain.barangay) {
    barangay = doc.barangays[chain.barangay.psgc];
    matchedBy = barangay && 'psgc';
    if (!barangay) {
      // Barangays recoded since 2020: fall back to the name within the same city.
      const want = normName(chain.barangay.name);
      barangay = list.find(([, b]) => normName(b.name) === want)?.[1];
      matchedBy = barangay && 'name';
    }
  }
  const sorted = list.map(([, b]) => b.total).sort((a, b) => b - a);
  const rank = barangay ? sorted.indexOf(barangay.total) + 1 : undefined;
  return { barangay, matchedBy, city: doc.totals, rank, count: list.length, source: doc.source, sourceUrl: doc.sourceUrl, year: doc.year };
}
