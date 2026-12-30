// PhilHealth-accredited YAKAP clinics (primary care) in a city or municipality, from
// public/data/yakap/towns/<PSGC>.json (built by `npm run data -- yakap` from PhilHealth's monthly PDF).
// The list has no coordinates, so clinics are listed for the address's town rather than by distance.
import { cachedJson, HttpError } from './http';
import { DATA_BASE } from './census';

export type YakapClinic = {
  name: string;
  sector: 'government' | 'private';
  street: string;
  tel: string;
  phones: string[];
  email: string;
  accreditedUntil: string;
};
export type YakapTown = { source: string; sourceUrl: string; asOf: string; psgc: string; town: string; clinics: YakapClinic[] };

/** The town's clinics; an empty list when PhilHealth lists none there (no file). */
export async function yakapFor(psgc: string, townName: string): Promise<YakapTown> {
  try {
    return await cachedJson<YakapTown>(`${DATA_BASE}/yakap/towns/${psgc}.json`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return { source: YAKAP_SRC.label, sourceUrl: YAKAP_SRC.href, asOf: '', psgc, town: townName, clinics: [] };
    throw e;
  }
}

/** "0917-123-4567" -> "tel:09171234567", for a tap-to-call link; null when it isn't a plain number. */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[\s()-]/g, '');
  return /^\+?\d{7,13}$/.test(digits) ? `tel:${digits}` : null;
}

/** "2026-11-30" -> "November 30, 2026". */
export const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });

/** The guide page, opened on one clinic when given (the clinic is looked up by name in its town's file). */
export const yakapGuideUrl = (town?: string, clinic?: string) =>
  town && clinic ? `/yakap/?${new URLSearchParams({ town, clinic })}` : '/yakap/';

export const YAKAP_SRC = { label: 'PhilHealth list of accredited YAKAP clinics', href: 'https://www.philhealth.gov.ph/partners/providers/facilities/accredited/YAKAP.pdf' };
