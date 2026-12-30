// Static content pages: Methodology, Data sources, Open data, AI assistants (MCP), About, Privacy, Accessibility.
import type { ComponentType, ReactNode } from 'react';
import { liveAirEnabled } from '../lib/waqi';
import { Link } from '../lib/router';
import { DATA_BASE } from '../lib/census';
import { CW } from '../lib/crimewatch';
import { googleEnabled } from '../lib/google';
import { DEFAULT_DESCRIPTION, PAGE_META, useMeta } from '../lib/seo';
import { ArrowLink, MonoTh, Note, PageHero, StatusChip, TableWrap, Wrap, type Status } from '../components/ui';
import { currentLocale, t } from '../i18n';

export function Page({ title, lede, toc, children }: { title: string; lede: ReactNode; toc: [string, string][]; children: ReactNode }) {
  const meta = Object.values(PAGE_META).find((m) => m.title === title);
  useMeta({ title: t(title), description: t(meta?.description ?? DEFAULT_DESCRIPTION) });
  return (
    <>
      <PageHero narrow title={t(title)} lede={typeof lede === 'string' ? t(lede) : lede} />
      <Wrap narrow className="py-12 max-md:py-8">
        {/* The long reading pages are English for now; their headings and the site around them are translated. */}
        {currentLocale() !== 'en' && <div className="mb-8"><Note>{t('The rest of this page is in English for now. Translations are welcome on GitHub.')}</Note></div>}
        <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_18rem]">
          <nav aria-label={t('On this page')} className="font-sans-ed text-[14px] lg:order-2">
            <div className="border-y border-ed-rule py-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:border-b-0 lg:border-t-2 lg:border-t-ed-line lg:pt-4">
              <p className="m-0 mb-2 font-mono-ed text-[11px] uppercase tracking-[0.14em] text-ed-ink-2">{t('On this page')}</p>
              <ol className="m-0 grid list-decimal grid-cols-2 gap-x-8 gap-y-1.5 pl-7 leading-snug marker:text-ed-ink-3 max-md:grid-cols-1 lg:grid-cols-1">
                {toc.map(([id, label]) => <li key={id}><a href={`#${id}`} className="text-ed-navy underline-offset-2 hover:underline">{t(label)}</a></li>)}
              </ol>
            </div>
          </nav>
          <article className="flex min-w-0 max-w-measure flex-col gap-10 lg:order-1">{children}</article>
        </div>
      </Wrap>
    </>
  );
}

export function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6">
      <h2 id={`${id}-h`} className="mb-3 font-serif-ed text-[24px] font-semibold leading-tight tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{t(title)}</h2>
      <div className="flex flex-col gap-3 text-[17px] leading-relaxed text-ed-ink-2 [&_a]:text-ed-navy [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-ed-navy-2 dark:[&_a:hover]:text-ed-ink [&_li]:ml-5 [&_ul]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5 [&_strong]:font-semibold [&_strong]:text-ed-ink [&_code]:font-mono-ed [&_code]:text-[13px] [&_code]:break-all">{children}</div>
    </section>
  );
}

export const Ext = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

// ---- Methodology ---------------------------------------------------------------------

