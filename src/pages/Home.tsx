// "/" serves three states from the URL: the home page, a text search (?q=), and a report (?lat&lon).
import { useEffect, useState } from 'react';
import { geocode, parseCoords, type Place } from '../lib/geocode';
import { googleEnabled, resolve, suggest } from '../lib/google';
import { emptyReport, loadReport, type ReportParts } from '../lib/report';
import { Link, navigate } from '../lib/router';
import { reportUrl, searchUrl, placesUrl } from '../lib/urls';
import { regions, type DirEntry } from '../lib/directory';
import { DEFAULT_DESCRIPTION, PAGE_META, reportMeta, useMeta } from '../lib/seo';
import { Report } from '../components/Report';
import { SearchBox } from '../components/SearchBox';
import { ArrowLink, Loading, Note, PageHero, StatusChip, Wrap, type Status } from '../components/ui';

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

/** Free-text search: Google's top match when configured, else Nominatim with a "which did you mean" list. */
function SearchRoute({ q }: { q: string }) {
  const [state, setState] = useState<{ error?: string; results?: Place[] }>({});
  useMeta({ title: `Search: ${q}`, description: DEFAULT_DESCRIPTION, noindex: true });
  useEffect(() => {
    let live = true;
    (async () => {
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
      else if (!hits.length) setState({ error: 'No Philippine address matched. Try adding the barangay or city, or paste coordinates like 10.3157, 123.8854.' });
      else setState({ results: hits });
    })().catch((e: unknown) => live && setState({ error: `Address search failed: ${(e as Error).message}` }));
    return () => { live = false; };
  }, [q]);

  return (
    <>
      <PageHero title="Which place did you mean?" lede={<>Results for <strong className="font-semibold text-ed-ink">{q}</strong>.</>} />
      <Wrap className="py-8">
        {state.error && <Note tone="warn"><span role="alert">{state.error}</span></Note>}
        {!state.error && !state.results && <Loading>Searching…</Loading>}
        {state.results && (
          <ul className="m-0 max-w-3xl list-none border-t border-ed-ink p-0">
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
  { topic: 'Environment', status: 'live', what: 'Flood (5, 25 and 100-year), landslide, debris flow and storm surge hazard at the exact point, from Project NOAH.' },
  { topic: 'People', status: 'live', what: 'Barangay population, age structure and density from the 2020 census, compared with the city.' },
  { topic: 'Transport', status: 'live', what: 'Rail stations, bus stops and ferry terminals within 1 km, from OpenStreetMap.' },
  { topic: 'Amenities', status: 'live', what: 'Health facilities, pharmacies, markets, supermarkets, banks, police and fire stations nearby.' },
  { topic: 'Schools', status: 'live', what: 'Mapped schools, colleges and universities within 1 km.' },
  { topic: 'Crime', status: 'context', what: 'Regional crime rates, clearance and perceived safety. The PNP publishes no open figures below the region.' },
  { topic: 'Noise', status: 'estimate', what: 'A modelled guess from nearby major roads, rail, airports and nightlife. Not a measurement.' },
  { topic: 'Affluence', status: 'context', what: 'Poverty incidence for the city or municipality, 2018 to 2023, from PSA small area estimates.' },
  { topic: 'Housing', status: 'context', what: 'Median home prices and price change for the wider area, from the BSP property price index. No local rents yet.' },
];

function Home() {
  const [q, setQ] = useState('');
  const [regs, setRegs] = useState<DirEntry[] | null>(null);
  useMeta(PAGE_META['/']);
  useEffect(() => {
    regions().then(setRegs, () => setRegs([]));
  }, []);
  return (
    <>
      <PageHero tone="navy" title="What’s it like to live here?"
        lede="Flood and landslide risk, crime context, transport, schools, amenities and more for any address in the Philippines. Every figure names its source, and where open data doesn’t exist yet, the report says so.">
        <div className="mt-8 max-md:mt-5">
          <SearchBox big tone="navy" value={q} busy={false} onChange={setQ} onSubmit={(t) => t.trim() && navigate(searchUrl(t))} onPick={(p) => navigate(reportUrl(p))} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="font-mono-ed text-[11px] uppercase tracking-[0.14em] text-white/70">Try</span>
          {EXAMPLES.map((x) => (
            <Link key={x} href={searchUrl(x)} className="border border-white/50 px-3 py-1 text-[14px] text-white no-underline hover:border-white hover:bg-white/10">{x}</Link>
          ))}
        </div>
      </PageHero>

      <Wrap className="flex flex-col gap-16 py-12 max-md:gap-10 max-md:py-8">
        <section aria-labelledby="covers-h">
          <h2 id="covers-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">What a report covers</h2>
          <p className="mt-3 max-w-measure text-[17px] leading-relaxed text-ed-ink-2">Each section carries a tag saying how close the figure gets to your address.</p>
          <div className="mt-6 grid grid-cols-3 gap-x-8 gap-y-8 max-lg:grid-cols-2 max-[620px]:grid-cols-1">
            {COVERS.map((c) => (
              <div key={c.topic} className="border-t-2 border-ed-ink pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="m-0 font-serif-ed text-[18px] font-semibold text-ed-ink">{c.topic}</h3>
                  <StatusChip status={c.status} />
                </div>
                <p className="m-0 mt-2 text-[15px] leading-relaxed text-ed-ink-2">{c.what}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="browse-h" className="border-t border-ed-rule pt-8">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <h2 id="browse-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">Browse by region</h2>
            <ArrowLink href="/places/" className="text-[15px] md:ml-auto">All places</ArrowLink>
          </div>
          {regs === null ? <div className="mt-4"><Loading>Loading regions…</Loading></div> : (
            <ul className="m-0 mt-6 grid list-none grid-cols-3 gap-x-8 p-0 max-lg:grid-cols-2 max-[620px]:grid-cols-1">
              {regs.map((r) => (
                <li key={r.psgc} className="border-b border-ed-rule">
                  <Link href={placesUrl(r.psgc)} className="block py-2.5 text-[15px] text-ed-ink no-underline hover:text-ed-navy">{r.name}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="reach-h" className="border-t border-ed-rule pt-8">
          <h2 id="reach-h" className="font-serif-ed text-[24px] font-semibold tracking-[-0.01em] text-ed-ink max-md:text-[20px]">Where the data reaches</h2>
          <ul className="m-0 mt-4 flex max-w-measure list-disc flex-col gap-2 pl-5 text-[17px] leading-relaxed text-ed-ink-2">
            <li>Hazards and nearby places are read for the exact point, nationwide.</li>
            <li>Population is published per barangay (2020 census) for 42,041 barangays.</li>
            <li>Crime stops at the region; we say so on every report rather than guess lower.</li>
            <li>OpenStreetMap is thorough in big cities and patchy in rural barangays, so a short list can mean unmapped, not absent.</li>
          </ul>
          <p className="mt-5 text-[15px]"><ArrowLink href="/methodology/">How each figure is made</ArrowLink></p>
        </section>
      </Wrap>
    </>
  );
}
