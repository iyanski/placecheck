// Page views for Google Tag Manager (container in index.html). The first view is GTM's own; this
// adds one per in-app navigation, as a `pc_page_view` dataLayer event.
//
// Report URLs carry the searched address (?q=…&lat=…&lon=…), so the event sends the path only, never
// the query, and a generic title on report pages. In GTM, point the GA4 tag's page_location at the
// `page_location` dataLayer variable so the first view drops the query too.

type DataLayer = { push: (o: Record<string, unknown>) => void };

/** "/?q=Colon%20St&lat=…" -> "https://placecheck.bettergov.ph/" */
export const pageLocation = (href: string) => {
  const u = new URL(href);
  return u.origin + u.pathname;
};

export const pageTitle = (href: string, title: string) => (new URL(href).searchParams.has('q') ? 'Area report · PlaceCheck' : title);

let last: string | null = null;

/** Called on every navigation; sends one event per change of path (query-only changes don't count). */
export function trackPageView(win: { location: { href: string }; document: { title: string }; dataLayer?: DataLayer } = window as never) {
  const href = win.location.href;
  const path = new URL(href).pathname + (new URL(href).searchParams.has('q') ? '?report' : '');
  if (last === null) { last = path; return; } // first load: GTM's own page view covers it
  if (path === last) return;
  last = path;
  // Wait a frame so the new page's <title> (set in an effect) is in place.
  setTimeout(() => win.dataLayer?.push({
    event: 'pc_page_view',
    page_location: pageLocation(href),
    page_path: new URL(href).pathname,
    page_title: pageTitle(href, win.document.title),
  }), 50);
}

/** For tests. */
export const resetTracking = () => { last = null; };
