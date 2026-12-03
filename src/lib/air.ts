// Air quality near a point: OpenWeather's modelled hourly air quality for about 140 points across the
// Philippines, summarised over the last twelve months by scripts/build-data.mjs (`npm run data -- air`)
// from BwandoWando's Kaggle dataset.
import { cachedJson } from './http';
import { DATA_BASE } from './census';
import { haversine, type LngLat } from './geo';

export type AirPoint = {
  /** The dataset's name for the point; sometimes a same-named place elsewhere, so not shown. */
  label: string;
  lon: number;
  lat: number;
  /** City/municipality the point is in. */
  psgc: string | null;
  town: string | null;
  hours: number;
  coverage: number;
  /** Share of hours (%) at each OpenWeather index level: Good, Fair, Moderate, Poor, Very poor. */
  levels: number[];
  pm2_5: number;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  so2: number | null;
  co: number | null;
  /** Mean PM2.5 per month, aligned with AirDoc.months. */
  monthly: (number | null)[];
};

export type AirDoc = { source: string; sourceUrl: string; upstreamUrl: string; licence: string; retrieved: string; months: string[]; levels: string[]; points: AirPoint[] };

export type Air = { point: AirPoint; km: number; sameTown: boolean; months: string[]; sourceUrl: string };

/** Beyond this the modelled air at the nearest point says little about here. */
export const AIR_REACH_KM = 25;

/** Annual PM2.5 guideline values, µg/m³: DENR (DAO 2013-13, from 2016) and WHO (2021). */
export const PM25_GUIDE = { denr: 25, who: 5 };

export const goodOrFair = (p: AirPoint) => Math.round(p.levels[0] + p.levels[1]);

/** The point in the same city/municipality (nearest if several), else the nearest within AIR_REACH_KM. */
export function airAt(doc: AirDoc, p: LngLat, townPsgc?: string): Air | undefined {
  const ranked = doc.points.map((point) => ({ point, km: haversine(p, point) / 1000 })).sort((a, b) => a.km - b.km);
  const same = townPsgc ? ranked.find((r) => r.point.psgc === townPsgc) : undefined;
  const pick = same ?? ranked.find((r) => r.km <= AIR_REACH_KM);
  return pick && { ...pick, sameTown: Boolean(same), months: doc.months, sourceUrl: doc.sourceUrl };
}

export const loadAir = () => cachedJson<AirDoc>(`${DATA_BASE}/air/aqi.json`);

export async function airFor(p: LngLat, townPsgc?: string) {
  return airAt(await loadAir(), p, townPsgc);
}

/** For a city/municipality page: only a point inside it. */
export async function airForTown(psgc: string) {
  const doc = await loadAir();
  const ps = doc.points.filter((x) => x.psgc === psgc);
  if (!ps.length) return undefined;
  const point = ps.reduce((a, b) => (b.coverage > a.coverage ? b : a));
  return { point, km: 0, sameTown: true, months: doc.months, sourceUrl: doc.sourceUrl } satisfies Air;
}
