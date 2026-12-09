// Places directory: /places/ -> region -> province or NCR district -> city/municipality page.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { barangays, censusIndex, chainFor, municities, provinces, type CensusIndex, type DirEntry } from '../lib/directory';
import { barangayCensus, type BgyCensus, type CensusDoc } from '../lib/census';
import { populationFor, regionalCrime, placeUrl, regionUrl, type Metric, type PopRow } from '../lib/crimewatch';
import type { AreaChain } from '../lib/boundaries';
import type { Loadable } from '../lib/report';
import { fmt } from '../lib/format';
import { povertyFor, type Poverty } from '../lib/poverty';
import { housingFor, type Housing } from '../lib/housing';
import { HOUSING_LEDE, HousingStats } from '../components/HousingStats';
import { airForTown, type Air } from '../lib/air';
import { AIR_LEDE, AirStats } from '../components/AirStats';
import { POVERTY_LEDE, PovertyStats } from '../components/PovertyStats';
import { ZONAL_LEDE, ZonalTownStats } from '../components/ZonalStats';
import { BIR_SRC, zonalFor, type ZonalHere } from '../lib/zonal';
import { pageMeta, placeMeta, useMeta } from '../lib/seo';
import { currentLocale, t } from '../i18n';
import { tr } from '../i18n/rich';
import { Link } from '../lib/router';
import { placesUrl, reportUrl } from '../lib/urls';
import { AIR_SRC, BOUNDARY_SRC, CENSUS_SRC, CW_SRC, HEALTH_SRC, OSM_SRC, POSTAL_SRC, RPPI_SRC, SAE_SRC } from '../lib/sources';
import { loadPostal, zipLabel, zipsFor, zipsIn, type PostalDoc, type ZipArea } from '../lib/postal';
import { facilitiesFor, loadFacilityDocs, type FacDoc, type FacilityLevel } from '../lib/facilities';
import { FACILITY_LEDE, FacilityStats } from '../components/FacilityStats';
import { ZipChip, ZipSection } from '../components/ZipTable';
import { CrimeStats, CrimeWatchLink } from '../components/Report';
import { SectionTabs } from '../components/SectionTabs';
import { DirectoryHero, GroupNav, PlaceFinder, RegionGroups } from '../components/RegionDirectory';
import { placeIndex, summarize, type HierRegion, type TownPop } from '../lib/regions';
import { cachedJson } from '../lib/http';
import { DATA_BASE } from '../lib/census';
import { ArrowLink, Async, Chip, Loading, MonoTh, Note, PageHero, Section, Stat, StatGrid, TableWrap, Wrap } from '../components/ui';

