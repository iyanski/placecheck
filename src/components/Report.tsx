import { lazy, Suspense, useState } from 'react';
import { googleEnabled } from '../lib/google';
import type { LngLat } from '../lib/geo';
import type { ReportParts } from '../lib/report';
import type { Place } from '../lib/geocode';
import { HAZARD_LAYERS, type HazardLevel, type HazardResult } from '../lib/hazards';
import { by, nearest, noiseEstimate, RADIUS_M, type Poi, type PoiGroup } from '../lib/osm';
import { placeUrl, regionUrl, type Metric } from '../lib/crimewatch';
import { BOUNDARY_SRC, CW_SRC, NOAH_SRC, OSM_SRC, RPPI_SRC, SAE_SRC } from '../lib/sources';
import { HOUSING_LEDE, HousingStats } from './HousingStats';
import { POVERTY_LEDE, PovertyStats } from './PovertyStats';
import { Link } from '../lib/router';
import { placesUrl } from '../lib/urls';
import type { AreaChain } from '../lib/boundaries';
import { fmt, metres } from '../lib/format';
import { Async, Chip, MonoTh, Note, Section, Stat, StatGrid, WarnFlag, Wrap } from './ui';

const MapView = lazy(() => import('./MapView'));
const GoogleMapView = lazy(() => import('./GoogleMapView'));

const NAV = [
  ['environment', 'Environment'], ['crime', 'Crime'], ['people', 'People'], ['transport', 'Transport'],
  ['amenities', 'Amenities'], ['schools', 'Schools'], ['noise', 'Noise'], ['affluence', 'Affluence'], ['housing', 'Housing'],
] as const;

/** Google map when Google supplies the search (its terms require it), MapLibre + OSM otherwise or if Google fails. */
function ReportMap(props: { center: LngLat; boundary?: GeoJSON.Geometry; pois: Poi[] }) {
  const [google, setGoogle] = useState(googleEnabled);
  return (
    <Suspense fallback={<div className="h-full animate-pulse bg-ed-paper-2" />}>
      {google
        ? <GoogleMapView {...props} onFail={(e) => { console.warn('Google map unavailable, using OpenStreetMap:', e); setGoogle(false); }} />
        : <MapView {...props} />}
    </Suspense>
  );
}

