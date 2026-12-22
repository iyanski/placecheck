import { lazy, Suspense, useState } from 'react';
import { googleEnabled } from '../lib/google';
import type { LngLat } from '../lib/geo';
import type { ReportParts } from '../lib/report';
import type { Place } from '../lib/geocode';
import { HAZARD_LAYERS, type HazardLevel, type HazardResult } from '../lib/hazards';
import { by, nearest, noiseEstimate, RADIUS_M, type Poi, type PoiGroup } from '../lib/osm';
import { placeUrl, regionUrl, type Metric } from '../lib/crimewatch';
import { AIR_SRC, WAQI_SRC, BOUNDARY_SRC, CW_SRC, HEALTH_SRC, NOAH_SRC, OSM_SRC, RPPI_SRC, SAE_SRC } from '../lib/sources';
import { HEALTH_RADIUS_M } from '../lib/health';
import { HealthNotes, HealthStats, HealthTable, YakapList } from './HealthSection';
import { YAKAP_SRC } from '../lib/yakap';
import { AIR_LEDE, AirStats, LiveAirNow } from './AirStats';
import { liveAirEnabled } from '../lib/waqi';
import { HOUSING_LEDE, HousingStats } from './HousingStats';
import { POVERTY_LEDE, PovertyStats } from './PovertyStats';
import { ZONAL_LEDE, ZonalHereStats } from './ZonalStats';
import { BIR_SRC, GROUP_LABEL, php, shownGroups, type ZonalHere } from '../lib/zonal';
import { Link } from '../lib/router';
import { placesUrl } from '../lib/urls';
import type { AreaChain } from '../lib/boundaries';
import { fmt, metres } from '../lib/format';
import { Async, Chip, MonoTh, Note, Section, Stat, StatGrid, WarnFlag, Wrap } from './ui';
import { ZipChip } from './ZipTable';
import { t } from '../i18n';
import { tr } from '../i18n/rich';

const MapView = lazy(() => import('./MapView'));
const GoogleMapView = lazy(() => import('./GoogleMapView'));

