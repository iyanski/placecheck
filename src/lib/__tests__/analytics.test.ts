import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageLocation, pageTitle, resetTracking, trackPageView } from '../analytics';

describe('analytics', () => {
  beforeEach(() => { resetTracking(); vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('strips the query (the searched address) from page_location', () => {
    expect(pageLocation('https://placecheck.bettergov.ph/?q=12%20Colon%20St&lat=10.3&lon=123.9')).toBe('https://placecheck.bettergov.ph/');
    expect(pageTitle('https://x.ph/?q=12%20Colon%20St', 'Barangay Central · PlaceCheck')).toBe('Area report · PlaceCheck');
    expect(pageTitle('https://x.ph/places/', 'Places directory · PlaceCheck')).toBe('Places directory · PlaceCheck');
  });

  it('skips the landing view and query-only changes, sends one event per new path', () => {
    const pushed: Record<string, unknown>[] = [];
    const win = { location: { href: 'https://x.ph/' }, document: { title: 'Home' }, dataLayer: { push: (o: Record<string, unknown>) => { pushed.push(o); } } };
    trackPageView(win);
    win.location.href = 'https://x.ph/places/'; win.document.title = 'Places';
    trackPageView(win);
    trackPageView(win);
    win.location.href = 'https://x.ph/?q=Colon&lat=1&lon=2';
    trackPageView(win);
    win.location.href = 'https://x.ph/?q=Colon&lat=1&lon=2&p=street';
    trackPageView(win);
    vi.runAllTimers();
    expect(pushed).toEqual([
      { event: 'pc_page_view', page_location: 'https://x.ph/places/', page_path: '/places/', page_title: 'Places' },
      { event: 'pc_page_view', page_location: 'https://x.ph/', page_path: '/', page_title: 'Area report · PlaceCheck' },
    ]);
  });
});
