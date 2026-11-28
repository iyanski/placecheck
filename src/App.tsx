import { useEffect, useRef } from 'react';
import { useLocation } from './lib/router';
import { HeaderSearch, Shell } from './components/Shell';
import { HomeRoute } from './pages/Home';
import { PlacesRoute } from './pages/Places';
import { TEXT_PAGES, NotFound } from './pages/TextPages';

export default function App() {
  const url = useLocation();
  const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  const isHome = path === '/' && !url.searchParams.has('q') && !url.searchParams.has('lat');

  // Old links used relative ./?q=… from any path; normalise trailing slashes for the router.
  useEffect(() => {
    if (url.pathname !== path) history.replaceState(null, '', path + url.search + location.hash);
  }, [url.pathname, path, url.search]);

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
  else {
    const Text = TEXT_PAGES[path];
    page = Text ? <Text /> : <NotFound />;
  }

  return (
    <Shell path={isHome || path !== '/' ? path : '/report/'} search={isHome ? null : <HeaderSearch key={path} />}>
      {page}
    </Shell>
  );
}
