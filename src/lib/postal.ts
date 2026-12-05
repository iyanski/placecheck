// ZIP codes per city/municipality (public/data/postal/zip.json, built by `npm run data -- postal` from
// GeoNames, CC BY 4.0). Most towns have one ZIP; Metro Manila cities, Davao and a few others have one
// per post office area.
import { cachedJson } from './http';
import { DATA_BASE } from './census';

export type ZipArea = { zip: string; area: string };
export type PostalDoc = { source: string; sourceUrl: string; licence: string; towns: Record<string, [string, string][]> };

export const loadPostal = () => cachedJson<PostalDoc>(`${DATA_BASE}/postal/zip.json`);

/** A town's ZIP codes in order, the town's own (no area) first among equals. */
export const zipsIn = (doc: PostalDoc, psgc: string): ZipArea[] => (doc.towns[psgc] ?? []).map(([zip, area]) => ({ zip, area }));

export const zipsFor = async (psgc: string): Promise<ZipArea[]> => zipsIn(await loadPostal(), psgc);

/** "1100", "ZIP 1100", "zip code 1100", "PH 1100": the ZIP, or null when the text is anything else. */
export function parseZip(text: string): string | null {
  const m = /^\s*(?:(?:zip|postal)\s*(?:code)?\s*:?\s*|ph\s*)?(\d{4})\s*$/i.exec(text);
  return m ? m[1] : null;
}

/** Every town a ZIP belongs to (usually one), with the post office area when the town has several. */
export function townsForZip(doc: PostalDoc, zip: string): { psgc: string; area: string }[] {
  const out: { psgc: string; area: string }[] = [];
  for (const [psgc, list] of Object.entries(doc.towns)) {
    for (const [z, area] of list) if (z === zip) out.push({ psgc, area });
  }
  return out;
}

/** "2900" for one ZIP, "1100–1138" for several, "" for none. */
export function zipLabel(list: ZipArea[]): string {
  if (!list.length) return '';
  const sorted = list.map((z) => z.zip).sort();
  return sorted.length === 1 ? sorted[0] : `${sorted[0]}–${sorted[sorted.length - 1]}`;
}

type Node = { psgc: string; name: string; kind: string; children?: Node[] };
export type ZipPlace = { zip: string; area: string; psgc: string; name: string; province: { psgc: string; name: string }; region: { psgc: string; name: string } };

/** The towns a ZIP belongs to, with their province and region (for /places/ links). */
export async function placesForZip(zip: string): Promise<ZipPlace[]> {
  const [doc, index] = await Promise.all([loadPostal(), cachedJson<{ regions: Node[] }>(`${DATA_BASE}/places/index.json`)]);
  const hits = townsForZip(doc, zip);
  if (!hits.length) return [];
  const out: ZipPlace[] = [];
  for (const r of index.regions) for (const p of r.children ?? []) for (const m of p.children ?? []) {
    for (const h of hits) {
      if (h.psgc === m.psgc) out.push({ zip, area: h.area, psgc: m.psgc, name: m.name, province: { psgc: p.psgc, name: p.name }, region: { psgc: r.psgc, name: r.name } });
    }
  }
  return out;
}
