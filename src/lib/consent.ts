// Analytics consent. Google Tag Manager is not loaded at all until the visitor accepts (index.html
// defines window.pcLoadGtm and calls it on later visits when the stored choice is "granted").
// Declining after accepting clears Google Analytics cookies and reloads, so the tag is gone.

export const CONSENT_KEY = 'placecheck:consent';
export const CONSENT_OPEN = 'placecheck:consent-open';
export type Consent = 'granted' | 'denied';

type Win = {
  localStorage?: Storage;
  dataLayer?: unknown[];
  pcLoadGtm?: () => void;
  pcGtmLoaded?: boolean;
  document?: { cookie: string };
  location?: { hostname: string; reload: () => void };
};

export function storedConsent(win: Win = globalThis as Win): Consent | null {
  try {
    const v = win.localStorage?.getItem(CONSENT_KEY);
    return v === 'granted' || v === 'denied' ? v : null;
  } catch {
    return null; // storage blocked: ask again next time; nothing loads meanwhile
  }
}

/** Google Analytics cookies (_ga, _ga_<id>, _gid) on this host and each parent domain. */
export function clearAnalyticsCookies(win: Win = globalThis as Win) {
  const doc = win.document, host = win.location?.hostname;
  if (!doc || !host) return;
  const names = doc.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => /^_ga($|_)|^_gid$|^_gat/.test(n));
  const parts = host.split('.');
  const domains = ['', ...parts.slice(0, -1).map((_, i) => `; domain=.${parts.slice(i).join('.')}`)];
  for (const n of names) for (const d of domains) doc.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`;
}

export function setConsent(choice: Consent, win: Win = globalThis as Win) {
  try { win.localStorage?.setItem(CONSENT_KEY, choice); } catch { /* private mode: applies to this visit only */ }
  if (choice === 'granted') {
    win.pcLoadGtm?.();
    return;
  }
  // gtag() pushes the arguments object; Consent Mode reads it in that shape.
  const dl = (win.dataLayer ??= []);
  (function gtag(..._: unknown[]) { dl.push(arguments); })('consent', 'update', { analytics_storage: 'denied' });
  clearAnalyticsCookies(win);
  if (win.pcGtmLoaded) win.location?.reload(); // unload the tag that is already running
}

/** The footer's "Cookie settings" button reopens the bar. */
export const openConsent = () => dispatchEvent(new Event(CONSENT_OPEN));
