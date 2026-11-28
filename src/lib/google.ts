// Address autocomplete from Google Places (New), through the Maps JavaScript API.
// Optional: without VITE_MAP_API_KEY, or if Google fails to load, search falls back to Nominatim.
//
// The key ships in the client bundle (any browser Maps key does), so restrict it in Google Cloud
// to HTTP referrers and to the Maps JavaScript API + Places API (New).
//
// Billing: one AutocompleteSessionToken spans the keystrokes and the final fetchFields, so a
// search is billed as one session rather than per keystroke.
import type { Place } from './geocode';

const KEY: string | undefined = import.meta.env.VITE_MAP_API_KEY;
export const googleEnabled = Boolean(KEY);

// Minimal typings for the parts of google.maps.places we use (avoids a @types dependency).
type SessionToken = object;
type PlacePrediction = {
  placeId: string;
  text: { text: string };
  mainText?: { text: string } | null;
  secondaryText?: { text: string } | null;
  types: string[];
  toPlace(): GPlace;
};
type GPlace = {
  location?: { lat(): number; lng(): number } | null;
  formattedAddress?: string | null;
  displayName?: string | null;
  types?: string[];
  fetchFields(o: { fields: string[] }): Promise<unknown>;
};
type PlacesLib = {
  AutocompleteSessionToken: new () => SessionToken;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(req: Record<string, unknown>): Promise<{ suggestions: { placePrediction: PlacePrediction | null }[] }>;
  };
};
type GoogleNs = { maps: { importLibrary(name: string): Promise<unknown> } };

let boot: Promise<GoogleNs> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();

/** Called if Google rejects the key after load (bad referrer, API not enabled). */
export function onGoogleAuthFailure(l: () => void) {
  if (authFailed) l();
  authListeners.add(l);
  return () => { authListeners.delete(l); };
}

/** Loads the Maps JS API once (the documented inline bootstrap, minus the dynamic-import shim). */
function google(): Promise<GoogleNs> {
  if (!KEY) return Promise.reject(new Error('No Google Maps key configured'));
  if (authFailed) return Promise.reject(new Error('Google rejected the Maps API key'));
  boot ??= new Promise<GoogleNs>((resolve, reject) => {
    const w = window as unknown as { google?: GoogleNs; gm_authFailure?: () => void; __pcGmReady?: () => void };
    w.gm_authFailure = () => { authFailed = true; boot = null; authListeners.forEach((l) => l()); reject(new Error('Google rejected the Maps API key')); };
    w.__pcGmReady = () => resolve(w.google!);
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: KEY, v: 'weekly', loading: 'async', callback: '__pcGmReady', language: 'en', region: 'PH' })}`;
    s.async = true;
    s.onerror = () => { boot = null; reject(new Error('Could not load Google Maps')); };
    document.head.append(s);
  });
  return boot;
}

/** google.maps.importLibrary, typed loosely by the caller. */
export const importGoogle = async <T>(name: string): Promise<T> => (await google()).maps.importLibrary(name) as Promise<T>;

const places = () => importGoogle<PlacesLib>('places');

export type Suggestion = { id: string; main: string; secondary: string; text: string; types: string[]; prediction: PlacePrediction };

let token: SessionToken | null = null;

export async function suggest(input: string): Promise<Suggestion[]> {
  const g = await places();
  token ??= new g.AutocompleteSessionToken();
  const { suggestions } = await g.AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input,
    sessionToken: token,
    includedRegionCodes: ['ph'],
    language: 'en',
    region: 'ph',
  });
  return suggestions.flatMap(({ placePrediction: p }) =>
    p ? [{ id: p.placeId, main: p.mainText?.text ?? p.text.text, secondary: p.secondaryText?.text ?? '', text: p.text.text, types: p.types, prediction: p }] : [],
  );
}

/** Street-level types and finer count as an exact point; a route is a street; anything else is an area. */
export function precisionOfTypes(types: string[]): Place['precision'] {
  const t = new Set(types);
  if (['street_address', 'premise', 'subpremise', 'establishment', 'point_of_interest', 'plus_code'].some((x) => t.has(x))) return 'exact';
  if (t.has('route') || t.has('intersection')) return 'street';
  return 'area';
}

/** Resolves a picked suggestion to coordinates. Ends the billing session. */
export async function resolve(s: Suggestion): Promise<Place> {
  const place = s.prediction.toPlace();
  await place.fetchFields({ fields: ['location', 'formattedAddress', 'displayName', 'types'] });
  token = null;
  const loc = place.location;
  if (!loc) throw new Error('Google returned no location for this place');
  const types = place.types ?? s.types;
  return {
    lat: loc.lat(),
    lon: loc.lng(),
    label: s.text || place.formattedAddress || place.displayName || '',
    kind: types[0] ?? 'place',
    precision: precisionOfTypes(types),
  };
}
