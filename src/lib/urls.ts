import type { Place } from './geocode';

export const reportUrl = (p: Pick<Place, 'lat' | 'lon' | 'label' | 'precision'>) =>
  `/?${new URLSearchParams({ q: p.label, lat: p.lat.toFixed(6), lon: p.lon.toFixed(6), ...(p.precision !== 'exact' && { p: p.precision }) })}`;

export const searchUrl = (q: string) => `/?${new URLSearchParams({ q: q.trim() })}`;

/** Directory URLs nest by PSGC: /places/{region}/{province}/{city}/. */
export const placesUrl = (...codes: (string | undefined)[]) => {
  const parts = codes.filter(Boolean);
  return parts.length ? `/places/${parts.join('/')}/` : '/places/';
};
