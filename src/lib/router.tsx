// A tiny History API router: path URLs, no dependency. The host must serve index.html for unknown
// paths (SPA fallback); Vite's dev server already does.
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { trackPageView } from './analytics';
import { currentLocale, withLocale, type Locale } from '../i18n';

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

/** Internal links stay in the current language unless a locale is given (the language switcher). */
const localize = (href: string, locale?: Locale) => withLocale(href, locale ?? currentLocale());

export function navigate(to: string, opts: { replace?: boolean; keepScroll?: boolean; locale?: Locale } = {}) {
  history[opts.replace ? 'replaceState' : 'pushState'](null, '', localize(to, opts.locale));
  if (!opts.keepScroll) scrollTo(0, 0);
  notify();
}

/** Current path + query, re-rendering on navigation. */
export function useLocation(): URL {
  const snap = () => location.pathname + location.search;
  const href = useSyncExternalStore(subscribe, snap, snap); // server snapshot: build-time prerender sets a location
  return new URL(href, location.origin);
}

/**
 * <a> that navigates in-app; modified clicks (new tab etc.) behave as normal links. Internal hrefs
 * are written in English ("/places/") and get the current language's prefix ("/fil/places/").
 */
export function Link({ href, onClick, locale, keepScroll, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; locale?: Locale; keepScroll?: boolean }) {
  const to = localize(href, locale);
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to, { keepScroll, locale });
  };
  return <a href={to} onClick={click} {...rest} />;
}