function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loadable<T> {
  const [v, setV] = useState<Loadable<T>>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setV({ state: 'loading' });
    load().then((value) => live && setV({ state: 'ok', value }), (e: unknown) => live && setV({ state: 'error', error: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

const KIND: Record<string, string> = { Reg: 'Region', Prov: 'Province', Dist: 'District', City: 'City', Mun: 'Municipality', SubMun: 'Sub-municipality', Bgy: 'Barangay' };
const kindOf = (a: DirEntry) => t(KIND[a.kind] ?? a.kind);
/** English ordinal; other languages show the plain number. */
const ordinal = (n: number) => (currentLocale() === 'en' ? `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}` : String(n));

export function PlacesRoute({ path }: { path: string }) {
  const codes = path.split('/').filter(Boolean).slice(1);
  if (codes.some((c) => !/^\d{10}$/.test(c)) || codes.length > 3) return <NotFoundPlace />;
  if (codes.length === 0) return <Directory />;
  return <PlacePage key={codes.join('/')} codes={codes} />;
}

function NotFoundPlace() {
  return (
    <PageHero title={t('Place not found')} lede={t('Directory addresses use 10-digit PSGC codes, like /places/0700000000/.')}>
      <p className="mt-6"><ArrowLink href="/places/">{t('Browse all places')}</ArrowLink></p>
    </PageHero>
  );
}

function Crumbs({ chain, upto }: { chain: Partial<AreaChain>; upto: number }) {
  const items = [
    { name: t('Places'), href: '/places/' },
    chain.region && { name: chain.region.name, href: placesUrl(chain.region.psgc) },
    chain.province && { name: chain.province.name, href: placesUrl(chain.region?.psgc, chain.province.psgc) },
  ].filter((x): x is { name: string; href: string } => Boolean(x)).slice(0, upto);
  return (
    <nav aria-label={t('Breadcrumb')} className="mb-4 font-sans-ed text-[13px] text-ed-ink-3">
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
        {items.map((x, i) => (
          <li key={x.href} className="inline-flex items-center gap-2">
            {i > 0 && <span aria-hidden="true" className="text-ed-rule-strong">/</span>}
            <Link href={x.href} className="text-ed-ink-3 no-underline hover:text-ed-navy hover:underline">{x.name}</Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// ---- /places/ ------------------------------------------------------------------------

function Directory() {
  useMeta(pageMeta('/places/'));
  const data = useLoad(() => Promise.all([
    cachedJson<{ regions: HierRegion[] }>(`${DATA_BASE}/places/index.json`),
    cachedJson<TownPop>(`${DATA_BASE}/map/places.json`).catch(() => undefined),
  ]), []);
  const summary = useMemo(() => (data.state === 'ok' ? summarize(data.value[0].regions, data.value[1]) : null), [data]);
  const index = useMemo(() => (data.state === 'ok' ? placeIndex(data.value[0].regions, placesUrl) : null), [data]);
  if (data.state === 'error') {
    return (
      <PageHero title={t('Places directory')}>
        <div className="mt-6"><Note tone="warn">{t('The directory couldn’t load: {error}', { error: data.error })}</Note></div>
      </PageHero>
    );
  }
  return (
    <>
      <DirectoryHero totals={summary?.totals ?? { regions: 18, provinces: 82, cities: 149, municipalities: 1493 }}>
        <PlaceFinder index={index} />
        <GroupNav />
      </DirectoryHero>
      <Wrap className="py-12 max-md:py-8">
        {summary ? <RegionGroups summary={summary} /> : <Loading>{t('Loading regions…')}</Loading>}
      </Wrap>
    </>
  );
}

// ---- Region, province, city ------------------------------------------------------------

function PlacePage({ codes }: { codes: string[] }) {
  const chain = useLoad(() => chainFor(codes), [codes.join('/')]);
  const here = chain.state === 'ok' ? (chain.value.municity ?? chain.value.province ?? chain.value.region) : undefined;
  const parent = chain.state === 'ok' ? (chain.value.municity ? chain.value.province : chain.value.province ? chain.value.region : undefined) : undefined;
  useMeta(here ? placeMeta(here.name, parent?.name) : null);
  if (chain.state === 'error') return <NotFoundPlace />;
  if (chain.state === 'loading') return <PageHero title={<span className="animate-pulse text-ed-ink-3">{t('Loading…')}</span>} />;
  const c = chain.value;
  const area = here!;
  return (
    <>
      <PageHero crumbs={<Crumbs chain={c} upto={codes.length} />} title={area.name}>
        <div className="mt-4 flex flex-wrap gap-1.5">
          <Chip className="border-ed-rule-strong text-ed-ink-2">{kindOf(area)}</Chip>
          <Chip className="border-ed-rule-strong text-ed-ink-2">PSGC {area.psgc}</Chip>
          {area.level !== 'region' && <Chip className="border-ed-rule-strong text-ed-ink-3">{fmt.format(Math.round(area.areaKm2))} km²</Chip>}
          {codes.length === 3 && <ZipChip psgc={area.psgc} />}
        </div>
      </PageHero>
      <SectionTabs>
        <Wrap className="flex flex-col gap-14 py-12 max-md:gap-10 max-md:py-8">
          {codes.length === 1 && <RegionBody region={area} />}
          {codes.length === 2 && <ProvinceBody chain={c} />}
          {codes.length === 3 && <CityBody chain={c as AreaChain} />}
        </Wrap>
      </SectionTabs>
    </>
  );
}

function RegionalCrime({ region, place }: { region: DirEntry; place?: { name: string; slug: string } }) {
  const crime = useLoad<Metric[]>(() => regionalCrime(region.psgc), [region.psgc]);
  return (
    <Section id="crime" title={t('Crime and safety')} status="live" meta={t('Region')} sources={[CW_SRC, { label: `CrimeWatch: ${region.name}`, href: regionUrl(region.psgc) }]}>
      <Async value={crime} loading={t('Loading regional crime figures')}>{(ms) => <CrimeStats metrics={ms} />}</Async>
      <CrimeWatchLink regionPsgc={region.psgc} regionName={region.name} place={place} />
    </Section>
  );
}

/** Schools, amenities and hospitals. Leads the page: the positives come before poverty and crime. */
function FacilitiesSection({ level, area, province }: { level: FacilityLevel; area: DirEntry; province?: DirEntry }) {
  const v = useLoad(() => facilitiesFor(level, area.psgc, area.name, province && { psgc: province.psgc, name: province.name }), [area.psgc]);
  if (v.state === 'ok' && !v.value) return null;
  return (
    <Section id="amenities" title={t('Schools, health and amenities')} status="live" meta={t('OpenStreetMap and UP WebGIS, 2026')} sources={[OSM_SRC, HEALTH_SRC, CENSUS_SRC]} lede={t(FACILITY_LEDE)}>
      <Async value={v} loading={t('Loading schools and amenities')}>{(fv) => <FacilityStats v={fv!} />}</Async>
    </Section>
  );
}

function RegionBody({ region }: { region: DirEntry }) {
  const provs = useLoad(() => provinces(region.psgc), [region.psgc]);
  return (
    <>
      <FacilitiesSection level="region" area={region} />
      <Section id="areas" title={t('Provinces and districts')} status="live" sources={[BOUNDARY_SRC]}>
        <Async value={provs} loading={t('Loading provinces')}>
          {(ps) => (
            <ul className="m-0 grid list-none grid-cols-3 gap-x-8 p-0 max-lg:grid-cols-2 max-sm:grid-cols-1">
              {ps.map((p) => (
                <li key={p.psgc} className="border-b border-ed-rule">
                  <Link href={placesUrl(region.psgc, p.psgc)} className="flex items-baseline justify-between gap-3 py-2.5 text-[15px] text-ed-ink no-underline hover:text-ed-navy">
                    {p.name}<span className="font-mono-ed text-[11px] uppercase tracking-[0.1em] text-ed-ink-3">{kindOf(p)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Async>
      </Section>
      <RegionalCrime region={region} />
    </>
  );
}

type SortKey<R> = { key: string; label: string; get: (r: R) => number | string | null | undefined; right?: boolean; render?: (r: R) => ReactNode };

/** Sortable ruled table; headers are buttons so sorting works from the keyboard. */
function SortTable<R>({ rows: all, cols, initial, caption, rowKey, filterLabel }: { rows: R[]; cols: SortKey<R>[]; initial: string; caption: string; rowKey: (r: R) => string; filterLabel?: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: initial, dir: 1 });
  const [q, setQ] = useState('');
  const fid = useId();
  const needle = q.trim().toLowerCase();
  const rows = useMemo(() => (needle ? all.filter((r) => String(cols[0].get(r) ?? '').toLowerCase().includes(needle)) : all), [all, cols, needle]);
  const sorted = useMemo(() => {
    const col = cols.find((c) => c.key === sort.key)!;
    return [...rows].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en')) * sort.dir;
    });
  }, [rows, cols, sort]);
  return (
    <div className="flex flex-col gap-4">
    {filterLabel && (
      <div className="flex max-w-md flex-col gap-1.5">
        <label htmlFor={fid} className="text-[14px] font-semibold text-ed-ink">{filterLabel}</label>
        <input id={fid} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
          className="h-11 w-full border border-ed-line bg-ed-paper px-3 text-[15px] text-ed-ink focus:outline-2 focus:outline-ed-navy" />
        <p role="status" className="m-0 text-[13px] text-ed-ink-3">{needle ? t('{n} of {total} shown', { n: rows.length, total: all.length }) : t('{n} in total', { n: all.length })}</p>
      </div>
    )}
    {needle && rows.length === 0 ? (
      <p className="m-0 text-[15px] text-ed-ink-2">{t('No matches for “{q}”.', { q })} <button type="button" onClick={() => setQ('')} className="font-semibold text-ed-navy underline underline-offset-2">{t('Clear the filter')}</button></p>
    ) : (
    <TableWrap>
      <table className="w-full min-w-[560px] border-collapse text-[14px]">
        <caption className="visually-hidden">{caption}</caption>
        <thead className="border-b border-ed-line">
          <tr>
            {cols.map((c) => (
              <MonoTh key={c.key} right={c.right}>
                <button type="button" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : (typeof c.get(rows[0]) === 'number' ? -1 : 1) }))}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 hover:text-ed-navy">
                  {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                </button>
              </MonoTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className="border-b border-ed-rule">
              {cols.map((c, i) => (
                <td key={c.key} className={`py-2 ${c.right ? 'text-right tabular-nums' : ''} ${i === 0 ? 'pr-4' : 'pl-4'}`}>{c.render ? c.render(r) : (c.get(r) ?? '–')}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
    )}
    </div>
  );
}

const num = (v: number | null | undefined, digits = 0) => (v == null ? '–' : digits ? v.toFixed(digits) : fmt.format(Math.round(v)));

function ProvinceBody({ chain }: { chain: Partial<AreaChain> }) {
  const prov = chain.province!, region = chain.region!;
  const list = useLoad(async () => {
    const [ms, idx, fac, postal] = await Promise.all([municities(prov.psgc), censusIndex().catch((): CensusIndex => ({})), loadFacilityDocs().then(([f]) => f).catch((): FacDoc | undefined => undefined), loadPostal().catch((): PostalDoc | undefined => undefined)]);
    const at = (psgc: string, k: string) => { const r = fac?.towns[psgc]; return r ? r[fac!.kinds.indexOf(k)] ?? 0 : undefined; };
    return ms.map((m) => ({ m, c: idx[m.psgc], zip: postal ? zipLabel(zipsIn(postal, m.psgc)) : undefined, schools: at(m.psgc, 'schools'), hospitals: at(m.psgc, 'hospitals'), amenities: fac?.towns[m.psgc] ? at(m.psgc, 'health')! + at(m.psgc, 'amenities')! : undefined }));
  }, [prov.psgc]);
  type Row = { m: DirEntry; c?: CensusIndex[string]; zip?: string; schools?: number; hospitals?: number; amenities?: number };
  return (
    <>
      <Async value={list} loading={t('Loading cities and municipalities')}>
        {(rows) => {
          const total = rows.reduce((s, r) => s + (r.c?.total ?? 0), 0);
          const area = rows.reduce((s, r) => s + r.m.areaKm2, 0);
          return (
            <>
              <Section id="people" title={t('People')} status="live" meta={t('2020 census')} sources={[CENSUS_SRC]}>
                <StatGrid>
                  <Stat label={t('Population 2020')} value={fmt.format(total)} hint={t('{n} of {total} places with census figures', { n: rows.filter((r) => r.c).length, total: rows.length })} />
                  <Stat label={t('Density')} value={area ? fmt.format(Math.round(total / area)) : '–'} hint={t('people per km² over {area} km²', { area: fmt.format(Math.round(area)) })} />
                  <Stat label={t('Cities and municipalities')} value={rows.length} hint={t('{n} cities', { n: rows.filter((r) => r.m.kind === 'City').length })} />
                  <Stat label={t('Barangays')} value={fmt.format(rows.reduce((s, r) => s + (r.c?.barangays ?? 0), 0))} />
                </StatGrid>
              </Section>
              <FacilitiesSection level="province" area={prov} />
              <Section id="areas" title={t('Cities and municipalities')} status="live" sources={[CENSUS_SRC, BOUNDARY_SRC, OSM_SRC, HEALTH_SRC, POSTAL_SRC]}>
                <SortTable<Row> rows={rows} initial="name" filterLabel={t('Filter by name')} caption={t('Cities and municipalities in {place}', { place: prov.name })} rowKey={(r) => r.m.psgc}
                  cols={[
                    { key: 'name', label: t('Name'), get: (r) => r.m.name, render: (r) => <Link href={placesUrl(region.psgc, prov.psgc, r.m.psgc)} className="text-ed-navy underline underline-offset-2 hover:text-ed-navy-2 dark:hover:text-ed-ink">{r.m.name}</Link> },
                    { key: 'kind', label: t('Type'), get: (r) => kindOf(r.m) },
                    { key: 'zip', label: t('ZIP'), get: (r) => r.zip || null, render: (r) => <span className="font-mono-ed tabular-nums">{r.zip || '–'}</span> },
                    { key: 'pop', label: t('Population 2020'), right: true, get: (r) => r.c?.total, render: (r) => num(r.c?.total) },
                    { key: 'density', label: t('Per km²'), right: true, get: (r) => (r.c && r.m.areaKm2 ? r.c.total / r.m.areaKm2 : null), render: (r) => num(r.c && r.m.areaKm2 ? r.c.total / r.m.areaKm2 : null) },
                    { key: 'age', label: t('Median age'), right: true, get: (r) => r.c?.medianAge, render: (r) => num(r.c?.medianAge, 1) },
                    { key: 'schools', label: t('Schools'), right: true, get: (r) => r.schools, render: (r) => num(r.schools) },
                    { key: 'amenities', label: t('Amenities'), right: true, get: (r) => r.amenities, render: (r) => num(r.amenities) },
                    { key: 'hospitals', label: t('Hospitals'), right: true, get: (r) => r.hospitals, render: (r) => num(r.hospitals) },
                    { key: 'bgy', label: t('Barangays'), right: true, get: (r) => r.c?.barangays, render: (r) => num(r.c?.barangays) },
                  ]} />
              </Section>
            </>
          );
        }}
      </Async>
      <RegionalCrime region={region as DirEntry} />
    </>
  );
}

/** zonal: the barangay's residential median zonal value per m², when BIR's schedule lists one. */
type BgyRow = DirEntry & { pop?: CensusDoc['barangays'][string]; zonal?: number };

function CityBody({ chain }: { chain: AreaChain }) {
  const city = chain.municity!;
  const data = useLoad(async () => {
    const [bgys, census, cw, poverty, housing, air, zips, zonal] = await Promise.all([
      barangays(city.psgc).catch((): DirEntry[] => []),
      barangayCensus(chain).catch((): BgyCensus | undefined => undefined),
      populationFor(chain).catch((): PopRow | undefined => undefined),
      povertyFor(city.psgc).catch((): Poverty | undefined => undefined),
      housingFor(city.psgc).catch((): Housing | undefined => undefined),
      airForTown(city.psgc).catch((): Air | undefined => undefined),
      zipsFor(city.psgc).catch((): ZipArea[] => []),
      zonalFor(city.psgc).catch((): ZonalHere | undefined => undefined),
    ]);
    const doc = census ? await fetchDoc(city.psgc) : undefined;
    const zt = zonal?.town;
    return { bgys: bgys.map((b): BgyRow => ({ ...b, pop: doc?.barangays[b.psgc], zonal: zt?.b[b.psgc]?.s.res?.[1] })), census, cw, doc, poverty, housing, air, zips, zonal: zt };
  }, [city.psgc]);
  return (
    <>
      <Async value={data} loading={t('Loading census and barangays')}>
        {({ bgys, census, cw, doc, poverty, housing, air, zips, zonal }) => {
          const tot = census?.city;
          const ranked = [...bgys].filter((b) => b.pop).sort((a, b) => b.pop!.total - a.pop!.total);
          return (
            <>
              <Section id="people" title={t('People')} status="live" meta={t('2020 census, CrimeWatch 2024')} sources={[CENSUS_SRC, CW_SRC, ...(cw ? [{ label: `CrimeWatch: ${cw.name}`, href: placeUrl(cw.slug) }] : [])]}>
                <StatGrid>
                  <Stat label={t('Population 2020')} value={tot ? fmt.format(tot.total) : '–'} hint={t('PSA census')} />
                  <Stat label={t('Population 2024')} value={cw?.pop2024 && !cw.suspect ? fmt.format(cw.pop2024) : '–'}
                    hint={cw?.growth != null && !cw.suspect ? t('{v}% a year since 2020', { v: cw.growth.toFixed(2) }) : cw?.suspect ? t('Source repeats figures for a same-named place') : t('Not matched')} />
                  <Stat label={t('Density')} value={tot && city.areaKm2 ? fmt.format(Math.round(tot.total / city.areaKm2)) : '–'} hint={t('people per km² over {area} km²', { area: city.areaKm2.toFixed(1) })} />
                  <Stat label={t('Median age')} value={tot?.medianAge?.toFixed(1) ?? '–'} hint={tot ? t('{kids}% under 15, {old}% 65+', { kids: ((tot.age0to14 / tot.total) * 100).toFixed(1), old: ((tot.age65plus / tot.total) * 100).toFixed(1) }) : undefined} />
                </StatGrid>
                {ranked.length > 0 && (
                  <p className="m-0 max-w-measure text-[15px] leading-relaxed text-ed-ink-2">
                    {tr('Largest barangay: {big} ({bigPop}). Smallest: {small} ({smallPop}).', { big: <strong className="font-semibold text-ed-ink">{ranked[0].name}</strong> }, { bigPop: fmt.format(ranked[0].pop!.total), small: ranked.at(-1)!.name, smallPop: fmt.format(ranked.at(-1)!.pop!.total) })}
                  </p>
                )}
                {!doc && <Note>{t('No 2020 census file for this place yet.')}</Note>}
              </Section>

              <FacilitiesSection level="municity" area={city} province={chain.province} />

              <Section id="affluence" title={t('Affluence')} status={poverty ? 'live' : 'gap'} meta={poverty ? t('PSA small area estimates, {years}', { years: poverty.series.map((s) => s.year).join(', ') }) : undefined} sources={[SAE_SRC]} lede={t(POVERTY_LEDE)}>
                {poverty ? <PovertyStats p={poverty} place={city.name} /> : <Note>{t('PSA has published no small area poverty estimate for {place}.', { place: city.name })}</Note>}
              </Section>

              {housing && (
                <Section id="housing" title={t('Housing')} status="context" meta={`${housing.area.name}, BSP ${housing.quarter}`} sources={[RPPI_SRC]} lede={t(HOUSING_LEDE)}>
                  <HousingStats h={housing} place={city.name} />
                </Section>
              )}

              {zonal && (
                <Section id="zonal" title={t('Zonal values')} status="live" meta={zonal.y ? t('BIR schedule of {y}', { y: zonal.y }) : undefined} sources={[BIR_SRC]} lede={t(ZONAL_LEDE)}>
                  <ZonalTownStats town={zonal} />
                </Section>
              )}

              {air && (
                <Section id="air" title={t('Air quality')} status="context" meta={t('Modelled for {place}, not measured', { place: city.name })} sources={[AIR_SRC]} lede={t(AIR_LEDE)}>
                  <AirStats air={air} here={city.name} />
                </Section>
              )}

              {zips.length > 1 && <ZipSection place={city.name} zips={zips} />}

              <Section id="barangays" title={t('Barangays ({n})', { n: bgys.length })} status="live" meta={t('Pick one for its area report')} sources={[CENSUS_SRC, BOUNDARY_SRC]}>
                {bgys.length === 0 ? <Note>{t('The boundary source has no barangay shapes for this place.')}</Note> : (
                  <SortTable<BgyRow> rows={bgys} initial="name" filterLabel={t('Filter barangays by name')} caption={t('Barangays of {place}', { place: city.name })} rowKey={(b) => b.psgc}
                    cols={[
                      { key: 'name', label: t('Barangay'), get: (b) => b.name, render: (b) => b.point
                        ? <Link href={reportUrl({ ...b.point, label: `${b.name}, ${city.name}`, precision: 'area' })} className="text-ed-navy underline underline-offset-2 hover:text-ed-navy-2 dark:hover:text-ed-ink">{b.name}</Link> : b.name },
                      { key: 'pop', label: t('Population'), right: true, get: (b) => b.pop?.total, render: (b) => num(b.pop?.total) },
                      { key: 'rank', label: t('Rank'), right: true, get: (b) => (b.pop ? ranked.indexOf(b) + 1 : null), render: (b) => (b.pop ? ordinal(ranked.indexOf(b) + 1) : '–') },
                      { key: 'density', label: t('Per km²'), right: true, get: (b) => (b.pop && b.areaKm2 > 0.01 ? b.pop.total / b.areaKm2 : null), render: (b) => num(b.pop && b.areaKm2 > 0.01 ? b.pop.total / b.areaKm2 : null) },
                      { key: 'age', label: t('Median age'), right: true, get: (b) => b.pop?.medianAge, render: (b) => num(b.pop?.medianAge, 1) },
                      { key: 'kids', label: t('Under 15'), right: true, get: (b) => (b.pop ? b.pop.age0to14 / b.pop.total : null), render: (b) => (b.pop ? `${((b.pop.age0to14 / b.pop.total) * 100).toFixed(1)}%` : '–') },
                      { key: 'old', label: '65+', right: true, get: (b) => (b.pop ? b.pop.age65plus / b.pop.total : null), render: (b) => (b.pop ? `${((b.pop.age65plus / b.pop.total) * 100).toFixed(1)}%` : '–') },
                      ...(zonal ? [{ key: 'zonal', label: t('Zonal ₱/m²'), right: true, get: (b: BgyRow) => b.zonal, render: (b: BgyRow) => num(b.zonal) }] : []),
                    ]} />
                )}
                {zonal && bgys.length > 0 && <Note>{t('Zonal ₱/m² is the median residential zonal value BIR lists for the barangay; a dash means its schedule names no residential lots there.')}</Note>}
              </Section>
            </>
          );
        }}
      </Async>
      <RegionalCrime region={chain.region} />
    </>
  );
}

async function fetchDoc(psgc: string): Promise<CensusDoc | undefined> {
  const { cachedJson } = await import('../lib/http');
  const { DATA_BASE } = await import('../lib/census');
  return cachedJson<CensusDoc>(`${DATA_BASE}/pop2020/${psgc}.json`).catch(() => undefined);
}