export function Report({ place, parts }: { place: Place; parts: ReportParts }) {
  const pois = parts.pois.state === 'ok' ? parts.pois.value : [];
  const chain = parts.areas.state === 'ok' ? parts.areas.value : null;
  return (
    <>
      <Hero place={place} areas={parts.areas} />
      <Wrap className="py-12 max-md:py-8">
        <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
          <aside className="max-lg:hidden">
            <nav aria-label="On this page" className="sticky top-6">
              <p className="m-0 mb-3 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">On this page</p>
              <ul className="m-0 list-none border-l border-ed-rule p-0">
                {NAV.map(([id, label]) => (
                  <li key={id}><a href={`#${id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 font-sans-ed text-[15px] font-semibold text-ed-ink-2 no-underline hover:border-ed-navy hover:text-ed-navy">{label}</a></li>
                ))}
              </ul>
            </nav>
          </aside>
          <div className="flex min-w-0 flex-col gap-12">
            <div className="grid gap-8 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
              <div className="h-72 border border-ed-ink sm:h-[26rem]">
                <ReportMap center={place} boundary={chain?.barangay?.geometry ?? chain?.municity?.geometry} pois={pois} />
              </div>
              <Glance parts={parts} />
            </div>
            {/* What people look for first (schools, shops, transport), then the area, then risks. */}
            <Schools parts={parts} />
            <Amenities parts={parts} />
            <Transport parts={parts} />
            <People parts={parts} chain={chain} />
            <Affluence parts={parts} chain={chain} />
            <Housing parts={parts} chain={chain} />
            <Noise parts={parts} />
            <Environment parts={parts} />
            <Crime parts={parts} chain={chain} />
          </div>
        </div>
      </Wrap>
    </>
  );
}

/** "Barangay 38-D" and "Bgy. Poblacion" already carry the word; don't double it. */
const barangayTitle = (name: string) => (/^(barangay|brgy\.?|bgy\.?)\s/i.test(name) ? name : `Barangay ${name}`);

// ---- Hero -------------------------------------------------------------------------

function Hero({ place, areas }: { place: Place; areas: ReportParts['areas'] }) {
  const c = areas.state === 'ok' ? areas.value : null;
  const crumbs = c
    ? [
        { name: c.region.name, href: placesUrl(c.region.psgc) },
        c.province && { name: c.province.name, href: placesUrl(c.region.psgc, c.province.psgc) },
        c.province && c.municity && { name: c.municity.name, href: placesUrl(c.region.psgc, c.province.psgc, c.municity.psgc) },
      ].filter((x): x is { name: string; href: string } => Boolean(x))
    : [];
  const title = c ? (c.barangay ? barangayTitle(c.barangay.name) : c.municity?.name ?? c.region.name) : areas.state === 'loading' ? 'Finding the barangay…' : 'Outside Philippine boundaries';
  const code = c && (c.barangay ?? c.municity ?? c.region);
  return (
    <section className="border-b border-ed-ink bg-ed-paper-2 py-16 max-md:py-7">
      <Wrap>
        <nav aria-label="Breadcrumb" className="mb-4 font-sans-ed text-[13px] text-ed-ink-3">
          <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
            <li><Link href="/places/" className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">Places</Link></li>
            {crumbs.map((x) => (
              <li key={x.href} className="inline-flex items-center gap-2"><span aria-hidden="true" className="text-ed-rule-strong">/</span>
                <Link href={x.href} className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">{x.name}</Link></li>
            ))}
          </ol>
        </nav>
        <h1 className={`font-serif-ed text-[clamp(32px,5vw,56px)] font-bold leading-none tracking-[-0.02em] text-ed-ink max-md:text-[28px] ${areas.state === 'loading' ? 'animate-pulse text-ed-ink-3' : ''}`}>{title}</h1>
        <p className="mt-4 max-w-measure text-lg leading-relaxed text-ed-ink-2 max-md:mt-2.5 max-md:text-[15px]">
          Area report for <strong className="font-semibold text-ed-ink">{place.label}</strong>.
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {code && <Chip className="border-ed-rule-strong text-ed-ink-2">PSGC {code.psgc}</Chip>}
          {code?.approximate && <WarnFlag title="The point fell just outside every simplified boundary; the nearest one was used">Boundary match approximate</WarnFlag>}
          {place.precision !== 'exact' && <WarnFlag title="The geocoder could only place this address at street or area level">Located to {place.precision} level</WarnFlag>}
          <Chip className="border-ed-rule-strong text-ed-ink-3">{place.lat.toFixed(5)}, {place.lon.toFixed(5)}</Chip>
        </div>
      </Wrap>
    </section>
  );
}

// ---- At a glance ------------------------------------------------------------------

const HZ_SWATCH = ['bg-hz-0', 'bg-hz-1', 'bg-hz-2', 'bg-hz-3'];
const HZ_WORD = ['None mapped', 'Low', 'Medium', 'High'];

function Glance({ parts }: { parts: ReportParts }) {
  const hz = parts.hazards.state === 'ok' ? parts.hazards.value : null;
  const pois = parts.pois.state === 'ok' ? parts.pois.value : null;
  const flood = hz?.find((h) => h.key === 'flood_100yr');
  const worstOther = hz?.filter((h) => !h.key.startsWith('flood')).reduce<HazardResult | null>((a, h) => (!a || h.level > a.level ? h : a), null);
  const noise = pois ? noiseEstimate(pois) : null;
  const transit = pois ? nearest(pois, 'rail', 'bus', 'ferry') : undefined;
  const pend = (x: string | number | null | undefined) => (x == null ? '…' : x);
  return (
    <div>
      <p className="m-0 mb-4 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">At a glance</p>
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">
        <Stat label="Schools nearby" value={pend(pois ? by(pois, 'school', 'college').length : null)} hint={`within ${metres(RADIUS_M)}`} />
        <Stat label="Nearest transit" value={pend(pois ? (transit ? metres(transit.distance) : 'None mapped') : null)} hint={transit ? groupLabel(transit.group) : `within ${metres(RADIUS_M)}`} />
        <Stat label="Flood, 100-yr rain" value={pend(flood && HZ_WORD[flood.level])} hint="Project NOAH, this point" />
        <Stat label="Other hazards" value={pend(worstOther && HZ_WORD[worstOther.level])} hint={worstOther?.level ? HAZARD_LAYERS.find((l) => l.key === worstOther.key)?.label : 'landslide, debris flow, surge'} />
        <Stat label="Noise" value={pend(noise?.band)} hint="estimate" />
        <Stat label="Crime data" value="Region" hint="finest level published" />
      </div>
    </div>
  );
}

const groupLabel = (g: PoiGroup) => ({ rail: 'rail station', bus: 'bus stop', ferry: 'ferry terminal' } as Record<string, string>)[g] ?? g;

// ---- Environment ------------------------------------------------------------------

function Environment({ parts }: { parts: ReportParts }) {
  return (
    <Section id="environment" title="Environment and hazards" status="live" meta="This exact point" sources={[NOAH_SRC]}>
      <Async value={parts.hazards} loading="Reading hazard maps">
        {(hz) => <HazardTable hz={hz} />}
      </Async>
      <Note>
        “None mapped” means no NOAH hazard area covers this point. NOAH maps are province-level studies, so it is not a guarantee of safety.
        Earthquake, liquefaction and volcanic hazards are on <a className="underline hover:text-ed-navy" href="https://hazardhunter.georisk.gov.ph/" target="_blank" rel="noreferrer">PHIVOLCS HazardHunterPH</a>, which has no open API yet. Air quality is not included yet.
      </Note>
    </Section>
  );
}

function HazardTable({ hz }: { hz: HazardResult[] }) {
  return (
    <table className="w-full border-collapse font-sans-ed text-[15px]">
      <caption className="visually-hidden">Project NOAH hazard class at this point</caption>
      <thead><tr className="border-b border-ed-ink"><MonoTh>Hazard</MonoTh><MonoTh right>Class at this point</MonoTh></tr></thead>
      <tbody>
        {HAZARD_LAYERS.map((L) => {
          const r = hz.find((h) => h.key === L.key)!;
          return (
            <tr key={L.key} className="border-b border-ed-rule">
              <th scope="row" className="py-2.5 text-left font-normal text-ed-ink-2">{L.label}</th>
              <td className="py-2.5 text-right">
                {r.error ? <span className="text-ed-red" title={r.error}>Couldn’t read layer</span> : (
                  <>
                    <span className="inline-flex items-center gap-2 text-ed-ink">
                      <HazardBar level={r.level} />
                      {r.level ? L.levels[r.level] : 'None mapped'}
                    </span>
                    {r.detail && <span className="block text-[12px] text-ed-ink-3">{r.detail}</span>}
                  </>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Three-step bar so the class reads without colour alone. */
function HazardBar({ level }: { level: HazardLevel }) {
  return (
    <span aria-hidden="true" className="inline-flex gap-[2px]">
      {[1, 2, 3].map((i) => <span key={i} className={`h-3 w-2.5 ${i <= level ? HZ_SWATCH[level] : 'bg-hz-0'}`} />)}
    </span>
  );
}

// ---- Crime ------------------------------------------------------------------------

const unitFmt = (v: number, unit: string) =>
  unit === 'percent' ? `${v.toFixed(1)}%` : unit.startsWith('per100k') ? v.toFixed(1) : fmt.format(v);
const unitHint = (unit: string) => (unit === 'per100k' ? 'per 100,000 people a year' : unit === 'per100k-month' ? 'per 100,000 people a month' : '');

/**
 * Hand-off to CrimeWatch, which has the full series, breakdowns and methodology. PlaceCheck shows the
 * latest regional figures only.
 */
export function CrimeWatchLink({ regionPsgc, regionName, place }: { regionPsgc: string; regionName: string; place?: { name: string; slug: string } }) {
  const cls = 'group inline-flex items-center gap-1.5 font-semibold text-ed-navy no-underline hover:text-ed-red';
  return (
    <div className="flex max-w-measure flex-col gap-2 border-l-[3px] border-ed-navy bg-ed-navy-tint px-4 py-3 text-[15px] text-ed-ink-2">
      <p className="m-0">Trends since 2016, crime types, clearance and how the figures are made are on <strong className="font-semibold text-ed-ink">CrimeWatch</strong>, BetterGov’s crime data site.</p>
      <p className="m-0 flex flex-wrap gap-x-5 gap-y-1">
        <a href={regionUrl(regionPsgc)} className={cls}>{regionName} on CrimeWatch<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">↗</span></a>
        {place && <a href={placeUrl(place.slug)} className={cls}>{place.name} on CrimeWatch<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">↗</span></a>}
      </p>
    </div>
  );
}

/** Regional CrimeWatch indicators with the national comparator. */
export function CrimeStats({ metrics }: { metrics: Metric[] }) {
  if (!metrics.length) return <Note>No regional figures found for this region.</Note>;
  return (
    <StatGrid>
      {metrics.map((m) => (
        <Stat key={m.id} label={m.label} value={unitFmt(m.value, m.unit)}
          hint={<>{unitHint(m.unit) && <>{unitHint(m.unit)} · </>}{m.year}</>}
          extra={m.national != null && <p className="m-0 mt-1.5 font-sans-ed text-[13px] text-ed-ink-2">Philippines: {unitFmt(m.national, m.unit)}</p>} />
      ))}
    </StatGrid>
  );
}

function Crime({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const pop = parts.population.state === 'ok' ? parts.population.value : undefined;
  const where = chain?.barangay ? barangayTitle(chain.barangay.name) : chain?.municity?.name ?? 'this area';
  return (
    <Section id="crime" title={`Regional context: ${chain?.region.name ?? 'region'}`} status="context" meta={`Whole region, not ${where}`}
      sources={[CW_SRC, ...(chain ? [{ label: `CrimeWatch: ${chain.region.name}`, href: regionUrl(chain.region.psgc) }] : [])]}>
      <Async value={parts.crime} loading="Loading regional crime figures">
        {(ms) => <CrimeStats metrics={ms} />}
      </Async>
      {chain && <CrimeWatchLink regionPsgc={chain.region.psgc} regionName={chain.region.name} place={pop && !pop.suspect ? { name: pop.name, slug: pop.slug } : undefined} />}
      <Note>
        <strong className="font-semibold text-ed-ink">No local crime figures are published.</strong> The PNP releases open crime data only down to the region. City and police-station figures could come from eFOI requests or LGU peace-and-order plans.
      </Note>
    </Section>
  );
}

// ---- People -----------------------------------------------------------------------

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '–');

function People({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const m = chain?.municity;
  const census = parts.census.state === 'ok' ? parts.census.value : undefined;
  const bName = chain?.barangay ? barangayTitle(chain.barangay.name) : 'this barangay';
  return (
    <Section id="people" title="People" status="live" meta="PSA census"
      sources={[...(census ? [{ label: `${census.source}`, href: census.sourceUrl }] : []), CW_SRC, BOUNDARY_SRC]}>
      <div>
        <h3 className="mb-4 font-serif-ed text-[18px] font-semibold text-ed-ink">{bName}, {census?.year ?? 2020} census</h3>
        <Async value={parts.census} loading="Loading barangay census">
          {(c) => {
            const b = c?.barangay;
            if (!c || !b || !chain?.barangay) return <Note>No 2020 census figure for this barangay. It may have been created or recoded since 2020.</Note>;
            const area = chain.barangay.areaKm2;
            return (
              <>
                {c.matchedBy === 'name' && <Note tone="warn">Matched to the 2020 census by name, because the barangay’s code has changed since.</Note>}
                <StatGrid>
                  <Stat label="Population" value={fmt.format(b.total)} hint={c.rank ? `${ordinal(c.rank)} largest of ${c.count} in ${m?.name ?? 'the city'}` : undefined} />
                  <Stat label="Density" value={area > 0.01 ? fmt.format(Math.round(b.total / area)) : '–'} hint={`people per km² over ${area.toFixed(2)} km²`} />
                  <Stat label="Median age" value={b.medianAge ?? '–'} hint={<>City: {c.city.medianAge ?? '–'}</>} />
                  <Stat label="Children under 15" value={pct(b.age0to14, b.total)} hint={<>City: {pct(c.city.age0to14, c.city.total)}</>} />
                  <Stat label="Aged 65 and over" value={pct(b.age65plus, b.total)} hint={<>City: {pct(c.city.age65plus, c.city.total)}</>} />
                  <Stat label="Working age, 15 to 64" value={pct(b.age15to64, b.total)} hint={<>City: {pct(c.city.age15to64, c.city.total)}</>} />
                  <Stat label="Men per 100 women" value={b.female ? Math.round((b.male / b.female) * 100) : '–'} hint={<>City: {c.city.female ? Math.round((c.city.male / c.city.female) * 100) : '–'}</>} />
                  <Stat label="Share of city" value={pct(b.total, c.city.total)} hint="of the 2020 population" />
                </StatGrid>
              </>
            );
          }}
        </Async>
      </div>
      <div>
        <h3 className="mb-4 font-serif-ed text-[18px] font-semibold text-ed-ink">{m?.name ?? 'City or municipality'}</h3>
        <Async value={parts.population} loading="Loading census population">
          {(p) => !p || !m ? <Note>No census match found for this city or municipality.</Note> : (
            <>
              {p.suspect && <Note tone="warn">The source repeats these exact figures for another municipality with the same name, so they may be wrong for {m.name}.</Note>}
              <StatGrid>
                <Stat label="Population 2024" value={p.pop2024 ? fmt.format(p.pop2024) : '–'} hint="PSA census" />
                <Stat label="Population 2020" value={p.pop2020 ? fmt.format(p.pop2020) : '–'} hint="PSA census" />
                <Stat label="Growth" value={p.growth != null ? `${p.growth.toFixed(2)}%` : '–'} hint="a year, 2020 to 2024" />
                <Stat label="Density" value={p.pop2024 && m.areaKm2 ? fmt.format(Math.round(p.pop2024 / m.areaKm2)) : '–'} hint={`people per km² over ${m.areaKm2.toFixed(1)} km²`} />
              </StatGrid>
            </>
          )}
        </Async>
      </div>
    </Section>
  );
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// ---- OSM-based sections ----------------------------------------------------------

function PoiTable({ pois, caption, limit = 8 }: { pois: Poi[]; caption: string; limit?: number }) {
  if (!pois.length) return <p className="m-0 text-[15px] text-ed-ink-3">None mapped within {metres(RADIUS_M)}.</p>;
  return (
    <table className="w-full border-collapse font-sans-ed text-[15px]">
      <caption className="visually-hidden">{caption}</caption>
      <thead><tr className="border-b border-ed-ink"><MonoTh>Name</MonoTh><MonoTh right>Distance</MonoTh></tr></thead>
      <tbody>
        {pois.slice(0, limit).map((p) => (
          <tr key={p.id} className="border-b border-ed-rule">
            <th scope="row" className="max-w-0 truncate py-2 text-left font-normal text-ed-ink-2">
              <a className="text-ed-ink-2 underline decoration-ed-rule-strong underline-offset-2 hover:text-ed-navy hover:decoration-ed-navy" href={`https://www.openstreetmap.org/${p.id}`} target="_blank" rel="noreferrer">{p.name ?? <span className="text-ed-ink-3">Unnamed</span>}</a>
            </th>
            <td className="w-24 py-2 text-right tabular-nums text-ed-ink">{metres(p.distance)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const loadingOsm = 'Reading OpenStreetMap tiles';

function Transport({ parts }: { parts: ReportParts }) {
  return (
    <Section id="transport" title="Transport" status="live" meta={`Mapped within ${metres(RADIUS_M)}`} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm}>
        {(all) => {
          const rail = by(all, 'rail'), bus = by(all, 'bus'), ferry = by(all, 'ferry');
          return (
            <StatGrid>
              <Stat label="Nearest rail" value={rail[0] ? metres(rail[0].distance) : 'None mapped'} hint={rail[0]?.name ?? `within ${metres(RADIUS_M)}`} />
              <Stat label="Bus stops" value={bus.length} hint={bus[0] ? `nearest ${metres(bus[0].distance)}` : 'mapped nearby'} />
              <Stat label="Hospitals and clinics" value={by(all, 'health').length} hint={by(all, 'health')[0] ? `nearest ${metres(by(all, 'health')[0].distance)}` : 'mapped nearby'} />
              <Stat label="Ferry terminals" value={ferry.length} hint={ferry[0] ? `nearest ${metres(ferry[0].distance)}` : 'mapped nearby'} />
            </StatGrid>
          );
        }}
      </Async>
      <Note>Jeepney and UV Express routes aren’t in this data, and jeepneys mostly pick up anywhere along their route, so mapped stops undercount real access. LTFRB route data isn’t open yet.</Note>
    </Section>
  );
}

const AMENITY_GROUPS: [PoiGroup, string][] = [
  ['health', 'Hospitals and clinics'], ['pharmacy', 'Pharmacies'], ['market', 'Public markets'], ['supermarket', 'Supermarkets'],
  ['mall', 'Malls'], ['bank', 'Banks'], ['worship', 'Places of worship'],
  ['police', 'Police stations'], ['fire', 'Fire stations'], ['food', 'Restaurants and cafés'],
];

function Amenities({ parts }: { parts: ReportParts }) {
  return (
    <Section id="amenities" title="Amenities" status="live" meta={`Mapped within ${metres(RADIUS_M)}`} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm}>
        {(all) => (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-sans-ed text-[15px]">
              <caption className="visually-hidden">Amenities near this point</caption>
              <thead><tr className="border-b border-ed-ink"><MonoTh>Type</MonoTh><MonoTh right>Count</MonoTh><MonoTh right>Nearest</MonoTh></tr></thead>
              <tbody>
                {AMENITY_GROUPS.map(([g, label]) => {
                  const list = by(all, g);
                  const n = list[0];
                  return (
                    <tr key={g} className="border-b border-ed-rule">
                      <th scope="row" className="py-2 text-left font-normal text-ed-ink-2">{label}</th>
                      <td className="py-2 text-right tabular-nums text-ed-ink">{list.length}</td>
                      <td className="py-2 pl-4 text-right text-ed-ink-3">{n ? <>{n.name ?? 'Unnamed'}, <span className="tabular-nums">{metres(n.distance)}</span></> : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Async>
      <Note>OpenStreetMap coverage varies a lot by area. Sari-sari stores and barangay health stations are often unmapped outside big cities.</Note>
    </Section>
  );
}

function Schools({ parts }: { parts: ReportParts }) {
  return (
    <Section id="schools" title="Schools" status="live" meta={`Mapped within ${metres(RADIUS_M)}`} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm}>
        {(all) => (
          <div className="grid gap-8 md:grid-cols-2">
            <div className="min-w-0"><h3 className="mb-2 font-serif-ed text-[18px] font-semibold">Basic education <span className="text-ed-ink-3">({by(all, 'school').length})</span></h3><PoiTable pois={by(all, 'school')} caption="Schools nearby" /></div>
            <div className="min-w-0"><h3 className="mb-2 font-serif-ed text-[18px] font-semibold">Higher education <span className="text-ed-ink-3">({by(all, 'college').length})</span></h3><PoiTable pois={by(all, 'college')} caption="Colleges and universities nearby" /></div>
          </div>
        )}
      </Async>
      <Note>Not yet: public or private status, enrolment and results from the DepEd school masterlist, which isn’t published as open data.</Note>
    </Section>
  );
}

function Noise({ parts }: { parts: ReportParts }) {
  return (
    <Section id="noise" title="Noise" status="estimate" meta="Modelled, not measured" sources={[OSM_SRC]}
      lede="There is no official noise map for the Philippines. This is PlaceCheck’s estimate from nearby major roads, rail stations, airports and nightlife.">
      <Async value={parts.pois} loading="Estimating">
        {(all) => {
          const n = noiseEstimate(all);
          return (
            <div className="grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]">
              <Stat label="Estimated noise" value={n.band} hint={`score ${n.score}`} />
              <ul className="m-0 list-disc self-end pl-5 text-[15px] leading-relaxed text-ed-ink-2">
                {n.reasons.length ? n.reasons.map((r) => <li key={r}>{r}</li>) : <li>No major roads, rail, airports or nightlife clusters mapped close by.</li>}
              </ul>
            </div>
          );
        }}
      </Async>
    </Section>
  );
}

function Affluence({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const city = chain?.municity?.name ?? 'the city or municipality';
  return (
    <Section id="affluence" title="Affluence" status="context" meta={`Whole of ${city}, not this barangay`} sources={[SAE_SRC]} lede={POVERTY_LEDE}>
      <Async value={parts.poverty} loading="Loading poverty estimates">
        {(p) => (p ? <PovertyStats p={p} place={city} /> : <Note>PSA has published no small area poverty estimate for {city}. Areas created since 2023, such as the BARMM Special Geographic Area, aren’t covered yet.</Note>)}
      </Async>
    </Section>
  );
}

function Housing({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const city = chain?.municity?.name ?? 'This place';
  return (
    <Section id="housing" title="Housing" status="context" meta={parts.housing.state === 'ok' && parts.housing.value ? `${parts.housing.value.area.name}, not this barangay` : 'Wider area'} sources={[RPPI_SRC]} lede={HOUSING_LEDE}>
      <Async value={parts.housing} loading="Loading property prices">
        {(h) => (h ? <HousingStats h={h} place={city} /> : <Note>No property price data for this place.</Note>)}
      </Async>
    </Section>
  );
}