const NAV = [
  ['air', 'Air quality'], ['environment', 'Environment'], ['crime', 'Crime'], ['people', 'People'], ['transport', 'Transport'],
  ['amenities', 'Amenities'], ['schools', 'Schools'], ['health', 'Hospitals and clinics'], ['noise', 'Noise'], ['affluence', 'Affluence'], ['housing', 'Housing'], ['zonal', 'Zonal values'],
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
            <nav aria-label={t('On this page')} className="sticky top-6">
              <p className="m-0 mb-3 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('On this page')}</p>
              <ul className="m-0 list-none border-l border-ed-rule p-0">
                {NAV.map(([id, label]) => (
                  <li key={id}><a href={`#${id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 font-sans-ed text-[15px] font-semibold text-ed-ink-2 no-underline hover:border-ed-navy hover:text-ed-navy">{t(label)}</a></li>
                ))}
              </ul>
            </nav>
          </aside>
          <div className="flex min-w-0 flex-col gap-12">
            <div className="grid gap-8 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
              <div className="h-72 border border-ed-line sm:h-[26rem]">
                <ReportMap center={place} boundary={chain?.barangay?.geometry ?? chain?.municity?.geometry} pois={pois} />
              </div>
              <Glance parts={parts} />
            </div>
            {/* What people look for first (schools, health care, shops, transport), then the area, then risks. */}
            <Schools parts={parts} />
            <Health parts={parts} />
            <Amenities parts={parts} />
            <Transport parts={parts} />
            <People parts={parts} chain={chain} />
            <Affluence parts={parts} chain={chain} />
            <Housing parts={parts} chain={chain} />
            <ZonalValues parts={parts} chain={chain} />
            <Noise parts={parts} />
            <AirQuality parts={parts} chain={chain} />
            <Environment parts={parts} />
            <Crime parts={parts} chain={chain} />
          </div>
        </div>
      </Wrap>
    </>
  );
}

/** "Barangay 38-D" and "Bgy. Poblacion" already carry the word; don't double it. */
const barangayTitle = (name: string) => (/^(barangay|brgy\.?|bgy\.?)\s/i.test(name) ? name : t('Barangay {name}', { name }));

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
  const title = c ? (c.barangay ? barangayTitle(c.barangay.name) : c.municity?.name ?? c.region.name) : areas.state === 'loading' ? t('Finding the barangay…') : t('Outside Philippine boundaries');
  const code = c && (c.barangay ?? c.municity ?? c.region);
  return (
    <section className="border-b border-ed-line bg-ed-paper-2 py-16 max-md:py-7">
      <Wrap>
        <nav aria-label={t('Breadcrumb')} className="mb-4 font-sans-ed text-[13px] text-ed-ink-3">
          <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
            <li><Link href="/places/" className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">{t('Places')}</Link></li>
            {crumbs.map((x) => (
              <li key={x.href} className="inline-flex items-center gap-2"><span aria-hidden="true" className="text-ed-rule-strong">/</span>
                <Link href={x.href} className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">{x.name}</Link></li>
            ))}
          </ol>
        </nav>
        <h1 className={`font-serif-ed text-[clamp(32px,5vw,56px)] font-bold leading-none tracking-[-0.02em] text-ed-ink max-md:text-[28px] ${areas.state === 'loading' ? 'animate-pulse text-ed-ink-3' : ''}`}>{title}</h1>
        <p className="mt-4 max-w-measure text-lg leading-relaxed text-ed-ink-2 max-md:mt-2.5 max-md:text-[15px]">
          {tr('Area report for {place}.', { place: <strong className="font-semibold text-ed-ink">{place.label}</strong> })}
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {code && <Chip className="border-ed-rule-strong text-ed-ink-2">PSGC {code.psgc}</Chip>}
          {c?.municity && <ZipChip psgc={c.municity.psgc} href={placesUrl(c.region.psgc, c.province?.psgc, c.municity.psgc)} />}
          {code?.approximate && <WarnFlag title={t('The point fell just outside every simplified boundary; the nearest one was used')}>{t('Boundary match approximate')}</WarnFlag>}
          {place.precision !== 'exact' && <WarnFlag title={t('The geocoder could only place this address at street or area level')}>{place.precision === 'street' ? t('Located to street level') : t('Located to area level')}</WarnFlag>}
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
  const noise = pois ? noiseEstimate(pois) : null;
  const transit = pois ? nearest(pois, 'rail', 'bus', 'ferry') : undefined;
  const pend = (x: string | number | null | undefined) => (x == null ? '…' : x);
  const crime = parts.crime.state === 'loading' ? null : glanceCrime(parts.crime.state === 'ok' ? parts.crime.value : [], parts.areas.state === 'ok' ? parts.areas.value?.region.name : undefined);
  const zonal = parts.zonal.state === 'loading' ? null : glanceZonal(parts.zonal.state === 'ok' ? parts.zonal.value : undefined);
  return (
    <div>
      <p className="m-0 mb-4 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('At a glance')}</p>
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">
        <Stat label={t('Schools nearby')} value={pend(pois ? by(pois, 'school', 'college').length : null)} hint={within()} />
        <Stat label={t('Nearest transit')} value={pend(pois ? (transit ? metres(transit.distance) : t('None mapped')) : null)} hint={transit ? groupLabel(transit.group) : within()} />
        <Stat label={t('Flood, 100-yr rain')} value={pend(flood && t(HZ_WORD[flood.level]))} hint={t('Project NOAH, this point')} />
        <Stat label={t('Index crime rate')} value={pend(crime?.value)} hint={crime?.hint ?? t('per 100,000 people a year')} />
        <Stat label={t('Noise')} value={pend(noise && t(noise.band))} hint={t('estimate')} />
        <Stat label={t('Zonal value')} value={pend(zonal?.value)} hint={zonal?.hint ?? t('BIR, per m²')} />
      </div>
    </div>
  );
}

/**
 * The region's index crimes per 100,000 people, the finest level the PNP publishes. The hint names the
 * region, so the figure isn't read as this barangay's.
 */
function glanceCrime(metrics: Metric[], region?: string): { value: string; hint: string } {
  const m = metrics.find((x) => x.id === 'poi_index_rate');
  if (!m) return { value: '–', hint: t('No regional figure published') };
  const where = region ?? t('region');
  return {
    value: unitFmt(m.value, m.unit),
    hint: m.national != null
      ? t('per 100,000, all of {region}, {year}. Philippines {v}', { region: where, year: m.year, v: unitFmt(m.national, m.unit) })
      : t('per 100,000, all of {region}, {year}', { region: where, year: m.year }),
  };
}

/** The barangay's residential median (or its first land class), else the city's; '–' with no schedule. */
function glanceZonal(z: ZonalHere | undefined): { value: string; hint: string } {
  const s = z && (z.barangay?.s ?? z.town.s);
  const g = s && (s.res ? 'res' : shownGroups(s)[0]);
  if (!s || !g) return { value: '–', hint: t('No BIR schedule here') };
  const what = t(GROUP_LABEL[g]).toLowerCase();
  return { value: php(s[g]![1]), hint: z.barangay ? t('{what} per m², this barangay', { what }) : t('{what} per m², {place}', { what, place: z.town.name }) };
}

const groupLabel = (g: PoiGroup) => t(({ rail: 'rail station', bus: 'bus stop', ferry: 'ferry terminal' } as Record<string, string>)[g] ?? g);
const within = () => t('within {d}', { d: metres(RADIUS_M) });
const nearestHint = (d: number) => t('nearest {d}', { d: metres(d) });

// ---- Air quality ------------------------------------------------------------------

function AirQuality({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const air = parts.air.state === 'ok' ? parts.air.value : undefined;
  const here = chain?.barangay ? barangayTitle(chain.barangay.name) : chain?.municity?.name ?? t('This place');
  return (
    <Section id="air" title={t('Air quality')} status={air || parts.air.state !== 'ok' ? 'context' : 'gap'}
      meta={air ? (air.sameTown ? t('Modelled for {place}, not measured', { place: air.point.town ?? '' }) : t('Nearest point, {km} away', { km: `${air.km.toFixed(0)} km` })) : t('Modelled, not measured')}
      sources={parts.liveAir.state === 'ok' && parts.liveAir.value ? [AIR_SRC, WAQI_SRC] : [AIR_SRC]} lede={t(AIR_LEDE)}>
      {liveAirEnabled() && parts.liveAir.state !== 'error' && (
        <Async value={parts.liveAir} loading={t('Checking the nearest monitoring station')}>
          {(live) => (live ? <LiveAirNow live={live} /> : <Note>{t('No monitoring station reports within 25 km of here right now.')}</Note>)}
        </Async>
      )}
      <Async value={parts.air} loading={t('Loading air quality')}>
        {(a) => (a ? (
          <>
            {liveAirEnabled() && <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('Last 12 months')}</p>}
            <AirStats air={a} here={here} />
          </>
        ) : <Note>{t('There is no air quality point within 25 km of here yet. The dataset covers about 140 places, mostly cities.')}</Note>)}
      </Async>
    </Section>
  );
}

// ---- Environment ------------------------------------------------------------------

function Environment({ parts }: { parts: ReportParts }) {
  return (
    <Section id="environment" title={t('Environment and hazards')} status="live" meta={t('This exact point')} sources={[NOAH_SRC]}>
      <Async value={parts.hazards} loading={t('Reading hazard maps')}>
        {(hz) => <HazardTable hz={hz} />}
      </Async>
      <Note>
        {t('“None mapped” means no NOAH hazard area covers this point. NOAH maps are province-level studies, so it is not a guarantee of safety.')}{' '}
        {tr('Earthquake, liquefaction and volcanic hazards are on {link}, which has no open API yet.', { link: <a className="underline hover:text-ed-navy" href="https://hazardhunter.georisk.gov.ph/" target="_blank" rel="noreferrer">PHIVOLCS HazardHunterPH</a> })}
      </Note>
    </Section>
  );
}

function HazardTable({ hz }: { hz: HazardResult[] }) {
  return (
    <table className="w-full border-collapse font-sans-ed text-[15px]">
      <caption className="visually-hidden">{t('Project NOAH hazard class at this point')}</caption>
      <thead><tr className="border-b border-ed-line"><MonoTh>{t('Hazard')}</MonoTh><MonoTh right>{t('Class at this point')}</MonoTh></tr></thead>
      <tbody>
        {HAZARD_LAYERS.map((L) => {
          const r = hz.find((h) => h.key === L.key)!;
          return (
            <tr key={L.key} className="border-b border-ed-rule">
              <th scope="row" className="py-2.5 text-left font-normal text-ed-ink-2">{t(L.label)}</th>
              <td className="py-2.5 text-right">
                {r.error ? <span className="text-ed-red" title={r.error}>{t('Couldn’t read layer')}</span> : (
                  <>
                    <span className="inline-flex items-center gap-2 text-ed-ink">
                      <HazardBar level={r.level} />
                      {r.level ? t(L.levels[r.level]) : t('None mapped')}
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
const unitHint = (unit: string) => (unit === 'per100k' ? t('per 100,000 people a year') : unit === 'per100k-month' ? t('per 100,000 people a month') : '');

/**
 * Hand-off to CrimeWatch, which has the full series, breakdowns and methodology. PlaceCheck shows the
 * latest regional figures only.
 */
export function CrimeWatchLink({ regionPsgc, regionName, place }: { regionPsgc: string; regionName: string; place?: { name: string; slug: string } }) {
  const cls = 'group inline-flex items-center gap-1.5 font-semibold text-ed-navy no-underline hover:text-ed-red';
  return (
    <div className="flex max-w-measure flex-col gap-2 border-l-[3px] border-ed-navy bg-ed-navy-tint px-4 py-3 text-[15px] text-ed-ink-2">
      <p className="m-0">{tr('Trends since 2016, crime types, clearance and how the figures are made are on {cw}, BetterGov’s crime data site.', { cw: <strong className="font-semibold text-ed-ink">CrimeWatch</strong> })}</p>
      <p className="m-0 flex flex-wrap gap-x-5 gap-y-1">
        <a href={regionUrl(regionPsgc)} className={cls}>{t('{place} on CrimeWatch', { place: regionName })}<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">↗</span></a>
        {place && <a href={placeUrl(place.slug)} className={cls}>{t('{place} on CrimeWatch', { place: place.name })}<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">↗</span></a>}
      </p>
    </div>
  );
}

/** Regional CrimeWatch indicators with the national comparator. */
export function CrimeStats({ metrics }: { metrics: Metric[] }) {
  if (!metrics.length) return <Note>{t('No regional figures found for this region.')}</Note>;
  return (
    <StatGrid>
      {metrics.map((m) => (
        <Stat key={m.id} label={t(m.label)} value={unitFmt(m.value, m.unit)}
          hint={<>{unitHint(m.unit) && <>{unitHint(m.unit)} · </>}{m.year}</>}
          extra={m.national != null && <p className="m-0 mt-1.5 font-sans-ed text-[13px] text-ed-ink-2">{t('Philippines: {v}', { v: unitFmt(m.national, m.unit) })}</p>} />
      ))}
    </StatGrid>
  );
}

function Crime({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const pop = parts.population.state === 'ok' ? parts.population.value : undefined;
  const where = chain?.barangay ? barangayTitle(chain.barangay.name) : chain?.municity?.name ?? t('this area');
  return (
    <Section id="crime" title={t('Regional context: {region}', { region: chain?.region.name ?? t('region') })} status="context" meta={t('Whole region, not {place}', { place: where })}
      sources={[CW_SRC, ...(chain ? [{ label: `CrimeWatch: ${chain.region.name}`, href: regionUrl(chain.region.psgc) }] : [])]}>
      <Async value={parts.crime} loading={t('Loading regional crime figures')}>
        {(ms) => <CrimeStats metrics={ms} />}
      </Async>
      {chain && <CrimeWatchLink regionPsgc={chain.region.psgc} regionName={chain.region.name} place={pop && !pop.suspect ? { name: pop.name, slug: pop.slug } : undefined} />}
      <Note>
        <strong className="font-semibold text-ed-ink">{t('No local crime figures are published.')}</strong> {t('The PNP releases open crime data only down to the region. City and police-station figures could come from eFOI requests or LGU peace-and-order plans.')}
      </Note>
    </Section>
  );
}

// ---- People -----------------------------------------------------------------------

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '–');

function People({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const m = chain?.municity;
  const census = parts.census.state === 'ok' ? parts.census.value : undefined;
  const bName = chain?.barangay ? barangayTitle(chain.barangay.name) : t('this barangay');
  return (
    <Section id="people" title={t('People')} status="live" meta={t('PSA census')}
      sources={[...(census ? [{ label: `${census.source}`, href: census.sourceUrl }] : []), CW_SRC, BOUNDARY_SRC]}>
      <div>
        <h3 className="mb-4 font-serif-ed text-[18px] font-semibold text-ed-ink">{t('{place}, {year} census', { place: bName, year: census?.year ?? 2020 })}</h3>
        <Async value={parts.census} loading={t('Loading barangay census')}>
          {(c) => {
            const b = c?.barangay;
            if (!c || !b || !chain?.barangay) return <Note>{t('No 2020 census figure for this barangay. It may have been created or recoded since 2020.')}</Note>;
            const area = chain.barangay.areaKm2;
            return (
              <>
                {c.matchedBy === 'name' && <Note tone="warn">{t('Matched to the 2020 census by name, because the barangay’s code has changed since.')}</Note>}
                <StatGrid>
                  <Stat label={t('Population')} value={fmt.format(b.total)} hint={c.rank ? t('{rank} largest of {count} in {place}', { rank: ordinal(c.rank), n: c.rank, count: c.count, place: m?.name ?? t('the city') }) : undefined} />
                  <Stat label={t('Density')} value={area > 0.01 ? fmt.format(Math.round(b.total / area)) : '–'} hint={t('people per km² over {area} km²', { area: area.toFixed(2) })} />
                  <Stat label={t('Median age')} value={b.medianAge ?? '–'} hint={city(c.city.medianAge ?? '–')} />
                  <Stat label={t('Children under 15')} value={pct(b.age0to14, b.total)} hint={city(pct(c.city.age0to14, c.city.total))} />
                  <Stat label={t('Aged 65 and over')} value={pct(b.age65plus, b.total)} hint={city(pct(c.city.age65plus, c.city.total))} />
                  <Stat label={t('Working age, 15 to 64')} value={pct(b.age15to64, b.total)} hint={city(pct(c.city.age15to64, c.city.total))} />
                  <Stat label={t('Men per 100 women')} value={b.female ? Math.round((b.male / b.female) * 100) : '–'} hint={city(c.city.female ? Math.round((c.city.male / c.city.female) * 100) : '–')} />
                  <Stat label={t('Share of city')} value={pct(b.total, c.city.total)} hint={t('of the 2020 population')} />
                </StatGrid>
              </>
            );
          }}
        </Async>
      </div>
      <div>
        <h3 className="mb-4 font-serif-ed text-[18px] font-semibold text-ed-ink">{m?.name ?? t('City or municipality')}</h3>
        <Async value={parts.population} loading={t('Loading census population')}>
          {(p) => !p || !m ? <Note>{t('No census match found for this city or municipality.')}</Note> : (
            <>
              {p.suspect && <Note tone="warn">{t('The source repeats these exact figures for another municipality with the same name, so they may be wrong for {place}.', { place: m.name })}</Note>}
              <StatGrid>
                <Stat label={t('Population 2024')} value={p.pop2024 ? fmt.format(p.pop2024) : '–'} hint={t('PSA census')} />
                <Stat label={t('Population 2020')} value={p.pop2020 ? fmt.format(p.pop2020) : '–'} hint={t('PSA census')} />
                <Stat label={t('Growth')} value={p.growth != null ? `${p.growth.toFixed(2)}%` : '–'} hint={t('a year, 2020 to 2024')} />
                <Stat label={t('Density')} value={p.pop2024 && m.areaKm2 ? fmt.format(Math.round(p.pop2024 / m.areaKm2)) : '–'} hint={t('people per km² over {area} km²', { area: m.areaKm2.toFixed(1) })} />
              </StatGrid>
            </>
          )}
        </Async>
      </div>
    </Section>
  );
}

const city = (v: string | number) => t('City: {v}', { v });
/** English ordinal; translations use the plain number ({n}) instead. */
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// ---- OSM-based sections ----------------------------------------------------------

function PoiTable({ pois, caption, limit = 8 }: { pois: Poi[]; caption: string; limit?: number }) {
  if (!pois.length) return <p className="m-0 text-[15px] text-ed-ink-3">{t('None mapped within {d}.', { d: metres(RADIUS_M) })}</p>;
  return (
    <table className="w-full border-collapse font-sans-ed text-[15px]">
      <caption className="visually-hidden">{caption}</caption>
      <thead><tr className="border-b border-ed-line"><MonoTh>{t('Name')}</MonoTh><MonoTh right>{t('Distance')}</MonoTh></tr></thead>
      <tbody>
        {pois.slice(0, limit).map((p) => (
          <tr key={p.id} className="border-b border-ed-rule">
            <th scope="row" className="max-w-0 truncate py-2 text-left font-normal text-ed-ink-2">
              <a className="text-ed-ink-2 underline decoration-ed-rule-strong underline-offset-2 hover:text-ed-navy hover:decoration-ed-navy" href={`https://www.openstreetmap.org/${p.id}`} target="_blank" rel="noreferrer">{p.name ?? <span className="text-ed-ink-3">{t('Unnamed')}</span>}</a>
            </th>
            <td className="w-24 py-2 text-right tabular-nums text-ed-ink">{metres(p.distance)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const loadingOsm = () => t('Reading OpenStreetMap tiles');
const mappedWithin = () => t('Mapped within {d}', { d: metres(RADIUS_M) });

function Transport({ parts }: { parts: ReportParts }) {
  return (
    <Section id="transport" title={t('Transport')} status="live" meta={mappedWithin()} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm()}>
        {(all) => {
          const rail = by(all, 'rail'), bus = by(all, 'bus'), ferry = by(all, 'ferry');
          return (
            <StatGrid>
              <Stat label={t('Nearest rail')} value={rail[0] ? metres(rail[0].distance) : t('None mapped')} hint={rail[0]?.name ?? within()} />
              <Stat label={t('Bus stops')} value={bus.length} hint={bus[0] ? nearestHint(bus[0].distance) : t('mapped nearby')} />
              <Stat label={t('Ferry terminals')} value={ferry.length} hint={ferry[0] ? nearestHint(ferry[0].distance) : t('mapped nearby')} />
            </StatGrid>
          );
        }}
      </Async>
      <Note>{t('Jeepney and UV Express routes aren’t in this data, and jeepneys mostly pick up anywhere along their route, so mapped stops undercount real access. LTFRB route data isn’t open yet.')}</Note>
    </Section>
  );
}

const AMENITY_GROUPS: [PoiGroup, string][] = [
  ['pharmacy', 'Pharmacies'], ['market', 'Public markets'], ['supermarket', 'Supermarkets'],
  ['mall', 'Malls'], ['bank', 'Banks'], ['worship', 'Places of worship'],
  ['police', 'Police stations'], ['fire', 'Fire stations'], ['food', 'Restaurants and cafés'],
];

function Amenities({ parts }: { parts: ReportParts }) {
  return (
    <Section id="amenities" title={t('Amenities')} status="live" meta={mappedWithin()} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm()}>
        {(all) => (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-sans-ed text-[15px]">
              <caption className="visually-hidden">{t('Amenities near this point')}</caption>
              <thead><tr className="border-b border-ed-line"><MonoTh>{t('Type')}</MonoTh><MonoTh right>{t('Count')}</MonoTh><MonoTh right>{t('Nearest')}</MonoTh></tr></thead>
              <tbody>
                {AMENITY_GROUPS.map(([g, label]) => {
                  const list = by(all, g);
                  const n = list[0];
                  return (
                    <tr key={g} className="border-b border-ed-rule">
                      <th scope="row" className="py-2 text-left font-normal text-ed-ink-2">{t(label)}</th>
                      <td className="py-2 text-right tabular-nums text-ed-ink">{list.length}</td>
                      <td className="py-2 pl-4 text-right text-ed-ink-3">{n ? <>{n.name ?? t('Unnamed')}, <span className="tabular-nums">{metres(n.distance)}</span></> : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Async>
      <Note>{t('OpenStreetMap coverage varies a lot by area. Sari-sari stores are often unmapped outside big cities.')}</Note>
    </Section>
  );
}

function Schools({ parts }: { parts: ReportParts }) {
  return (
    <Section id="schools" title={t('Schools')} status="live" meta={mappedWithin()} sources={[OSM_SRC]}>
      <Async value={parts.pois} loading={loadingOsm()}>
        {(all) => (
          <div className="grid gap-8 md:grid-cols-2">
            <div className="min-w-0"><h3 className="mb-2 font-serif-ed text-[18px] font-semibold">{t('Basic education')} <span className="text-ed-ink-3">({by(all, 'school').length})</span></h3><PoiTable pois={by(all, 'school')} caption={t('Schools nearby')} /></div>
            <div className="min-w-0"><h3 className="mb-2 font-serif-ed text-[18px] font-semibold">{t('Higher education')} <span className="text-ed-ink-3">({by(all, 'college').length})</span></h3><PoiTable pois={by(all, 'college')} caption={t('Colleges and universities nearby')} /></div>
          </div>
        )}
      </Async>
      <Note>{t('Not yet: public or private status, enrolment and results from the DepEd school masterlist, which isn’t published as open data.')}</Note>
    </Section>
  );
}

function Health({ parts }: { parts: ReportParts }) {
  return (
    <Section id="health" title={t('Hospitals and clinics')} status="live" meta={t('Mapped within {d}', { d: metres(HEALTH_RADIUS_M) })} sources={[HEALTH_SRC, OSM_SRC, YAKAP_SRC]}
      lede={t('Hospitals, clinics, birthing homes, rural health units and barangay health stations close by, nearest first.')}>
      <Async value={parts.health} loading={t('Finding hospitals and clinics')}>
        {(h) => (
          <>
            <HealthStats h={h} />
            <HealthTable h={h} />
          </>
        )}
      </Async>
      <Async value={parts.yakap} loading={t('Finding YAKAP clinics')}>
        {(y) => (y ? <YakapList y={y} /> : null)}
      </Async>
      <HealthNotes />
    </Section>
  );
}

function Noise({ parts }: { parts: ReportParts }) {
  return (
    <Section id="noise" title={t('Noise')} status="estimate" meta={t('Modelled, not measured')} sources={[OSM_SRC]}
      lede={t('There is no official noise map for the Philippines. This is PlaceCheck’s estimate from nearby major roads, rail stations, airports and nightlife.')}>
      <Async value={parts.pois} loading={t('Estimating')}>
        {(all) => {
          const n = noiseEstimate(all);
          return (
            <div className="grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]">
              <Stat label={t('Estimated noise')} value={t(n.band)} hint={t('score {n}', { n: n.score })} />
              <ul className="m-0 list-disc self-end pl-5 text-[15px] leading-relaxed text-ed-ink-2">
                {n.why.length ? n.why.map((r) => <li key={r.msg + JSON.stringify(r.vars)}>{t(r.msg, r.vars)}</li>) : <li>{t('No major roads, rail, airports or nightlife clusters mapped close by.')}</li>}
              </ul>
            </div>
          );
        }}
      </Async>
    </Section>
  );
}

function Affluence({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const city = chain?.municity?.name ?? t('the city or municipality');
  return (
    <Section id="affluence" title={t('Affluence')} status="context" meta={t('Whole of {place}, not this barangay', { place: city })} sources={[SAE_SRC]} lede={t(POVERTY_LEDE)}>
      <Async value={parts.poverty} loading={t('Loading poverty estimates')}>
        {(p) => (p ? <PovertyStats p={p} place={city} /> : <Note>{t('PSA has published no small area poverty estimate for {place}. Areas created since 2023, such as the BARMM Special Geographic Area, aren’t covered yet.', { place: city })}</Note>)}
      </Async>
    </Section>
  );
}

function Housing({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const city = chain?.municity?.name ?? t('This place');
  return (
    <Section id="housing" title={t('Housing')} status="context" meta={parts.housing.state === 'ok' && parts.housing.value ? t('{place}, not this barangay', { place: parts.housing.value.area.name }) : t('Wider area')} sources={[RPPI_SRC]} lede={t(HOUSING_LEDE)}>
      <Async value={parts.housing} loading={t('Loading property prices')}>
        {(h) => (h ? <HousingStats h={h} place={city} /> : <Note>{t('No property price data for this place.')}</Note>)}
      </Async>
    </Section>
  );
}

function ZonalValues({ parts, chain }: { parts: ReportParts; chain: AreaChain | null }) {
  const city = chain?.municity?.name ?? t('This place');
  const z = parts.zonal.state === 'ok' ? parts.zonal.value : undefined;
  const meta = z && (z.barangay ? (z.town.y ? t('BIR schedule of {y}', { y: z.town.y }) : undefined) : t('{place}, not this barangay', { place: city }));
  return (
    <Section id="zonal" title={t('Zonal values')} status={z?.barangay ? 'live' : 'context'} meta={meta} sources={[BIR_SRC]} lede={t(ZONAL_LEDE)}>
      <Async value={parts.zonal} loading={t('Loading zonal values')}>
        {(v) => (v ? <ZonalHereStats z={v} place={city} barangay={chain?.barangay?.name} /> : <Note>{t('No zonal value file for this town.')}</Note>)}
      </Async>
    </Section>
  );
}
