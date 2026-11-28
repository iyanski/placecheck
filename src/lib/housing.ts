// BSP Residential Property Price Index for the area a city or municipality falls in.
// Converted by scripts/build-data.mjs from data/manual/bsp-rppi.json.
import { cachedJson } from './http';
import { DATA_BASE } from './census';

export type RppiArea = { name: string; yoy: number; qoq: number; median: { all: number; condo: number; house: number }; covers?: string; places?: number };
type Doc = { source: string; publisher: string; sourceUrl: string; quarter: string; basis: string; areas: Record<string, RppiArea>; members: Record<string, string> };

export type Housing = { id: string; area: RppiArea; national: RppiArea; quarter: string; basis: string; sourceUrl: string };

export async function housingFor(psgc: string): Promise<Housing> {
  const doc = await cachedJson<Doc>(`${DATA_BASE}/housing/rppi.json`);
  const id = doc.members[psgc] ?? 'other';
  return { id, area: doc.areas[id], national: doc.areas.ph, quarter: doc.quarter, basis: doc.basis, sourceUrl: doc.sourceUrl };
}
