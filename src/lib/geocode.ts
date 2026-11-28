// Address -> coordinates. Nominatim's public server: max 1 request/second, no autocomplete,
// so we only search on submit. Swap for Photon or a hosted instance before launch.
import { getText } from './http';
import type { LngLat } from './geo';

export type Place = LngLat & { label: string; kind: string; precision: 'exact' | 'street' | 'area' };

const NOMINATIM = 'https://nominatim.openstreetmap.org';

// PH bounding box incl. Batanes and Tawi-Tawi.
export const PH_BOUNDS = { west: 116.0, south: 4.3, east: 127.2, north: 21.3 };
export const inPhilippines = (p: LngLat) =>
  p.lon >= PH_BOUNDS.west && p.lon <= PH_BOUNDS.east && p.lat >= PH_BOUNDS.south && p.lat <= PH_BOUNDS.north;

type NominatimHit = { lat: string; lon: string; display_name: string; addresstype?: string; type: string; class?: string; category?: string; place_rank: number };

// Calls queue behind each other, so concurrent searches (the MCP server) still go out 1.1 s apart.
let last = 0;
let queue: Promise<void> = Promise.resolve();
function throttle(): Promise<void> {
  queue = queue.then(async () => {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
  });
  return queue;
}

function precisionOf(rank: number): Place['precision'] {
  if (rank >= 28) return 'exact'; // building / house number
  if (rank >= 26) return 'street';
  return 'area';
}

/** `init` lets a server identify itself (Nominatim's policy asks for a User-Agent); browsers can't set one. */
export async function geocode(q: string, init?: RequestInit): Promise<Place[]> {
  await throttle();
  const u = new URL(`${NOMINATIM}/search`);
  u.search = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'ph', limit: '6', 'accept-language': 'en' }).toString();
  const hits = JSON.parse(await getText(u.toString(), init)) as NominatimHit[];
  return hits.map((h) => ({
    lat: +h.lat,
    lon: +h.lon,
    label: h.display_name,
    kind: h.addresstype ?? h.type,
    precision: precisionOf(h.place_rank),
  }));
}

/** Parses "14.5995, 120.9842" so people can paste coordinates. */
export function parseCoords(q: string): LngLat | null {
  const m = q.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{2,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const p = { lat: +m[1], lon: +m[2] };
  return inPhilippines(p) ? p : null;
}
