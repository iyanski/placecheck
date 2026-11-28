// Address -> coordinates for the MCP server.
//
// Order: pasted coordinates, then Google Places (New) Text Search when a server key is configured,
// otherwise the public Nominatim server, which allows at most one request a second from an
// identified client. The site's own Google key is a browser key locked to referrers and does not
// work here; GOOGLE_MAPS_SERVER_KEY is a separate key, sent as a header so it never appears in a URL,
// an error message or a log line.
import { geocode as nominatim, inPhilippines, parseCoords, PH_BOUNDS, type Place } from '../src/lib/geocode';

export type GeoHit = Place & { source: 'coordinates' | 'google' | 'nominatim' };

export const USER_AGENT = 'PlaceCheck-MCP/0.1 (+https://github.com/iyanski/placecheck)';

const googleKey = () => process.env.GOOGLE_MAPS_SERVER_KEY?.trim() || undefined;
export const geocoderName = () => (googleKey() ? 'Google Places (New) Text Search' : 'OpenStreetMap Nominatim');

/** Google place types -> how precisely the hit pins an address. */
export function googlePrecision(types: string[] = []): Place['precision'] {
  if (types.some((t) => ['street_address', 'premise', 'subpremise', 'establishment', 'point_of_interest'].includes(t))) return 'exact';
  if (types.includes('route') || types.includes('intersection')) return 'street';
  return 'area';
}

/** "SM Seaside City Cebu, Cebu City, Cebu" without repeating a name the address already starts with. */
export const googleLabel = (name?: string, address?: string) =>
  !name ? address ?? '' : !address || address.startsWith(name) ? address ?? name : `${name}, ${address}`;

type GooglePlace ={ formattedAddress?: string; displayName?: { text: string }; location?: { latitude: number; longitude: number }; types?: string[]; primaryType?: string };

async function google(q: string, key: string, limit: number): Promise<GeoHit[]> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': key,
        'x-goog-fieldmask': 'places.formattedAddress,places.displayName,places.location,places.types,places.primaryType',
      },
      body: JSON.stringify({
        textQuery: q,
        regionCode: 'PH',
        languageCode: 'en',
        pageSize: limit,
        locationRestriction: { rectangle: { low: { latitude: PH_BOUNDS.south, longitude: PH_BOUNDS.west }, high: { latitude: PH_BOUNDS.north, longitude: PH_BOUNDS.east } } },
      }),
    });
    // Status only: Google's error bodies can echo request details.
    if (!r.ok) throw new Error(`Google Places answered HTTP ${r.status}`);
    const { places = [] } = (await r.json()) as { places?: GooglePlace[] };
    return places.flatMap((p): GeoHit[] => p.location ? [{
      lat: p.location.latitude,
      lon: p.location.longitude,
      label: googleLabel(p.displayName?.text, p.formattedAddress),
      kind: p.primaryType ?? p.types?.[0] ?? 'place',
      precision: googlePrecision(p.types),
      source: 'google',
    }] : []);
  } finally {
    clearTimeout(t);
  }
}

// Nominatim: cache answers (its policy asks clients to), and refuse rather than queue for ages when
// many requests arrive at once on one instance.
const CACHE_MAX = 500, CACHE_TTL = 24 * 3600e3, MAX_QUEUE = 15;
const cache = new Map<string, { at: number; hits: GeoHit[] }>();
let queued = 0;

async function osm(q: string, limit: number): Promise<GeoHit[]> {
  const key = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const c = cache.get(key);
  if (c && Date.now() - c.at < CACHE_TTL) return c.hits.slice(0, limit);
  if (queued >= MAX_QUEUE) throw new Error('The address search is busy right now. Try again in a few seconds, or pass coordinates instead.');
  queued++;
  try {
    const hits = (await nominatim(q, { headers: { 'user-agent': USER_AGENT } })).map((h): GeoHit => ({ ...h, source: 'nominatim' }));
    cache.delete(key);
    cache.set(key, { at: Date.now(), hits });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    return hits.slice(0, limit);
  } finally {
    queued--;
  }
}

export async function findAddress(q: string, limit = 5): Promise<GeoHit[]> {
  const coords = parseCoords(q);
  if (coords) return [{ ...coords, label: `${coords.lat}, ${coords.lon}`, kind: 'coordinates', precision: 'exact', source: 'coordinates' }];
  const key = googleKey();
  const hits = key ? await google(q, key, limit) : await osm(q, limit);
  return hits.filter(inPhilippines);
}
