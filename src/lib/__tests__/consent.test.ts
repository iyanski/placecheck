import { describe, expect, it, vi } from 'vitest';
import { CONSENT_KEY, clearAnalyticsCookies, setConsent, storedConsent } from '../consent';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } } as unknown as Storage;
};

describe('consent', () => {
  it('is unanswered until a choice is stored, and ignores junk', () => {
    const win = { localStorage: store() };
    expect(storedConsent(win)).toBeNull();
    win.localStorage.setItem(CONSENT_KEY, 'maybe');
    expect(storedConsent(win)).toBeNull();
  });

  it('loads Tag Manager only when accepted', () => {
    const pcLoadGtm = vi.fn();
    const win = { localStorage: store(), pcLoadGtm };
    setConsent('denied', win);
    expect(pcLoadGtm).not.toHaveBeenCalled();
    setConsent('granted', win);
    expect(storedConsent(win)).toBe('granted');
    expect(pcLoadGtm).toHaveBeenCalledOnce();
  });

  it('declining after accepting denies, clears cookies and reloads to drop the tag', () => {
    const reload = vi.fn();
    const win = { localStorage: store(), pcGtmLoaded: true, dataLayer: [] as unknown[], document: { cookie: '' }, location: { hostname: 'placecheck.bettergov.ph', reload } };
    setConsent('denied', win);
    expect(Array.from(win.dataLayer[0] as ArrayLike<unknown>)).toEqual(['consent', 'update', { analytics_storage: 'denied' }]);
    expect(reload).toHaveBeenCalledOnce();
    expect(storedConsent(win)).toBe('denied');
  });

  it('expires GA cookies on the host and parent domains', () => {
    const set: string[] = [];
    const doc = { get cookie() { return '_ga=GA1.1.1; _ga_ABC=GS1; theme=dark'; }, set cookie(v: string) { set.push(v); } };
    clearAnalyticsCookies({ document: doc, location: { hostname: 'placecheck.bettergov.ph', reload: () => {} } });
    expect(set.filter((c) => c.startsWith('_ga='))).toHaveLength(3); // host, .placecheck.bettergov.ph, .bettergov.ph
    expect(set.some((c) => c.startsWith('theme='))).toBe(false);
  });

  it('survives blocked storage', () => {
    const win = { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } as unknown as Storage };
    expect(storedConsent(win)).toBeNull();
    expect(() => setConsent('granted', win)).not.toThrow();
  });
});
