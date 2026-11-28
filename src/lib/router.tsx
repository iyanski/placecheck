// A tiny History API router: path URLs, no dependency. The host must serve index.html for unknown
// paths (SPA fallback); Vite's dev server already does.
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { trackPageView } from './analytics';

const listeners = new Set<() => void>();
const notify = () => {
  listeners.forEach((l) => l());
  trackPageView();
};
if (typeof window !== 'undefined') {
  addEventListener('popstate', notify);
  trackPageView(); // remembers the landing path
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function navigate(to: string, opts: { replace?: boolean; keepScroll?: boolean } = {}) {
  history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
  if (!opts.keepScroll) scrollTo(0, 0);
  notify();
}

/** Current path + query, re-rendering on navigation. */
export function useLocation(): URL {
  const snap = () => location.pathname + location.search;
  const href = useSyncExternalStore(subscribe, snap, snap); // server snapshot: build-time prerender sets a location
  return new URL(href, location.origin);
}

/** <a> that navigates in-app; modified clicks (new tab etc.) behave as normal links. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={click} {...rest} />;
}