function Methodology() {
  return (
    <Page title="Methodology" lede="How PlaceCheck turns an address into an area report, what each figure means, and where it falls short."
      toc={[['principles', 'Principles'], ['locating', 'Finding the place'], ['tags', 'How close a figure gets'], ['figures', 'Each section'], ['matching', 'Joining datasets'], ['limits', 'Known limitations'], ['updates', 'Updates']]}>
      <Part id="principles" title="Principles">
        <ul>
          <li>Every figure names its publisher and links to it.</li>
          <li>A figure is shown at the level it is published. A regional crime rate is labelled as regional, never presented as your street’s.</li>
          <li>Modelled figures are tagged <strong>Estimate</strong>. Missing data is shown as missing, not filled in.</li>
          <li>Reports describe areas, not the people who live in them.</li>
        </ul>
      </Part>
      <Part id="locating" title="Finding the place">
        <p>Your search is turned into coordinates by Google Places or, without it, OpenStreetMap’s Nominatim. A pasted <code>latitude, longitude</code> skips this step. The report header says when the geocoder could only place the address at street or area level.</p>
        <p>The point is then placed inside the official PSGC hierarchy (region, province, city or municipality, barangay) using boundary files for the 3rd quarter 2026 PSGC. Simplified coastlines can miss shoreline points, so a point within 3 km of a boundary is snapped to it and marked <strong>Boundary match approximate</strong>.</p>
      </Part>
      <Part id="tags" title="How close a figure gets">
        <TableWrap>
          <table className="w-full border-collapse text-[14px]">
            <thead className="border-b border-ed-line"><tr><MonoTh>Tag</MonoTh><MonoTh>Meaning</MonoTh></tr></thead>
            <tbody>
              {([
                ['live', 'From an open dataset, for this exact point or area.'],
                ['context', 'Only published for a larger area, such as the region. Shown for context.'],
                ['estimate', 'Modelled by PlaceCheck from proxy data. Not a measurement.'],
                ['gap', 'No open source is wired in yet.'],
              ] as [Status, string][]).map(([s, m]) => (
                <tr key={s} className="border-b border-ed-rule"><td className="py-2.5 pr-4 align-top"><StatusChip status={s} /></td><td className="py-2.5">{m}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Part>
      <Part id="figures" title="Each section">
        <p><strong>Environment.</strong> Project NOAH hazard polygons for flood (5, 25 and 100-year rain return periods), landslide, debris flow and storm surge (advisory levels 1 to 4) are tested against the exact point. “None mapped” means no NOAH polygon covers the point, not that it is safe.</p>
        <p><strong>Air quality.</strong> Hourly air quality from the OpenWeather Air Pollution API, collected by BwandoWando for about 140 points named after Philippine cities and published on Kaggle. PlaceCheck summarises the last twelve complete months: the share of hours at each of OpenWeather’s five index levels (Good to Very poor, set mostly by PM2.5), mean PM2.5 against the DENR yearly guideline (25 µg/m³) and the WHO guideline (5 µg/m³), and the clearest and haziest months. The figures are modelled, not measured by ground monitors, and the model works at a scale of tens of kilometres, so neighbouring towns often share figures. Some of the dataset’s points were geocoded to a same-named place elsewhere (its “Antipolo” is in Nueva Ecija), so each point is placed by its coordinates and named after the city or municipality it falls in. A report uses the point in its own city or municipality, else the nearest one within 25 km, and says how far away it is. Where enabled, a “Right now” block adds the current reading of the nearest monitoring station within 25 km from the World Air Quality Index Project, fetched live and never stored (its terms forbid caching); that index uses the US EPA scale (0 to 500), which is different from OpenWeather’s 1 to 5 levels.</p>
        <p><strong>Crime.</strong> CrimeWatch’s regional indicators: index crime rate, murder rate, peace and order crime rate, clearance efficiency and the share who feel safe, each with the national figure. The PNP publishes no open crime data below the region. For the full series, crime types and how each rate is calculated, see <a href={`${CW}/methodology/`} className="text-ed-navy underline underline-offset-2">CrimeWatch’s methodology</a> and its <a href={`${CW}/regions/`} className="text-ed-navy underline underline-offset-2">region pages</a>.</p>
        <p><strong>People.</strong> The 2020 census by barangay and single year of age. Median age is interpolated from single-year counts. City totals add up their barangays; 2024 city population comes from CrimeWatch’s PSA-based table.</p>
        <p><strong>Transport, amenities and schools.</strong> OpenStreetMap features within 1 km, measured in a straight line. Schools count campuses (amenity tags), not individual buildings. OpenStreetMap is detailed in large cities and patchy elsewhere.</p>
        <p><strong>Noise.</strong> A score from distance to motorways, trunk and primary roads (up to 300 m), rail stations, airports (up to 5 km) and clusters of three or more bars or karaoke venues. It ranks places roughly; it does not predict decibels.</p>
        <p><strong>Affluence.</strong> Poverty incidence (the share of people below the official poverty line) for the city or municipality, from PSA’s small area estimates for 2018, 2021 and 2023. PSA’s tables use older codes, so each row is matched to the current PSGC code by its province and municipality digits and checked against the name. The 2021 and 2023 releases leave out highly urbanised cities, so those show 2018 only. Manila is published by district and shown as the district average weighted by 2020 population. Estimates with a coefficient of variation above 20% are flagged as low precision. The figure covers the whole city or municipality, never the barangay.</p>
        <p><strong>Housing.</strong> The Bangko Sentral ng Pilipinas Residential Property Price Index is the only official series, and it covers five broad areas: Metro Manila, the rest of Greater Manila (Batangas, Bulacan, Cavite, Laguna, Pampanga, Rizal), Metro Cebu, Metro Mindanao (Metro Davao and Metro Cagayan de Oro) and everywhere else. Each city is placed in its area from BSP’s coverage table. Angeles City is counted with Pampanga, which is our reading. BSP publishes only a PDF, so the medians and price changes are transcribed from the report. They come from homes bought with bank housing loans, not every sale. There is no open local rent series.</p>
      </Part>
      <Part id="matching" title="Joining datasets">
        <p>Boundaries, census and directory pages share 10-digit PSGC codes. The 2020 census predates the 2026 codes, so Negros Occidental, Negros Oriental and Siquijor are moved to the Negros Island Region (18) and Sulu to Zamboanga Peninsula (09). Manila’s barangays sit under sub-municipalities in the census and are rolled up to the city.</p>
        <p>CrimeWatch’s population table has no PSGC codes, so it is joined on normalised names within the region, with the province breaking ties. Where that table repeats identical figures for same-named places, PlaceCheck flags the figure as suspect instead of showing it.</p>
      </Part>
      <Part id="limits" title="Known limitations">
        <ul>
          <li>Barangay boundaries are simplified; points near a border can land in the neighbouring barangay.</li>
          <li>Census figures are from May 2020.</li>
          <li>Nearby-place lists depend on volunteer mapping.</li>
          <li>Dense city reports download several megabytes of map tiles.</li>
        </ul>
      </Part>
      <Part id="updates" title="Updates">
        <p>Boundaries, hazards, OpenStreetMap and crime figures are read live from their publishers, so they update when the source does. Census and poverty files are converted by PlaceCheck and republished on the <Link href="/data/">open data</Link> page.</p>
      </Part>
    </Page>
  );
}

// ---- Data sources ------------------------------------------------------------------------

const SOURCES: { name: string; href: string; publisher: string; used: string; level: string; licence: string; vintage: string }[] = [
  { name: 'Project NOAH hazard maps', href: 'https://huggingface.co/datasets/bettergovph/project-noah-hazard-maps', publisher: 'UP NOAH Center, mirrored by BetterGov.PH', used: 'Flood, landslide, debris flow, storm surge', level: 'Point', licence: 'ODbL', vintage: 'NOAH hazard maps, current release' },
  { name: 'OpenStreetMap (HOT exports)', href: 'https://huggingface.co/datasets/bettergovph/ph-osm-pmtiles', publisher: 'OpenStreetMap contributors, tiled by BetterGov.PH', used: 'Transport, amenities, schools, noise inputs', level: 'Point, 1 km', licence: 'ODbL', vintage: 'Periodic export' },
  { name: 'PSGC boundaries', href: 'https://github.com/faeldon/philippines-json-maps', publisher: 'NAMRIA and PSA via OCHA; faeldon/philippines-json-maps', used: 'Locating the place, directory, areas', level: 'Region to barangay', licence: 'CC BY-IGO', vintage: 'PSGC 3Q 2026' },
  { name: '2020 Census of Population and Housing', href: 'https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020', publisher: 'Philippine Statistics Authority, via HDX', used: 'Barangay and city population, age, sex', level: 'Barangay', licence: 'CC BY', vintage: 'May 2020' },
  { name: 'CrimeWatch open data', href: `${CW}/data/`, publisher: 'BetterGov.PH, from PNP, PSA and SWS', used: 'Regional crime indicators, 2024 city population', level: 'Region; city for population', licence: 'CC BY 4.0', vintage: 'Latest published year' },
  { name: 'Small Area Poverty Estimates', href: 'https://psa.gov.ph/statistics/poverty-sae/stat-tables', publisher: 'Philippine Statistics Authority', used: 'Affluence', level: 'City/municipality', licence: 'PSA terms', vintage: '2018, 2021 and 2023' },
  { name: 'Critical facilities', href: 'https://huggingface.co/datasets/bettergovph/critical-facilities', publisher: 'UP WebGIS, via BetterGov.PH', used: 'Hospitals, rural health units and barangay health stations per city, and the facilities near each address', level: 'Point', licence: 'Being confirmed with BetterGov.PH', vintage: '2026 extract' },
  { name: 'Residential Property Price Index', href: 'https://www.bsp.gov.ph/Media_And_Research/RPPI/RPPI-Report-2026-Q1.pdf', publisher: 'Bangko Sentral ng Pilipinas', used: 'Housing', level: 'Five areas (NCR, Balance GMA, Metro Cebu, Metro Mindanao, other)', licence: 'BSP terms', vintage: 'Q1 2026' },
  { name: 'World Air Quality Index (live)', href: 'https://aqicn.org/api/', publisher: 'World Air Quality Index Project, from government and other monitoring networks', used: 'Air quality right now, when enabled', level: 'Nearest station within 25 km', licence: 'WAQI API terms: live use only, no caching, attribution required', vintage: 'Live' },
  { name: 'ZIP codes (postal codes)', href: 'https://www.geonames.org/postal-codes/', publisher: 'GeoNames, following the PHLPost ZIP code list; matched to PSGC towns by PlaceCheck', used: 'ZIP codes on place pages and in search', level: 'City/municipality; post office area in Metro Manila and a few cities', licence: 'CC BY 4.0', vintage: 'GeoNames postal export, refreshed monthly' },
  { name: 'BIR zonal values', href: 'https://www.bir.gov.ph/zonal-values', publisher: 'Bureau of Internal Revenue (Department Orders per RDO); PSGC codes added in the zonal-values site-build handover', used: 'Zonal values map: land value per m² by province, town, barangay and street', level: 'Street or zone within a barangay; averaged to barangay, town, province', licence: 'BIR terms (public schedules)', vintage: 'Schedule in force per town, 1991 to 2024' },
  { name: 'Philippine Cities Air Quality Index Data', href: 'https://www.kaggle.com/datasets/bwandowando/philippine-cities-air-quality-index-data-2026', publisher: 'OpenWeather Air Pollution API, collected by BwandoWando on Kaggle', used: 'Air quality', level: 'About 140 points, modelled', licence: 'ODbL (© OpenWeather); Kaggle copy CC0', vintage: 'Last 12 complete months' },
];

function Sources() {
  return (
    <Page title="Data sources" lede="Every dataset PlaceCheck reads, who publishes it, and the level it is published at."
      toc={[['list', 'Sources'], ['search', 'Address search and maps']]}>
      <Part id="list" title="Figures on this site come from these sources">
        <TableWrap>
          <table className="w-full min-w-[640px] border-collapse text-[14px]">
            <thead className="border-b border-ed-line"><tr><MonoTh>Source</MonoTh><MonoTh>Used for</MonoTh><MonoTh>Level</MonoTh><MonoTh>Licence</MonoTh><MonoTh>Vintage</MonoTh></tr></thead>
            <tbody>
              {SOURCES.map((s) => (
                <tr key={s.name} className="border-b border-ed-rule align-top">
                  <td className="py-2.5 pr-4"><Ext href={s.href}>{s.name}</Ext><span className="block text-[12px] text-ed-ink-3">{s.publisher}</span></td>
                  <td className="py-2.5 pr-4">{s.used}</td><td className="py-2.5 pr-4">{s.level}</td><td className="py-2.5 pr-4">{s.licence}</td><td className="py-2.5">{s.vintage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Part>
      <Part id="search" title="Address search and maps">
        <p>{googleEnabled ? 'Address suggestions and the report map are provided by Google Maps. ' : ''}Without Google, searches use <Ext href="https://nominatim.org/">Nominatim</Ext> and the map uses <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap</Ext> tiles.</p>
      </Part>
    </Page>
  );
}

// ---- Open data ------------------------------------------------------------------------------

function OpenData() {
  const base = `${location.origin}${DATA_BASE}`;
  return (
    <Page title="Open data" lede="The datasets PlaceCheck converts and hosts, as static JSON you can download or fetch directly."
      toc={[['downloads', 'Downloads'], ['api', 'Static JSON paths'], ['licence', 'Licence and credit']]}>
      <Part id="downloads" title="Downloads">
        <ul>
          <li><a href={`${DATA_BASE}/pop2020/index.json`} download>Census 2020, city and municipal totals</a> (one file, about 130 KB): population, median age and barangay count for 1,642 cities and municipalities.</li>
          <li>Census 2020 by barangay: one file per city or municipality, about 9 MB in all. Open a city in the <Link href="/places/">Places directory</Link> or fetch it by PSGC code, below.</li>
          <li><a href={`${DATA_BASE}/poverty/sae.json`} download>Poverty incidence, 2018 to 2023</a> (one file, about 220 KB): PSA small area estimates for every city and municipality, keyed by current PSGC code.</li>
          <li><a href={`${DATA_BASE}/housing/rppi.json`} download>Property prices, Q1 2026</a> (about 6 KB): BSP median prices and price change for its five areas, and which area each city or municipality belongs to.</li>
          <li><a href={`${DATA_BASE}/postal/zip.json`} download>ZIP codes</a> (about 55 KB): the ZIP codes of 1,632 cities and municipalities keyed by PSGC code, with post office areas for cities that have several. From GeoNames’ copy of the PHLPost list.</li>
          <li><a href={`${DATA_BASE}/zonal/index.json`} download>BIR zonal values, averages</a> (about 280 KB): average, median, lowest and highest zonal value per square metre for every region, province and city or municipality, for residential, commercial, industrial, agricultural and all land. See them on the <Link href="/zonal/">zonal values map</Link>.</li>
          <li>BIR zonal values by town: one file per city or municipality (about 30 MB in all) with every entry of the schedule in force, street by street, matched to barangays by PSGC code, each with its BIR file, worksheet and row.</li>
          <li><a href="https://huggingface.co/datasets/bettergovph/bir-zonal-values">BIR zonal values on Hugging Face</a>: the same entries in force as one Parquet table (735,626 rows), every row extracted from the BIR workbooks including past revisions (1,924,932 rows), and the BIR’s original files as downloaded on 7 December 2026. Published by BetterGov.PH under CC0.</li>
          <li><a href={`${DATA_BASE}/air/aqi.json`} download>Air quality, last 12 months</a> (about 50 KB): for each point OpenWeather’s data samples, its city or municipality, the share of hours at each air quality level, mean PM2.5, PM10, NO₂, O₃, SO₂ and CO, and PM2.5 by month.</li>
        </ul>
      </Part>
      <Part id="api" title="Static JSON paths">
        <p>No key, no rate limit, served as plain files. Codes are 10-digit PSGC (3Q 2026).</p>
        <TableWrap>
          <table className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead className="border-b border-ed-line"><tr><MonoTh>Path</MonoTh><MonoTh>Contents</MonoTh></tr></thead>
            <tbody>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/pop2020/index.json</code></td><td className="py-2.5">{'{ psgc: { name, total, medianAge, barangays } }'}</td></tr>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/pop2020/{'{municityPsgc}'}.json</code></td><td className="py-2.5">City totals and every barangay: total, male, female, ages 0–14, 15–64, 65+, median age. Example: <a href={`${DATA_BASE}/pop2020/0731100000.json`}>Lapu-Lapu</a>.</td></tr>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/poverty/sae.json</code></td><td className="py-2.5">{'{ years, areas: { psgc: { name, est: { year: [incidence, cv, ciLow, ciHigh] } } } }'}, in percent.</td></tr>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/zonal/index.json</code></td><td className="py-2.5">{'{ breaks, regional, national, regions, provinces, towns: { psgc: { s: { res|com|ind|agr|all: [average, median, min, max, entries] }, y } } }'}, in pesos per m²; <code>y</code> is the year of the newest Department Order in force. <code>breaks</code> holds the map’s nationwide colour cuts per level and class, <code>regional</code> the same for towns and barangays within each region.</td></tr>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/zonal/towns/{'{municityPsgc}'}.json</code></td><td className="py-2.5">{'{ src: [{ rdo, do, sheet, workbook, url }], b: { barangayPsgc: { n, s } }, z: [{ b, l, r: [[street, vicinity, class, value, src, row], ...] }] }'}. A zone with an empty <code>b</code> could not be tied to one barangay; <code>x: 1</code> marks one PlaceCheck tied to a barangay because its label names that barangay and no other in the town. Example: <a href={`${DATA_BASE}/zonal/towns/1380300000.json`}>Makati</a>.</td></tr>
              <tr className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code>{base}/postal/zip.json</code></td><td className="py-2.5">{'{ towns: { psgc: [[zip, postOfficeArea], ...] } }'}; the area is empty for a town’s main ZIP code.</td></tr>
            </tbody>
          </table>
        </TableWrap>
      </Part>
      <Part id="licence" title="Licence and credit">
        <p>The air quality file is an adapted database of OpenWeather data and is shared under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>: credit “Air quality data © OpenWeather” and PlaceCheck, and share changes under the same licence.</p>
        <p>Census files are derived from the PSA 2020 Census of Population and Housing as published on HDX under CC BY. Credit the PSA as the source and PlaceCheck for the conversion. Codes were updated to the 2026 PSGC as described in the <Link href="/methodology/">methodology</Link>.</p>
        <p>Zonal values are the BIR’s, from the Department Orders it publishes per Revenue District Office. PlaceCheck keeps the schedule in force for each town, reads the new value from each row and adds averages; the PSGC codes come from the zonal-values site-build handover (PSGC Q2 2024). Where the handover left a row without a town or barangay, PlaceCheck matches it by name only when exactly one fits, and it drops old revisions the handover tied to the wrong town by name alone. Credit the BIR as the source and PlaceCheck for the conversion, and check the BIR file before relying on a value.</p>
        <p>The ZIP code file is derived from the <a href="https://www.geonames.org/postal-codes/">GeoNames</a> postal code export under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>: credit GeoNames and PlaceCheck. It follows PHLPost’s ZIP code list but is not an official PHLPost publication; check with PHLPost for anything that must be exact.</p>
      </Part>
    </Page>
  );
}

// ---- AI assistants (MCP) -----------------------------------------------------------------

const TOOLS: [string, string][] = [
  ['get_area_report', 'Everything for one address or point: schools, amenities and transport within 1 km, hospitals, clinics and health centres within 2 km with the nearest hospital, a noise estimate, the barangay’s 2020 census, city poverty, BSP housing prices, facility counts for the city, air quality over the last 12 months, Project NOAH hazards at the exact point and regional crime.'],
  ['geocode_address', 'Turns an address, landmark or pasted coordinates into map points, with how precisely each one pins the address.'],
  ['search_places', 'Finds regions, provinces, cities, municipalities and barangays by name, or a city by its ZIP code, and returns their PSGC codes. “San Isidro, Nueva Ecija” narrows by province; “Lahug, Cebu City” finds a barangay.'],
  ['get_place_profile', 'Area-wide figures for any PSGC code, from region down to barangay: population and ages, poverty, housing prices, facilities per 10,000 people compared with the province and the country, and regional crime.'],
  ['lookup_zip_code', 'The city or municipality a 4-digit ZIP code belongs to, or every ZIP code of a city or municipality.'],
  ['list_barangays', 'Every barangay in a city or municipality with its 2020 population and median age.'],
  ['list_sources', 'Where each figure comes from, its licence, and what the data can’t tell you.'],
];

const Code = ({ children }: { children: string }) => (
  <pre className="m-0 overflow-x-auto border border-ed-rule bg-ed-paper-2 px-4 py-3 font-mono-ed text-[13px] leading-relaxed text-ed-ink"><code className="!break-normal">{children}</code></pre>
);

function Assistants() {
  const url = `${location.origin}/mcp`;
  return (
    <Page title="Use with AI assistants" lede="Ask Claude, ChatGPT or any assistant that supports MCP what it’s like to live somewhere, and it can answer from PlaceCheck’s open data, with every figure’s source."
      toc={[['connect', 'Connect your assistant'], ['ask', 'What to ask'], ['tools', 'What it can look up'], ['limits', 'Limits and fair use'], ['privacy', 'Privacy'], ['self-host', 'Run your own']]}>
      <Part id="connect" title="Connect your assistant">
        <p>PlaceCheck runs a <Ext href="https://modelcontextprotocol.io">Model Context Protocol</Ext> (MCP) server. It is free, needs no account or key, and only reads data. The server address is:</p>
        <Code>{url}</Code>
        <ul>
          <li><strong>Claude</strong> (web, desktop or mobile): open Settings, then Connectors, choose <em>Add custom connector</em>, name it PlaceCheck and paste the address above.</li>
          <li><strong>Claude Code</strong>: run this in a terminal.</li>
        </ul>
        <Code>{`claude mcp add --transport http placecheck ${url}`}</Code>
        <ul>
          <li><strong>ChatGPT</strong>: in a plan that allows custom connectors, add a connector with the address above.</li>
          <li><strong>Cursor, VS Code and other editors</strong>: add it to the editor’s MCP settings file.</li>
        </ul>
        <Code>{JSON.stringify({ mcpServers: { placecheck: { url } } }, null, 2)}</Code>
        <p>Menu names change between app versions; any client that connects to remote MCP servers over “Streamable HTTP” works. To browse the tools yourself, run <code className="!break-normal whitespace-nowrap">npx @modelcontextprotocol/inspector</code> and connect to the address above.</p>
      </Part>
      <Part id="ask" title="What to ask">
        <ul>
          <li>“We’re thinking of renting near Ayala Center Cebu. What schools and transport are nearby, and does it flood?”</li>
          <li>“Compare Marikina and Pasig for a young family: poverty, house prices and flood risk.”</li>
          <li>“Which barangays in Lapu-Lapu have the most people, and what’s the median age?”</li>
          <li>“Is 14.6507, 121.1029 in a landslide or storm surge area?”</li>
        </ul>
        <p>The assistant decides which tools to call. Answers are only as good as the open data behind them, so ask it to cite the sources and caveats it gets back.</p>
      </Part>
      <Part id="tools" title="What it can look up">
        <TableWrap>
          <table className="w-full min-w-[520px] border-collapse text-[14px]">
            <thead className="border-b border-ed-line"><tr><MonoTh>Tool</MonoTh><MonoTh>What it returns</MonoTh></tr></thead>
            <tbody>
              {TOOLS.map(([name, what]) => (
                <tr key={name} className="border-b border-ed-rule align-top"><td className="py-2.5 pr-4"><code className="!break-normal whitespace-nowrap">{name}</code></td><td className="py-2.5">{what}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p>The figures are the same as on this site: they come from the same code and the same <Link href="/sources/">sources</Link>, with each figure’s year, unit and caveats alongside it.</p>
      </Part>
      <Part id="limits" title="Limits and fair use">
        <ul>
          <li>Crime figures stop at the region, because that is all the PNP publishes as open data.</li>
          <li>OpenStreetMap coverage is thorough in big cities and patchy elsewhere, so a short list can mean unmapped, not absent.</li>
          <li>Address search uses OpenStreetMap’s free Nominatim service, which is shared and rate-limited to about one search a second, and it sometimes picks the wrong place for a landmark name. Coordinates or a full address with the city work best.</li>
          <li>An area report takes one to three seconds. Please don’t script bulk lookups; the <Link href="/data/">open data files</Link> are better for that.</li>
        </ul>
        <p>See the <Link href="/methodology/">methodology</Link> for how each figure is made.</p>
      </Part>
      <Part id="privacy" title="Privacy">
        <p>The server keeps no accounts and doesn’t store what you ask. To place an address on the map it sends the address text to the geocoder (OpenStreetMap Nominatim), as the site does when you search. Your assistant’s provider sees your conversation under its own terms. More on the <Link href="/privacy/">privacy page</Link>.</p>
      </Part>
      <Part id="self-host" title="Run your own">
        <p>The server is open source (MIT), in the <Ext href="https://github.com/iyanski/placecheck#mcp-server">PlaceCheck repository</Ext>. <code className="!break-normal whitespace-nowrap">npm run mcp:dev</code> starts it locally, <code className="!break-normal whitespace-nowrap">npm run mcp:stdio</code> runs it for desktop clients, and <code className="!break-normal whitespace-nowrap">npm run build:vercel</code> builds the site and the server for Vercel.</p>
      </Part>
    </Page>
  );
}

// ---- About, Privacy, Accessibility -----------------------------------------------------------

function About() {
  return (
    <Page title="About PlaceCheck" lede="An independent, open civic-tech project that answers one question: what is it like to live here?"
      toc={[['why', 'Why this exists'], ['independence', 'Independence'], ['rules', 'Editorial rules'], ['corrections', 'Report an error']]}>
      <Part id="why" title="Why this exists">
        <p>Choosing where to live, rent or build in the Philippines means piecing together hazard maps, census tables and word of mouth. PlaceCheck puts the open data for one address on one page and says plainly where data runs out.</p>
      </Part>
      <Part id="independence" title="Independence">
        <p>PlaceCheck is not a government website and has no affiliation with the PSA, PNP, NOAH or any agency.</p>
      </Part>
      <Part id="rules" title="Editorial rules">
        <ul>
          <li>No rankings of “best” or “worst” places, and no safety scores.</li>
          <li>No data about individuals.</li>
          <li>Every number links to its source; estimates are labelled.</li>
        </ul>
      </Part>
      <Part id="corrections" title="Report an error">
        <p>If a figure is wrong, or a place is in the wrong barangay, tell us the address or PSGC code, what you expected and your source. Corrections to upstream data go to the publisher; we fix our own processing.</p>
      </Part>
    </Page>
  );
}

function Privacy() {
  return (
    <Page title="Privacy" lede="PlaceCheck has no accounts, and counts visits with Google Analytics only if you agree. Here is what leaves your browser when you use it."
      toc={[['search', 'What you type'], ['data', 'Loading a report'], ['analytics', 'Visit statistics'], ['links', 'Links you share']]}>
      <Part id="search" title="What you type">
        <p>Address searches are sent to {googleEnabled ? <><strong>Google Maps</strong> (as you type, for suggestions), or to </> : null}<strong>Nominatim</strong>, the OpenStreetMap geocoder, to find coordinates. Their privacy policies apply: <Ext href="https://policies.google.com/privacy">Google</Ext>, <Ext href="https://osmfoundation.org/wiki/Privacy_Policy">OpenStreetMap Foundation</Ext>.</p>
      </Part>
      <Part id="data" title="Loading a report">
        <p>Your browser fetches map tiles and data files directly from their hosts: Hugging Face (hazards, OpenStreetMap), GitHub (boundaries and map label fonts), CrimeWatch, BetterGov.PH (footer logo), {googleEnabled ? 'Google Maps' : 'OpenStreetMap tile servers'}{liveAirEnabled() ? ', the World Air Quality Index Project (the report’s point, rounded to about 1 km, to find the nearest air monitoring station)' : ''} and this site. Each host sees your IP address and the area being loaded, as with any website.</p>
      </Part>
      <Part id="analytics" title="Visit statistics">
        <p>We count visits with <strong>Google Analytics</strong>, loaded through <strong>Google Tag Manager</strong>, but only if you say yes. On your first visit a small bar asks; you can change your answer at any time with <strong>Cookie settings</strong> in the footer. Your choice is kept in your browser, not on a server.</p>
        <p>If you accept, Google Analytics sets cookies to tell repeat visits apart and records which pages you open, your device and browser, and roughly where you are (country and city, from your IP address). If you decline, or haven’t answered yet, Google Tag Manager and Google Analytics are not loaded at all, so nothing is sent to Google for statistics. If you accepted and later decline, we delete the Google Analytics cookies and reload the page without them. There are no ads, so advertising signals are always off.</p>
        <p>The addresses you look up are never part of these statistics: for report pages we send the page type, not the address in the URL. We use the figures only to see which pages people find useful, and don’t sell or share them. Under the Philippine Data Privacy Act of 2012 (Republic Act 10173), your consent is the basis for this processing, and you can withdraw it as easily as you gave it. Google’s <Ext href="https://policies.google.com/privacy">privacy policy</Ext> applies.</p>
      </Part>
      <Part id="links" title="Links you share">
        <p>A report’s address and coordinates are in its URL so it can be bookmarked and shared. Anyone you send the link to sees that address.</p>
      </Part>
    </Page>
  );
}

function Accessibility() {
  return (
    <Page title="Accessibility" lede="PlaceCheck aims to meet WCAG 2.2 level AA."
      toc={[['what', 'What we do'], ['known', 'Known issues'], ['contact', 'Tell us']]}>
      <Part id="what" title="What we do">
        <ul>
          <li>Pages work with a keyboard, including address suggestions (arrow keys, Enter, Escape) and sortable tables.</li>
          <li>Hazard levels use words as well as colour.</li>
          <li>Everything on the report map is also listed in text in the report.</li>
          <li>Layouts reflow to phone width without sideways scrolling; wide tables scroll on their own.</li>
        </ul>
      </Part>
      <Part id="known" title="Known issues">
        <ul>
          <li>The map itself is not screen-reader accessible; use the lists below it.</li>
          <li>Filipino translations are not available yet.</li>
        </ul>
      </Part>
      <Part id="contact" title="Tell us">
        <p>If something blocks you, <Link href="/about/#corrections">report it</Link> with the page and what you were trying to do.</p>
      </Part>
    </Page>
  );
}

export function NotFound() {
  useMeta({ title: t('Page not found'), description: t(DEFAULT_DESCRIPTION), noindex: true });
  return (
    <PageHero title={t('Page not found')} lede={t('That address isn’t part of PlaceCheck.')}>
      <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[15px]"><ArrowLink href="/">{t('Go to the home page')}</ArrowLink><ArrowLink href="/places/">{t('Browse places')}</ArrowLink></p>
    </PageHero>
  );
}

export const TEXT_PAGES: Record<string, ComponentType> = {
  '/methodology/': Methodology,
  '/sources/': Sources,
  '/data/': OpenData,
  '/ai/': Assistants,
  '/about/': About,
  '/privacy/': Privacy,
  '/accessibility/': Accessibility,
};
