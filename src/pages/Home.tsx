// "/" serves three states from the URL: the home page, a text search (?q=), and a report (?lat&lon).
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { geocode, parseCoords, type Place } from '../lib/geocode';
import { googleEnabled, resolve, suggest } from '../lib/google';
import { emptyReport, loadReport, type ReportParts } from '../lib/report';
import { Link, navigate } from '../lib/router';
import { reportUrl, searchUrl, placesUrl } from '../lib/urls';
import { regions, type DirEntry } from '../lib/directory';
import { parseZip, placesForZip, type ZipPlace } from '../lib/postal';
import { DEFAULT_DESCRIPTION, pageMeta, reportMeta, useMeta } from '../lib/seo';
import { t } from '../i18n';
import { tr } from '../i18n/rich';
import { Report } from '../components/Report';
import { SearchBox } from '../components/SearchBox';
import { ArrowLink, Loading, Note, PageHero, StatusChip, Wrap, type Status } from '../components/ui';

const ExploreMap = lazy(() => import('../components/ExploreMap'));

const EXAMPLES = ['Mactan Newtown, Lapu-Lapu City', 'Marikina Riverbanks, Marikina', 'Poblacion, Davao City', 'Session Road, Baguio'];

export function placeFromUrl(s: URLSearchParams): Place | null {
  const lat = Number(s.get('lat')), lon = Number(s.get('lon'));
  if (!s.has('lat') || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const q = s.get('q') ?? undefined;
  const pr = s.get('p');
  return { lat, lon, label: q ?? `${lat}, ${lon}`, kind: 'point', precision: pr === 'street' || pr === 'area' ? pr : 'exact' };
}

export function HomeRoute({ params }: { params: URLSearchParams }) {
  const place = placeFromUrl(params);
  if (place) return <ReportRoute key={`${place.lat},${place.lon}`} place={place} />;
  const q = params.get('q');
  if (q) return <SearchRoute key={q} q={q} />;
  return <Home />;
}

function ReportRoute({ place }: { place: Place }) {
  const [parts, setParts] = useState<ReportParts>(emptyReport);
  useMeta(reportMeta(place.label));
  useEffect(() => {
    let live = true;
    loadReport(place, (patch) => live && setParts((cur) => ({ ...cur, ...patch })));
    return () => { live = false; };
  }, [place]);
  return <Report place={place} parts={parts} />;
}

/**
 * Free-text search: Google's top match when configured, else Nominatim with a "which did you mean" list.
 * A four-digit ZIP code goes to its town's page instead (or a list, for the few shared ZIPs).
 */
function SearchRoute({ q }: { q: string }) {
  const [state, setState] = useState<{ error?: string; results?: Place[]; zips?: ZipPlace[] }>({});
  useMeta({ title: t('Search: {q}', { q }), description: t(DEFAULT_DESCRIPTION), noindex: true });
  useEffect(() => {
    let live = true;
    (async () => {
      const zip = parseZip(q);
      if (zip) {
        const towns = await placesForZip(zip);
        if (!live) return;
        if (towns.length === 1) return navigate(placesUrl(towns[0].region.psgc, towns[0].province.psgc, towns[0].psgc), { replace: true });
        if (towns.length) return setState({ zips: towns });
        return setState({ error: t('No place in our ZIP code list has {zip}. Try the town or barangay name instead.', { zip }) });
      }
      const coords = parseCoords(q);
      if (coords) return navigate(reportUrl({ ...coords, label: q, precision: 'exact' }), { replace: true });
      if (googleEnabled) {
        try {
          const [top] = await suggest(q);
          if (top) { const p = await resolve(top); if (live) navigate(reportUrl(p), { replace: true }); return; }
        } catch (e) {
          console.warn('Google search failed, falling back to Nominatim:', e);
        }
      }
      const hits = await geocode(q);
      if (!live) return;
      if (hits.length === 1) navigate(reportUrl(hits[0]), { replace: true });
      else if (!hits.length) setState({ error: t('No Philippine address matched. Try adding the barangay or city, or paste coordinates like 10.3157, 123.8854.') });
      else setState({ results: hits });
    })().catch((e: unknown) => live && setState({ error: t('Address search failed: {error}', { error: (e as Error).message }) }));
    return () => { live = false; };
  }, [q]);

  return (
    <>
      <PageHero title={t('Which place did you mean?')} lede={tr('Results for {q}.', { q: <strong className="font-semibold text-ed-ink">{q}</strong> })} />
      <Wrap className="py-8">
        {state.error && <Note tone="warn"><span role="alert">{state.error}</span></Note>}
        {!state.error && !state.results && !state.zips && <Loading>{t('Searching…')}</Loading>}
        {state.zips && (
          <ul className="m-0 max-w-3xl list-none border-t border-ed-line p-0">
            {state.zips.map((z) => (
              <li key={z.psgc} className="border-b border-ed-rule">
                <Link href={placesUrl(z.region.psgc, z.province.psgc, z.psgc)} className="block py-3 no-underline hover:bg-ed-navy-tint">
                  <span className="block text-[15px] text-ed-ink">{z.name}{z.area && `: ${z.area}`}</span>
                  <span className="font-mono-ed text-[10px] uppercase tracking-[0.14em] text-ed-ink-3">{t('ZIP {zip}', { zip: z.zip })} · {z.province.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {state.results && (
          <ul className="m-0 max-w-3xl list-none border-t border-ed-line p-0">
            {state.results.map((r) => (
              <li key={`${r.lat},${r.lon}`} className="border-b border-ed-rule">
                <Link href={reportUrl(r)} className="block py-3 no-underline hover:bg-ed-navy-tint">
                  <span className="block text-[15px] text-ed-ink">{r.label}</span>
                  <span className="font-mono-ed text-[10px] uppercase tracking-[0.14em] text-ed-ink-3">{r.kind}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Wrap>
    </>
  );
}

const COVERS: { topic: string; status: Status; what: string }[] = [
  { topic: 'Schools', status: 'live', what: 'Mapped schools, colleges and universities within 1 km.' },
  { topic: 'Transport', status: 'live', what: 'Rail stations, bus stops and ferry terminals within 1 km, from OpenStreetMap.' },
  { topic: 'Amenities', status: 'live', what: 'Health facilities, pharmacies, markets, supermarkets, banks, police and fire stations nearby.' },
  { topic: 'People', status: 'live', what: 'Barangay population, age structure and density from the 2020 census, compared with the city.' },
  { topic: 'Affluence', status: 'context', what: 'Poverty incidence for the city or municipality, 2018 to 2023, from PSA small area estimates.' },
  { topic: 'Housing', status: 'context', what: 'Median home prices and price change for the wider area, from the BSP property price index. No local rents yet.' },
  { topic: 'Environment', status: 'live', what: 'Flood (5, 25 and 100-year), landslide, debris flow and storm surge hazard at the exact point, from Project NOAH.' },
  { topic: 'Noise', status: 'estimate', what: 'A modelled guess from nearby major roads, rail, airports and nightlife. Not a measurement.' },
  { topic: 'Crime', status: 'context', what: 'Regional crime rates, clearance and perceived safety. The PNP publishes no open figures below the region.' },
];

/** The phone sheet's lede: one line, so the map stays in view behind it. */
const HOME_LEDE_SHORT = 'Schools, transport, flood risk and more for any address in the Philippines, with every source named.';
export const HOME_LEDE = 'Schools, transport, shops and health care nearby, plus population, flood and landslide risk and crime context, for any address in the Philippines. Every figure names its source, and where open data doesn’t exist yet, the report says so.';

const INTRO_KEY = 'placecheck:intro-seen';
const introSeen = () => { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch { return false; } };

function Home() {
  const [q, setQ] = useState('');
  const [regs, setRegs] = useState<DirEntry[] | null>(null);
  // The search opens over the map on a first visit; once closed it stays closed on later visits.
  const [intro, setIntro] = useState(() => !introSeen());
  useMeta(pageMeta('/'));
  useEffect(() => {
    regions().then(setRegs, () => setRegs([]));
  }, []);
  const closeIntro = () => {
    setIntro(false);
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode: ask again next time */ }
  };
  return (
    <>
      <h1 className="sr-only">{t('PlaceCheck: what’s it like to live here?')}</h1>
      <section aria-label={t('Map of the Philippines')} className="relative h-[min(820px,calc(100svh-220px))] min-h-[560px] border-b border-ed-line max-md:h-auto max-md:min-h-0">
        <Suspense fallback={<div className="h-full animate-pulse bg-ed-paper-2 max-md:h-[62svh]" />}>
          <ExploreMap actions={(
            <button type="button" onClick={() => setIntro(true)}
              className="inline-flex cursor-pointer items-center gap-2 border border-ed-navy-ink bg-ed-navy-2 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-ed-navy-ink">
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="7" cy="7" r="5" /><path d="m11 11 4 4" /></svg>
              {t('Check an address')}
            </button>
          )} />
        </Suspense>
      </section>

      <IntroDialog open={intro} onClose={closeIntro}>
        <h2 id="intro-h" className="m-0 pr-12 font-serif-ed text-[clamp(30px,4.5vw,52px)] font-bold leading-none tracking-[-0.02em] text-white max-md:pr-11 max-md:text-[24px] max-md:leading-tight">{t('What’s it like to live here?')}</h2>
        <p className="m-0 mt-4 max-w-measure text-lg leading-relaxed text-white/85 max-md:hidden">{t(HOME_LEDE)}</p>
        <p className="m-0 mt-2 text-[15px] leading-snug text-white/85 md:hidden">{t(HOME_LEDE_SHORT)}</p>
        <div className="mt-7 max-md:mt-4">
          <SearchBox big tone="navy" value={q} busy={false} onChange={setQ} onSubmit={(t) => t.trim() && navigate(searchUrl(t))} onPick={(p) => navigate(reportUrl(p))} />
        </div>
        {/* On a phone the examples are one row that scrolls sideways, bleeding to the sheet's edges. */}
        <div className="mt-5 flex flex-wrap items-center gap-2 max-md:-mx-[18px] max-md:mt-3.5 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-[18px] max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
          <span className="shrink-0 font-mono-ed text-[11px] uppercase tracking-[0.14em] text-white/70">{t('Try')}</span>
          {EXAMPLES.map((x) => (
            <Link key={x} href={searchUrl(x)} className="shrink-0 whitespace-nowrap border border-white/50 px-3 py-1 text-[14px] text-white no-underline hover:border-white hover:bg-white/10 max-md:text-[13px]">{x}</Link>
          ))}
        </div>
        <div className="mt-7 border-t border-white/25 pt-5 max-md:mt-4 max-md:pt-3.5">
          <button type="button" onClick={closeIntro} className="cursor-pointer border-0 bg-transparent p-0 text-left text-[15px] font-semibold text-white underline underline-offset-4 hover:no-underline max-md:text-[14px]">
            <span className="max-md:hidden">{t('Or explore the map of schools, amenities and crime →')}</span>
            <span className="md:hidden">{t('Or explore the map →')}</span>
          </button>
        </div>
      </IntroDialog>

      <Wrap className="flex flex-col gap-16 py-12 max-md:gap-10 max-md:py-8">
        <section aria-labelledby="covers-h">
          <h2 id="covers-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{t('What a report covers')}</h2>
          <p className="mt-3 max-w-measure text-[17px] leading-relaxed text-ed-ink-2">{t('Each section carries a tag saying how close the figure gets to your address.')}</p>
          <div className="mt-6 grid grid-cols-3 gap-x-8 gap-y-8 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {COVERS.map((c) => (
              <div key={c.topic} className="border-t-2 border-ed-line pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="m-0 font-serif-ed text-[18px] font-semibold text-ed-ink">{t(c.topic)}</h3>
                  <StatusChip status={c.status} />
                </div>
                <p className="m-0 mt-2 text-[15px] leading-relaxed text-ed-ink-2">{t(c.what)}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="browse-h" className="border-t border-ed-rule pt-8">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <h2 id="browse-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{t('Browse by region')}</h2>
            <ArrowLink href="/places/" className="text-[15px] md:ml-auto">{t('All places')}</ArrowLink>
          </div>
          {regs === null ? <div className="mt-4"><Loading>{t('Loading regions…')}</Loading></div> : (
            <ul className="m-0 mt-6 grid list-none grid-cols-3 gap-x-8 p-0 max-lg:grid-cols-2 max-sm:grid-cols-1">
              {regs.map((r) => (
                <li key={r.psgc} className="border-b border-ed-rule">
                  <Link href={placesUrl(r.psgc)} className="block py-2.5 text-[15px] text-ed-ink no-underline hover:text-ed-navy">{r.name}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="reach-h" className="border-t border-ed-rule pt-8">
          <h2 id="reach-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{t('Where the data reaches')}</h2>
          <ul className="m-0 mt-4 flex max-w-measure list-disc flex-col gap-2 pl-5 text-[17px] leading-relaxed text-ed-ink-2">
            <li>{t('Hazards and nearby places are read for the exact point, nationwide.')}</li>
            <li>{t('Population is published per barangay (2020 census) for 42,041 barangays.')}</li>
            <li>{tr('Crime stops at the region; we say so on every report rather than guess lower. Each region’s full crime series is on {cw}.', { cw: <a href="https://crimewatch.bettergov.ph/regions/" className="text-ed-navy underline underline-offset-2">CrimeWatch</a> })}</li>
            <li>{t('OpenStreetMap is thorough in big cities and patchy in rural barangays, so a short list can mean unmapped, not absent.')}</li>
          </ul>
          <p className="mt-5 text-[15px]"><ArrowLink href="/methodology/">{t('How each figure is made')}</ArrowLink></p>
        </section>
      </Wrap>
    </>
  );
}

/**
 * The search, over the map. A native modal <dialog>: it traps focus, closes on Esc, and puts focus
 * back where it was. On phones it sits at the bottom of the screen as a sheet. The prerendered HTML
 * has it open, so crawlers and no-JS readers get the headline and the examples.
 */
function IntroDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.querySelector<HTMLInputElement>('input')?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby="intro-h" open={typeof document === 'undefined' ? open : undefined}
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto w-[min(920px,calc(100%-32px))] max-w-none border-0 bg-ed-navy-2 p-0 text-white backdrop:bg-ed-ink/55 dark:backdrop:bg-black/70 max-md:mb-0 max-md:max-h-[80svh] max-md:w-full max-md:overflow-y-auto">
      <div className="relative px-12 py-12 max-md:px-[18px] max-md:pb-[max(20px,env(safe-area-inset-bottom))] max-md:pt-5">
        <button type="button" onClick={onClose} aria-label={t('Close and explore the map')}
          className="absolute right-4 top-4 grid size-10 cursor-pointer place-items-center border border-white/40 bg-transparent text-white hover:bg-white/10 max-md:right-2.5 max-md:top-2.5 max-md:size-9">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 3 10 10M13 3 3 13" /></svg>
        </button>
        {children}
      </div>
    </dialog>
  );
}
