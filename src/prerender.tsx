// Build-time rendering for scripts/build-seo.mjs (loaded through Vite's SSR loader, never bundled
// for the browser). Text pages render as they do in the app. Directory pages load their data in
// effects, so here they get a static version of the same layout with the facts filled in.
// The browser app replaces all of this when it mounts (createRoot, not hydrate).
import { renderToString } from 'react-dom/server';
import { DirectoryHero, GroupNav, PlaceFinder, RegionGroups } from './components/RegionDirectory';
import { summarize, type HierRegion, type TownPop } from './lib/regions';
import App from './App';
import { HeaderSearch, Shell } from './components/Shell';
import { MonoTh, PageHero, Section, TableWrap, Wrap } from './components/ui';
import { FACILITY_LEDE, FacilityStats } from './components/FacilityStats';
import type { FacilityView } from './lib/facilities';
import { CENSUS_SRC, HEALTH_SRC, OSM_SRC } from './lib/sources';
import { ZipSection } from './components/ZipTable';
import { Link } from './lib/router';
import { t } from './i18n';

export { facilityView } from './lib/facilities';
export { DEFAULT_DESCRIPTION, PAGE_META, SITE_NAME, SITE_TAGLINE, fullTitle, pageMeta, placeMeta } from './lib/seo';
export { LOCALES, LOCALE_INFO, stripLocale, t, withLocale } from './i18n';

/** Renders the whole app for the URL the caller has put in globalThis.location. */
export const renderApp = () => renderToString(<App />);

/** /places/: the region cards, from the same hierarchy and census index the app loads. */
export function renderDirectory(tree: HierRegion[], pop?: TownPop) {
  const summary = summarize(tree, pop);
  return renderToString(
    <Shell path="/places/" search={<HeaderSearch />}>
      <DirectoryHero totals={summary.totals}><PlaceFinder index={null} /><GroupNav /></DirectoryHero>
      <Wrap className="py-12 max-md:py-8"><RegionGroups summary={summary} /></Wrap>
    </Shell>,
  );
}

export type Row = { name: string; href?: string; kind?: string; zip?: string; population?: number; barangays?: number };
export type PlaceView = {
  path: string;
  title: string;
  lede: string;
  crumbs: { name: string; href: string }[];
  listTitle: string;
  rows: Row[];
  facilities?: FacilityView;
  /** A city's ZIP codes when it has several (one per post office area). */
  zips?: { zip: string; area: string }[];
};

const num = (n?: number) => (n == null ? '' : n.toLocaleString('en'));

export function renderPlace(v: PlaceView) {
  const pop = v.rows.some((r) => r.population != null);
  const bgys = v.rows.some((r) => r.barangays != null);
  const zip = v.rows.some((r) => r.zip);
  return renderToString(
    <Shell path={v.path} search={<HeaderSearch />}>
      <PageHero title={v.title} lede={v.lede} crumbs={v.crumbs.length > 0 && (
        <nav aria-label={t('Breadcrumb')} className="mb-4 font-sans-ed text-[13px] text-ed-ink-3">
          <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
            {v.crumbs.map((c, i) => (
              <li key={c.href} className="inline-flex items-center gap-2">
                {i > 0 && <span aria-hidden="true" className="text-ed-rule-strong">/</span>}
                <Link href={c.href} className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">{c.name}</Link>
              </li>
            ))}
          </ol>
        </nav>
      )} />
      <Wrap className="flex flex-col gap-14 py-12 max-md:gap-10 max-md:py-8">
        {v.facilities && (
          <Section id="amenities" title={t('Schools, health and amenities')} status="live" meta={t('OpenStreetMap and UP WebGIS, 2026')} sources={[OSM_SRC, HEALTH_SRC, CENSUS_SRC]} lede={t(FACILITY_LEDE)}>
            <FacilityStats v={v.facilities} />
          </Section>
        )}
        {v.zips && <ZipSection place={v.title} zips={v.zips} />}
        <section aria-labelledby="list-h" className={v.facilities || v.zips ? 'border-t border-ed-rule pt-8' : undefined}>
          <h2 id="list-h" className="mb-6 font-serif-ed text-[24px] font-semibold leading-tight tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{v.listTitle}</h2>
          <TableWrap>
            <table className="w-full border-collapse text-[15px]">
              <thead className="border-b border-ed-line">
                <tr><MonoTh>{t('Name')}</MonoTh>{zip && <MonoTh>{t('ZIP')}</MonoTh>}{pop && <MonoTh right>{t('Population (2020)')}</MonoTh>}{bgys && <MonoTh right>{t('Barangays')}</MonoTh>}</tr>
              </thead>
              <tbody>
                {v.rows.map((r) => (
                  <tr key={r.href ?? r.name} className="border-b border-ed-rule">
                    <td className="py-2.5 pr-4">
                      {r.href ? <Link href={r.href} className="text-ed-navy underline underline-offset-2">{r.name}</Link> : r.name}
                      {r.kind && <span className="ml-2 font-mono-ed text-[11px] uppercase tracking-[0.1em] text-ed-ink-3">{t(r.kind)}</span>}
                    </td>
                    {zip && <td className="py-2.5 pr-4 font-mono-ed tabular-nums">{r.zip ?? ''}</td>}
                    {pop && <td className="py-2.5 text-right tabular-nums">{num(r.population)}</td>}
                    {bgys && <td className="py-2.5 text-right tabular-nums">{num(r.barangays)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </section>
      </Wrap>
    </Shell>,
  );
}
