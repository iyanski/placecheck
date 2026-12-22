import { useEffect, useRef } from 'react';
import { useLocation } from './lib/router';
import { HeaderSearch, Shell } from './components/Shell';
import { HomeRoute } from './pages/Home';
import { PlacesRoute } from './pages/Places';
import { ZonalRoute } from './pages/Zonal';
import { YakapGuide } from './pages/Yakap';
import { TEXT_PAGES, NotFound } from './pages/TextPages';
import { localeOf, stripLocale } from './i18n';

export default function App() {
  const url = useLocation();
  const full = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  // Routes are matched without the language prefix: /fil/places/ is the Places route in Filipino.
  const locale = localeOf(full);
  const path = stripLocale(full);
  const isHome = path === '/' && !url.searchParams.has('q') && !url.searchParams.has('lat');

  // Old links used relative ./?q=… from any path; normalise trailing slashes for the router.
  useEffect(() => {
    if (url.pathname !== full) history.replaceState(null, '', full + url.search + location.hash);
  }, [url.pathname, full, url.search]);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  // After in-app navigation, jump to an anchor (e.g. /about/#corrections) or move focus to the
  // main landmark so screen readers announce the new page instead of staying on the old link.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    else document.getElementById('main')?.focus({ preventScroll: true });
  }, [path]);

  let page;
  if (path === '/') page = <HomeRoute params={url.searchParams} />;
  else if (path.startsWith('/places/')) page = <PlacesRoute path={path} />;
  else if (path === '/zonal/') page = <ZonalRoute />;
  else if (path === '/yakap/') page = <YakapGuide />;
  else {
    const Text = TEXT_PAGES[path];
    page = Text ? <Text /> : <NotFound />;
  }

  return (
    <Shell key={locale} path={isHome || path !== '/' ? path : '/report/'} search={<HeaderSearch key={path} />}>
      {page}
    </Shell>
  );
}
