// Live air quality from the World Air Quality Index project (aqicn.org): the nearest monitoring station's
// current reading. WAQI's terms forbid caching or redistributing its data, so it is fetched live for
// each report and never stored or bundled. Only used when a token is configured: VITE_WAQI_TOKEN for
// the site, WAQI_TOKEN (or VITE_WAQI_TOKEN) for the MCP server.
import { getText, HttpError } from './http';
import { haversine, type LngLat } from './geo';

/** A station further than this says little about the air here. */
export const LIVE_REACH_KM = 25;

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
const token = (): string | undefined => import.meta.env?.VITE_WAQI_TOKEN || env?.WAQI_TOKEN || env?.VITE_WAQI_TOKEN || undefined;
export const liveAirEnabled = () => Boolean(token());

/** US EPA AQI bands, as WAQI reports them. */
export const AQI_BANDS = [
  { max: 50, label: 'Good' },
  { max: 100, label: 'Moderate' },
  { max: 150, label: 'Unhealthy for sensitive groups' },
  { max: 200, label: 'Unhealthy' },
  { max: 300, label: 'Very unhealthy' },
  { max: Infinity, label: 'Hazardous' },
] as const;
export const bandOf = (aqi: number) => AQI_BANDS.findIndex((b) => aqi <= b.max);

export type LiveAir = {
  aqi: number;
  band: number;
  /** Main pollutant code, e.g. pm25. */
  dominant: string | null;
  /** Per-pollutant US AQI sub-indices (not concentrations). */
  pollutants: Partial<Record<'pm25' | 'pm10' | 'o3' | 'no2' | 'so2' | 'co', number>>;
  station: { name: string; url: string; lat: number; lon: number; km: number };
  time: string;
  /** No report for over six hours when fetched. */
  stale: boolean;
  attributions: { name: string; url: string }[];
};

type Feed = {
  status: string;
  data: string | {
    aqi: number | string; dominentpol?: string; iaqi?: Record<string, { v: number }>;
    city: { geo: [number, number]; name: string; url: string }; time: { iso?: string; s: string; tz?: string };
    attributions?: { name: string; url: string }[];
  };
};

const POLLUTANTS = ['pm25', 'pm10', 'o3', 'no2', 'so2', 'co'] as const;

/** Turns a feed response into a reading, or undefined when the station is out of reach or offline. */
export function parseFeed(feed: Feed, p: LngLat): LiveAir | undefined {
  if (feed.status !== 'ok' || typeof feed.data === 'string') throw new Error(`WAQI: ${typeof feed.data === 'string' ? feed.data : feed.status}`);
  const d = feed.data;
  const aqi = Number(d.aqi);
  if (!Number.isFinite(aqi)) return undefined; // "-" when the station has no current reading
  const [lat, lon] = d.city.geo.map(Number);
  const km = haversine(p, { lat, lon }) / 1000;
  if (km > LIVE_REACH_KM) return undefined;
  const time = d.time.iso ?? `${d.time.s.replace(' ', 'T')}${d.time.tz ?? ''}`;
  const pollutants: LiveAir['pollutants'] = {};
  for (const k of POLLUTANTS) if (d.iaqi?.[k]) pollutants[k] = d.iaqi[k].v;
  return {
    aqi, band: bandOf(aqi), dominant: d.dominentpol || null, pollutants,
    station: { name: d.city.name, url: d.city.url, lat, lon, km },
    time,
    stale: Date.now() - Date.parse(time) > 6 * 3600e3,
    attributions: d.attributions ?? [],
  };
}

/**
 * Nearest station's current reading, or undefined when there is no token or no station within reach.
 * The point is rounded to about 1 km before it leaves the browser.
 */
export async function liveAirAt(p: LngLat): Promise<LiveAir | undefined> {
  const key = token();
  if (!key) return undefined;
  const lat = p.lat.toFixed(2), lon = p.lon.toFixed(2);
  let text: string;
  try {
    text = await getText(`https://api.waqi.info/feed/geo:${lat};${lon}/?token=${encodeURIComponent(key)}`, undefined, 10000);
  } catch (e) {
    throw new Error(e instanceof HttpError ? `WAQI answered HTTP ${e.status}` : 'WAQI did not respond'); // no token in messages
  }
  return parseFeed(JSON.parse(text) as Feed, p);
}
