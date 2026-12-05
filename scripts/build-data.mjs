#!/usr/bin/env node
// Builds the datasets PlaceCheck hosts itself, as static JSON under public/data. Everything else
// (NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch) is read live from its publisher's
// own files and is deliberately not touched here.
//
//   npm run data              build from the source files in data/raw/ (the census downloads once if missing)
//   npm run data -- census    one dataset: census | poverty | housing | map | places | postal | facilities | air | index
//   add --force               rebuild even when the source is unchanged
//
// Outputs:
//   public/data/pop2020/<municity PSGC>.json   2020 census by barangay (PSA via HDX, CC BY)
//   public/data/pop2020/index.json             city/municipality totals, for directory pages
//   public/data/poverty/sae.json               PSA small area poverty estimates 2018-2023 (city/municipality)
//   public/data/housing/rppi.json              BSP property prices for its five areas, and which area each city is in
//   public/data/map/places.json                population and poverty per province and per city, for the home page map
//   public/data/map/facilities.json            mapped schools, hospitals and amenities per city (OpenStreetMap), for the map
//   public/data/air/aqi.json                   air quality per sampled point, last 12 months (OpenWeather via Kaggle), for area reports
//   public/data/places/index.json              region -> province/district -> city/municipality names and PSGC codes, for place search (MCP server)
//   public/data/postal/zip.json                ZIP codes per city/municipality (GeoNames, CC BY 4.0), for place pages and ZIP search
//   public/data/manifest.json                  provenance: source URL, retrieval time, SHA-256, counts
//
// Each dataset is built into a temporary folder, checked, and only then swapped in, so a failed or
// suspicious run never leaves the site with half-written data.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ExcelJS from 'exceljs';
import { rowReader, groupByMunicity } from './lib/census.mjs';
import { buildPoverty } from './lib/poverty.mjs';
import { buildHousingDoc } from './lib/housing.mjs';
import { hierarchy } from './lib/hierarchy.mjs';
import { buildMapDoc } from './lib/mapdata.mjs';
import { BOUNDARY_BASE } from './lib/hierarchy.mjs';
import { LEVELS, createAccumulator, kaggleSlug, mislabelled, monthsEnding, summarise } from './lib/air.mjs';
import { KINDS, PH_BBOX, Z, breaks, countFacilities, countHealth, locator, tileX, tileY } from './lib/facilities.mjs';
import { CELL_DEG, healthCells } from './lib/health.mjs';
import { matchZips, parseGeonames, postalDoc } from './lib/postal.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = join(ROOT, 'data/raw');
const OUT = join(ROOT, 'public/data');
const MANIFEST = join(OUT, 'manifest.json');
mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const only = args.find((a) => !a.startsWith('--'));

const CENSUS = {
  id: 'census2020',
  title: 'PSA 2020 Census of Population and Housing, via HDX (CC BY)',
  page: 'https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020',
  url: 'https://data.humdata.org/dataset/11530271-63a5-4749-8c11-bc5de0bf6a8f/resource/444f71d1-41f3-474e-a93e-df6cfe8ad642/download/2020-census-total-popn_single-age_malefemale_admin4.xlsx',
  file: 'census2020-bgy-age-sex.xlsx',
  // Sanity bounds: the 2020 census counted 109,035,343 people in about 42,000 barangays.
  expect: { barangays: [40_000, 44_000], files: [1_600, 1_700], population: [105e6, 112e6] },
};

const POVERTY = {
  id: 'poverty_sae',
  title: 'PSA City and Municipal Level Small Area Poverty Estimates, 2018, 2021 and 2023',
  page: 'https://psa.gov.ph/statistics/poverty-sae/stat-tables',
  // About 1,640 cities and municipalities; a handful (new BARMM areas) have no estimate.
  expect: { areas: [1_550, 1_660] },
};

// ---- helpers -------------------------------------------------------------------------------

const readJsonIf = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const readManifest = () => (existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { datasets: {} });
const writeManifest = (m) => writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');
/** True when path already holds exactly this text. Rebuilds that always run use it to report 'unchanged'
 *  and leave the manifest alone, so a scheduled refresh only produces a diff when the data moved. */
const sameAs = (path, text) => existsSync(path) && readFileSync(path, 'utf8') === text;

async function sha256(path) {
  const h = createHash('sha256');
  await pipeline(createReadStream(path), h);
  return h.digest('hex');
}

/** Downloads url to dest unless it is already there, via a .part file so an interrupted download never looks complete. */
async function download(url, dest, headers = {}) {
  if (existsSync(dest)) { console.log(`cached ${dest}`); return false; }
  console.log(`downloading ${url}`);
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, { redirect: 'follow', headers });
    if (res.ok || attempt >= 4 || ![429, 502, 503, 504].includes(res.status)) break;
    const wait = Number(res.headers.get('retry-after')) * 1000 || 15000 * 2 ** attempt;
    console.log(`HTTP ${res.status}; retrying in ${Math.round(wait / 1000)} s`);
    await new Promise((r) => setTimeout(r, wait));
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest + '.part'));
  renameSync(dest + '.part', dest);
  return true;
}

/** Replaces dir with tmp in two renames, keeping the old copy until the new one is in place. */
function swapInto(tmp, dir) {
  const old = `${dir}.old-${Date.now()}`;
  if (existsSync(dir)) renameSync(dir, old);
  renameSync(tmp, dir);
  try { rmSync(old, { recursive: true, force: true }); }
  catch (e) { console.warn(`could not remove the previous copy at ${old} (${e.code}); delete it by hand`); }
}

function check(name, value, [lo, hi]) {
  if (value < lo || value > hi) throw new Error(`${name} = ${value.toLocaleString('en')} is outside the expected ${lo.toLocaleString('en')}–${hi.toLocaleString('en')}; not publishing`);
}

/** Streams the first worksheet as arrays of cell values (row 1 = header). */
async function* sheetRows(path) {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, { sharedStrings: 'cache', worksheets: 'emit' });
  for await (const ws of reader) {
    for await (const row of ws) yield row.values.slice(1); // exceljs rows are 1-indexed
    return;
  }
}

// ---- census ---------------------------------------------------------------------------------

async function buildCensus(manifest) {
  const src = join(RAW, CENSUS.file);
  const url = CENSUS.url;
  const fetched = await download(url, src);
  const hash = await sha256(src);
  const prev = manifest.datasets[CENSUS.id];
  if (prev?.sha256 === hash && !FORCE && existsSync(join(OUT, 'pop2020/index.json'))) {
    console.log('census: source unchanged since the last build; nothing to do (use --force to rebuild)');
    return 'unchanged';
  }

  let read, n = 0;
  const records = [];
  for await (const row of sheetRows(src)) {
    if (!read) { read = rowReader(row.map(String)); continue; }
    const r = read(row);
    if (r) { records.push(r); n++; }
  }
  const docs = groupByMunicity(records, { source: CENSUS.title, sourceUrl: CENSUS.page, year: 2020 });
  const population = [...docs.values()].reduce((s, d) => s + d.totals.total, 0);
  check('barangays', n, CENSUS.expect.barangays);
  check('city/municipality files', docs.size, CENSUS.expect.files);
  check('total population', population, CENSUS.expect.population);

  const dir = join(OUT, 'pop2020');
  const tmp = `${dir}.tmp`;
  if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  for (const [psgc, doc] of docs) writeFileSync(join(tmp, `${psgc}.json`), JSON.stringify(doc));
  writeCensusIndex(tmp);
  swapInto(tmp, dir);

  manifest.datasets[CENSUS.id] = {
    title: CENSUS.title, page: CENSUS.page, url, sha256: hash, bytes: statSync(src).size,
    retrieved: fetched ? new Date().toISOString() : (prev?.retrieved ?? statSync(src).mtime.toISOString()), built: new Date().toISOString(), output: 'pop2020/', barangays: n, files: docs.size, population,
  };
  console.log(`census: ${n.toLocaleString('en')} barangays, ${population.toLocaleString('en')} people -> ${docs.size} files in public/data/pop2020`);
  return 'updated';
}

/** One small file with every city/municipality's totals, so region and province pages need one fetch. */
function writeCensusIndex(dir) {
  const index = {};
  for (const f of readdirSync(dir)) {
    if (!/^\d{10}\.json$/.test(f)) continue;
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    index[d.municity.psgc] = { name: d.municity.name, total: d.totals.total, medianAge: d.totals.medianAge, barangays: Object.keys(d.barangays).length };
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(index));
  console.log(`census index: ${Object.keys(index).length} cities/municipalities`);
}

// ---- poverty --------------------------------------------------------------------------------

async function buildPovertyFile(manifest) {
  // psa.gov.ph sits behind a Cloudflare browser check, so this source can't be fetched by a script.
  // Download the SAE workbooks in a browser and save them in data/raw/ with "sae" or "poverty" in the
  // name. Every such workbook is read; the most recent release wins where they overlap.
  const files = readdirSync(RAW).filter((f) => /sae|poverty/i.test(f) && /\.xlsx$/i.test(f)).sort();
  if (!files.length) {
    console.warn(`poverty: skipped. psa.gov.ph blocks scripted downloads; save the SAE workbooks from ${POVERTY.page} into data/raw/ (names containing "sae" or "poverty") and run again`);
    return 'skipped';
  }
  const census = readJsonIf(join(OUT, 'pop2020/index.json'));
  if (!census) throw new Error('needs the census build first (public/data/pop2020/index.json), to match PSA codes to current PSGC');
  const hashes = await Promise.all(files.map((f) => sha256(join(RAW, f))));
  const hash = createHash('sha256').update(hashes.join('') + JSON.stringify(manifest.datasets[CENSUS.id]?.sha256 ?? '')).digest('hex');
  if (manifest.datasets[POVERTY.id]?.sha256 === hash && !FORCE && existsSync(join(OUT, 'poverty/sae.json'))) {
    console.log('poverty: workbooks unchanged since the last build; nothing to do');
    return 'unchanged';
  }
  const manila = readJsonIf(join(OUT, 'pop2020/1380600000.json'));
  const { doc, unmatched, missing } = await buildPoverty(files.map((f) => join(RAW, f)), ExcelJS, census, manila, {
    source: POVERTY.title, sourceUrl: POVERTY.page,
    note: 'Poverty incidence: share of the population below the official poverty threshold, in percent. est[year] = [incidence, coefficient of variation, 90% CI lower, 90% CI upper]. Highly urbanised cities have 2018 only. Manila is the district estimates weighted by 2020 population.',
  });
  for (const u of unmatched) console.warn(`poverty: row not matched to a current PSGC code: ${u}`);
  if (missing.length) console.log(`poverty: no estimate for ${missing.length} places: ${missing.join(', ')}`);
  const n = Object.keys(doc.areas).length;
  check('poverty areas', n, POVERTY.expect.areas);
  const bad = Object.entries(doc.areas).filter(([, a]) => Object.values(a.est).some(([pi]) => !(pi >= 0 && pi <= 100)));
  if (bad.length) throw new Error(`poverty: incidence outside 0-100 for ${bad.map(([k]) => k).join(', ')}; not publishing`);

  const tmp = join(OUT, 'poverty.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'sae.json'), JSON.stringify(doc));
  swapInto(tmp, join(OUT, 'poverty'));
  manifest.datasets[POVERTY.id] = {
    title: POVERTY.title, page: POVERTY.page, files: files.map((file, i) => ({ file, sha256: hashes[i] })), sha256: hash,
    built: new Date().toISOString(), output: 'poverty/sae.json', areas: n, years: doc.years, missing: missing.length,
  };
  console.log(`poverty: ${n} cities and municipalities, ${doc.years.join(', ')}, from ${files.length} workbook${files.length > 1 ? 's' : ''}`);
  return 'updated';
}

// ---- housing --------------------------------------------------------------------------------

async function buildHousingFile(manifest) {
  // BSP publishes the RPPI as a PDF report only, so the figures are transcribed by hand into
  // data/manual/bsp-rppi.json (tracked in git, with page references). This step checks them and maps
  // every city and municipality to its BSP area.
  const srcPath = join(ROOT, 'data/manual/bsp-rppi.json');
  const census = readJsonIf(join(OUT, 'pop2020/index.json'));
  if (!census) throw new Error('needs the census build first (public/data/pop2020/index.json), to resolve area membership');
  const hash = await sha256(srcPath);
  if (manifest.datasets.bsp_rppi?.sha256 === hash && !FORCE && existsSync(join(OUT, 'housing/rppi.json'))) {
    console.log('housing: unchanged since the last build; nothing to do');
    return 'unchanged';
  }
  const src = JSON.parse(readFileSync(srcPath, 'utf8'));
  for (const [id, a] of Object.entries(src.areas)) {
    for (const k of ['yoy', 'qoq']) if (typeof a[k] !== 'number' || Math.abs(a[k]) > 50) throw new Error(`housing: ${id}.${k} = ${a[k]} looks wrong; not publishing`);
    for (const [k, v] of Object.entries(a.median)) if (!(v > 500_000 && v < 50_000_000)) throw new Error(`housing: ${id} median ${k} = ${v} looks wrong; not publishing`);
  }
  const { doc, problems } = buildHousingDoc(src, census);
  if (problems.length) throw new Error(`housing: area membership problems; not publishing\n  ${problems.join('\n  ')}`);
  const tmp = join(OUT, 'housing.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'rppi.json'), JSON.stringify(doc));
  swapInto(tmp, join(OUT, 'housing'));
  const counts = Object.fromEntries(Object.entries(doc.areas).filter(([, a]) => a.places).map(([id, a]) => [id, a.places]));
  manifest.datasets.bsp_rppi = { title: src.title, page: src.report, quarter: src.quarter, file: 'data/manual/bsp-rppi.json', sha256: hash, built: new Date().toISOString(), output: 'housing/rppi.json', places: counts };
  console.log(`housing: ${src.quarter}, ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')} places; the rest are "other areas"`);
  return 'updated';
}

// ---- map ------------------------------------------------------------------------------------

async function buildMapFile(manifest) {
  // Derived from the census index and the poverty document, grouped by the PSGC hierarchy. Cheap, so
  // it is always rebuilt.
  const census = readJsonIf(join(OUT, 'pop2020/index.json'));
  const poverty = readJsonIf(join(OUT, 'poverty/sae.json'));
  if (!census || !poverty) throw new Error('needs the census and poverty builds first');
  const regions = await hierarchy(RAW, 'map');
  if (!regions.length) throw new Error('no PSGC hierarchy (offline and nothing cached)');
  const { doc, missing } = buildMapDoc(regions, census, poverty, {
    note: 'towns[psgc] = [population 2020, poverty incidence %, year]. provinces[psgc] and national = [population, incidence, year, share of population covered]: the average of town estimates weighted by population, for the latest year covering at least half the population. Not a PSA provincial estimate.',
    sources: [census.source ?? 'PSA 2020 Census of Population and Housing', poverty.source],
  });
  const n = Object.keys(doc.towns).length;
  check('map: towns', n, [1550, 1700]);
  check('map: provinces', Object.keys(doc.provinces).length, [80, 100]);
  check('map: national population', doc.national[0], [105e6, 112e6]);
  if (missing.length > 20) throw new Error(`map: ${missing.length} towns have no census figure; not publishing\n  ${missing.slice(0, 20).join('\n  ')}`);
  const text = JSON.stringify(doc);
  if (!FORCE && manifest.datasets.map && sameAs(join(OUT, 'map/places.json'), text)) {
    console.log('map: same as the published file; nothing to do');
    return 'unchanged';
  }
  const tmp = join(OUT, 'map.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'places.json'), text);
  swapInto(tmp, join(OUT, 'map'));
  manifest.datasets.map = { built: new Date().toISOString(), output: 'map/places.json', from: ['census2020', 'poverty_sae'], towns: n, provinces: Object.keys(doc.provinces).length };
  console.log(`map: ${Object.keys(doc.provinces).length} provinces/districts, ${n} towns${missing.length ? `; no census figure for ${missing.join(', ')}` : ''}`);
  return 'updated';
}

// ---- places ---------------------------------------------------------------------------------

async function buildPlacesFile(manifest) {
  // The PSGC hierarchy the boundary files use, as one small file, so place search needs no boundary fetches.
  const regions = await hierarchy(RAW, 'places');
  if (!regions.length) throw new Error('no PSGC hierarchy (offline and nothing cached)');
  const provinces = regions.flatMap((r) => r.children ?? []);
  const towns = provinces.flatMap((p) => p.children ?? []);
  check('places: regions', regions.length, [17, 19]);
  check('places: provinces/districts', provinces.length, [80, 100]);
  check('places: towns', towns.length, [1550, 1700]);
  const text = JSON.stringify({ source: 'PSGC boundaries: NAMRIA and PSA via OCHA, faeldon/philippines-json-maps', sourceUrl: 'https://github.com/faeldon/philippines-json-maps', regions });
  if (!FORCE && manifest.datasets.places && sameAs(join(OUT, 'places/index.json'), text)) {
    console.log('places: same as the published file; nothing to do');
    return 'unchanged';
  }
  const tmp = join(OUT, 'places.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'index.json'), text);
  swapInto(tmp, join(OUT, 'places'));
  manifest.datasets.places = { built: new Date().toISOString(), output: 'places/index.json', page: 'https://github.com/faeldon/philippines-json-maps', regions: regions.length, provinces: provinces.length, towns: towns.length };
  console.log(`places: ${regions.length} regions, ${provinces.length} provinces/districts, ${towns.length} towns`);
  return 'updated';
}

// ---- postal codes ---------------------------------------------------------------------------

const POSTAL = {
  title: 'Philippine ZIP codes from the GeoNames postal code dump (CC BY 4.0), which follows the PHLPost ZIP code list',
  page: 'https://download.geonames.org/export/zip/',
  url: 'https://download.geonames.org/export/zip/PH.zip',
  file: 'geonames-postal-PH.zip',
  overrides: join(ROOT, 'data/manual/postal-overrides.json'),
  // About 2,300 rows: some 2,000 geographic ZIPs plus a few hundred institutional ones (no province).
  expect: { rows: [2_000, 2_800], towns: [1_550, 1_700], unmatched: [0, 40] },
};

async function buildPostalFile(manifest) {
  const zipPath = join(RAW, POSTAL.file);
  // GeoNames updates the file in place, so fetch it fresh on a forced run.
  if (FORCE) rmSync(zipPath, { force: true });
  await download(POSTAL.url, zipPath);
  const { unzipSync, strFromU8 } = await import('fflate');
  const entry = unzipSync(readFileSync(zipPath), { filter: (f) => f.name === 'PH.txt' })['PH.txt'];
  if (!entry) throw new Error(`no PH.txt in ${POSTAL.file}`);
  const rows = parseGeonames(strFromU8(entry));
  check('postal: rows', rows.length, POSTAL.expect.rows);
  const regions = await hierarchy(RAW, 'postal');
  if (!regions.length) throw new Error('no PSGC hierarchy (offline and nothing cached)');
  const overrides = Object.fromEntries(Object.entries(JSON.parse(readFileSync(POSTAL.overrides, 'utf8')).zips).map(([zip, o]) => [zip, o.psgc]));
  const locate = locator(await municityAreas(regions));
  const { matched, skipped, unmatched } = matchZips(rows, regions, locate, overrides);
  const doc = postalDoc(matched, {
    source: 'GeoNames postal codes (CC BY 4.0), following the PHLPost ZIP code list',
    sourceUrl: POSTAL.page,
    licence: 'CC BY 4.0, © GeoNames (geonames.org)',
    note: 'towns[psgc] = [[zip, area], ...]. area names the post office area for cities with several ZIP codes, and is empty for the ZIP of the town itself. Matched to PSGC by PlaceCheck: by name, then by where GeoNames puts the point, with hand-checked fixes in data/manual/postal-overrides.json. Institutional ZIP codes (camps, agencies, PO boxes) are left out.',
  });
  const nTowns = Object.keys(doc.towns).length;
  check('postal: towns with a ZIP code', nTowns, POSTAL.expect.towns);
  check('postal: rows not matched to a town', unmatched.length, POSTAL.expect.unmatched);
  const text = JSON.stringify(doc);
  const sha = await sha256(zipPath);
  if (!FORCE && manifest.datasets.postal && sameAs(join(OUT, 'postal/zip.json'), text)) {
    console.log('postal: same as the published file; nothing to do');
    return 'unchanged';
  }
  const tmp = join(OUT, 'postal.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'zip.json'), text);
  swapInto(tmp, join(OUT, 'postal'));
  const how = {};
  for (const m of matched) how[m.how] = (how[m.how] ?? 0) + 1;
  manifest.datasets.postal = {
    title: POSTAL.title, page: POSTAL.page, url: POSTAL.url, licence: 'CC BY 4.0', sha256: sha, built: new Date().toISOString(), output: 'postal/zip.json',
    rows: rows.length, matched: matched.length, matchedBy: how, institutional: skipped.length, towns: nTowns,
    unmatched: unmatched.map((r) => `${r.zip} ${r.place} (${r.province})`),
  };
  console.log(`postal: ${matched.length} ZIP rows in ${nTowns} towns (${Object.entries(how).map(([k, v]) => `${v} by ${k}`).join(', ')}); ${skipped.length} institutional left out`);
  if (unmatched.length) console.log(`postal: ${unmatched.length} rows matched no town:\n  ${unmatched.map((r) => `${r.zip} ${r.place} (${r.province})`).join('\n  ')}`);
  return 'updated';
}

/** Every city/municipality boundary, medium resolution (the same files the directory uses). */
async function municityAreas(regions) {
  const { feature } = await import('topojson-client');
  const provs = regions.flatMap((r) => r.children);
  const areas = [];
  let k = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (k < provs.length) {
      const p = provs[k++];
      const url = `${BOUNDARY_BASE}/provdists/medres/municities-provdist-${Number(p.psgc)}.topo.0.01.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const topo = await res.json();
      const fc = feature(topo, Object.values(topo.objects)[0]);
      for (const f of fc.features) areas.push({ psgc: String(f.properties.adm3_psgc).padStart(10, '0'), geometry: f.geometry });
    }
  }));
  return areas;
}

// ---- facilities -----------------------------------------------------------------------------

const OSM_TILES = 'https://huggingface.co/datasets/bettergovph/ph-osm-pmtiles/resolve/main/ph_osm.pmtiles';
const HEALTH = { page: 'https://huggingface.co/datasets/bettergovph/critical-facilities', url: 'https://huggingface.co/datasets/bettergovph/critical-facilities/resolve/main/facilities.json', file: 'critical-facilities.json' };
const FACILITY_LAYERS = ['education_facilities', 'health_facilities', 'financial_services', 'points_of_interest'];

async function buildFacilitiesFile(manifest) {
  // Downloads BetterGov's OpenStreetMap archive once into data/raw (one request: thousands of tile
  // range requests get rate-limited by Hugging Face), then reads every z12 tile over the Philippines
  // from disk and counts places per city/municipality. Not run by default. Run with:
  //   npm run data -- facilities            (add --force to download a fresh copy of the archive)
  const { PMTiles } = await import('pmtiles');
  const { VectorTile } = await import('@mapbox/vector-tile');
  const { PbfReader } = await import('pbf');
  const census = readJsonIf(join(OUT, 'pop2020/index.json'));
  const places = readJsonIf(join(OUT, 'map/places.json'));
  if (!census || !places) throw new Error('needs the census and map builds first');
  const regions = await hierarchy(RAW, 'facilities');
  if (!regions.length) throw new Error('no PSGC hierarchy (offline and nothing cached)');

  const areas = await municityAreas(regions);
  console.log(`facilities: ${areas.length} city/municipality boundaries loaded; reading OSM tiles…`);
  const locate = locator(areas);

  const local = join(RAW, 'ph_osm.pmtiles');
  if (FORCE && existsSync(local)) renameSync(local, local + '.old');
  // A Hugging Face login (HF_TOKEN, or the token `hf auth login` saves) raises the rate limit. It is
  // sent to huggingface.co only; fetch drops it on the redirect to the file CDN.
  const tokenFile = join(process.env.HF_HOME ?? join(homedir(), '.cache/huggingface'), 'token');
  const token = process.env.HF_TOKEN || (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '');
  const auth = token ? { Authorization: `Bearer ${token}` } : {};
  await download(OSM_TILES, local, auth);
  const healthPath = join(RAW, HEALTH.file);
  if (FORCE && existsSync(healthPath)) renameSync(healthPath, healthPath + '.old');
  await download(HEALTH.url, healthPath, auth);
  console.log(`facilities: archive is ${(statSync(local).size / 1e6).toFixed(0)} MB`);
  const fd = openSync(local, 'r');
  const archive = new PMTiles({
    getKey: () => local,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      readSync(fd, buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    },
  });
  const header = await archive.getHeader();
  const [w, s, e, nn] = PH_BBOX;
  const coords = [];
  for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(nn); y <= tileY(s); y++) coords.push([x, y]);
  let read = 0, empty = 0, done = 0;
  async function* tiles() {
    const queue = coords.slice();
    const CONC = 8;
    const pending = new Map();
    const start = ([x, y]) => {
      const key = `${x},${y}`;
      pending.set(key, archive.getZxy(Z, x, y).then((r) => ({ key, x, y, r })).catch((err) => ({ key, x, y, err })));
    };
    while (queue.length || pending.size) {
      while (queue.length && pending.size < CONC) start(queue.shift());
      const { key, x, y, r, err } = await Promise.race(pending.values());
      pending.delete(key);
      if (++done % 2000 === 0) console.log(`facilities: ${done.toLocaleString('en')} of ${coords.length.toLocaleString('en')} tiles checked`);
      if (err) throw new Error(`tile ${Z}/${x}/${y}: ${err.message}`);
      if (!r) { empty++; continue; }
      read++;
      const vt = new VectorTile(new PbfReader(new Uint8Array(r.data)));
      const layers = {};
      for (const name of FACILITY_LAYERS) {
        const layer = vt.layers[name];
        if (!layer) continue;
        layers[name] = Array.from({ length: layer.length }, (_, i) => {
          const f = layer.feature(i);
          return { id: f.id, tags: f.properties, rings: f.loadGeometry(), extent: f.extent };
        });
      }
      yield { x, y, layers };
    }
  }
  const { counts, outside, seen } = await countFacilities(tiles(), locate);
  const healthRecords = JSON.parse(readFileSync(healthPath, 'utf8'));
  const healthOutside = countHealth(Array.isArray(healthRecords) ? healthRecords : healthRecords.features ?? [], locate, counts);

  const towns = {}, provinces = {};
  const rate = (c, pop) => (pop ? Math.round((c / pop) * 1e4 * 100) / 100 : null);
  for (const r of regions) for (const p of r.children) {
    const sum = KINDS.map(() => 0);
    let pop = 0;
    for (const m of p.children) {
      const c = counts[m.psgc] ?? KINDS.map(() => 0);
      const tp = places.towns[m.psgc]?.[0] ?? null;
      towns[m.psgc] = c;
      if (tp) { pop += tp; c.forEach((v, i) => (sum[i] += v)); }
    }
    provinces[p.psgc] = sum;
  }
  const total = KINDS.map((_, i) => Object.values(towns).reduce((t, c) => t + c[i], 0));
  check('facilities: schools', total[0], [5000, 200000]);
  check('facilities: health facilities', total[1], [10000, 60000]);
  check('facilities: hospitals', total[3], [500, 5000]);
  check('facilities: amenities', total[2], [2000, 300000]);
  const scale = Object.fromEntries(KINDS.map((kind, i) => [kind, breaks(Object.entries(towns).map(([c, v]) => rate(v[i], places.towns[c]?.[0])).filter((x) => x != null))]));
  const doc = {
    source: 'Schools and amenities: OpenStreetMap contributors (ODbL), via BetterGov.PH ph-osm-pmtiles (HOT exports). Health facilities: UP WebGIS critical facilities, via BetterGov.PH critical-facilities',
    sourceUrl: 'https://huggingface.co/datasets/bettergovph/ph-osm-pmtiles',
    healthSourceUrl: HEALTH.page,
    retrieved: new Date().toISOString(),
    note: 'Places per city/municipality and province: [schools, health facilities, amenities, hospitals]. Schools and amenities (markets, supermarkets, malls, banks, pharmacies, police and fire stations) are what is mapped in OpenStreetMap, thorough in cities and patchy in rural areas. Health facilities are hospitals, rural health units and barangay health stations from UP WebGIS; hospitals are those named hospital, medical center or infirmary. breaks are per 10,000 people (2020 census).',
    kinds: KINDS, breaks: scale, totals: total, towns, provinces,
  };
  // Every run rereads the whole archive, so compare against the published file, ignoring its date.
  const published = readJsonIf(join(OUT, 'map/facilities.json'));
  if (!FORCE && published && JSON.stringify({ ...published, retrieved: null }) === JSON.stringify({ ...doc, retrieved: null })) {
    console.log('facilities: counts are the same as the published file; nothing to do');
    return 'unchanged';
  }
  const tmp = join(OUT, 'map-fac.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'facilities.json'), JSON.stringify(doc));
  // Swap only this file: map/ also holds places.json.
  renameSync(join(tmp, 'facilities.json'), join(OUT, 'map/facilities.json'));
  rmSync(tmp, { recursive: true, force: true });
  manifest.datasets.osm_facilities = { title: doc.source, page: doc.sourceUrl, archive: OSM_TILES, built: doc.retrieved, output: 'map/facilities.json', tiles: { checked: coords.length, read, empty, maxZoom: header.maxZoom }, totals: Object.fromEntries(KINDS.map((k2, i) => [k2, total[i]])), unassigned: outside, objects: seen, health: { page: HEALTH.page, file: `data/raw/${HEALTH.file}`, sha256: await sha256(healthPath), records: healthRecords.length ?? null, unassigned: healthOutside } };
  console.log(`facilities: ${read} tiles with data; ${total[0].toLocaleString('en')} schools, ${total[1].toLocaleString('en')} health facilities (${total[3].toLocaleString('en')} hospitals), ${total[2].toLocaleString('en')} amenities; ${outside + healthOutside} outside every boundary`);
  console.log(`facilities: class breaks per 10,000 people: ${KINDS.map((k2) => `${k2} ${JSON.stringify(scale[k2])}`).join(', ')}`);
  return 'updated';
}

// ---- health facilities near a point --------------------------------------------------------

async function buildHealthFile(manifest) {
  // The report's Hospitals and clinics section reads these cells around its point. Part of the default
  // run (the 9 MB source is downloaded once and rebuilt only when it changes). Alone:
  //   npm run data -- health            (add --force to download a fresh copy of the source)
  // The source's licence is still being confirmed with BetterGov.PH, so these files are not listed
  // as an Open data download.
  const raw = join(RAW, HEALTH.file);
  if (FORCE && existsSync(raw)) renameSync(raw, raw + '.old');
  await download(HEALTH.url, raw);
  const sha = await sha256(raw);
  const prev = manifest.datasets.health_points;
  if (prev?.sha256 === sha && !FORCE && existsSync(join(OUT, 'health/index.json'))) {
    console.log('health: source unchanged since the last build; nothing to do (use --force to rebuild)');
    return 'unchanged';
  }
  const records = JSON.parse(readFileSync(raw, 'utf8'));
  const { cells, kept, skipped } = healthCells(Array.isArray(records) ? records : records.features ?? []);
  // About 20,000 hospitals, rural health units and barangay health stations.
  check('health: facilities', kept, [10_000, 60_000]);
  const keys = Object.keys(cells).sort();
  const built = new Date().toISOString();
  const tmp = join(OUT, 'health.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(join(tmp, 'cells'), { recursive: true });
  for (const k of keys) writeFileSync(join(tmp, 'cells', `${k}.json`), JSON.stringify(cells[k]));
  writeFileSync(join(tmp, 'index.json'), JSON.stringify({
    source: 'UP WebGIS critical facilities, via BetterGov.PH critical-facilities',
    sourceUrl: HEALTH.page,
    built,
    cellDeg: CELL_DEG,
    note: 'Health facilities (hospitals, rural health units, barangay health stations) as [name, lon, lat], in cells/{x}_{y}.json where x = floor(lon / cellDeg) and y = floor(lat / cellDeg). Licence being confirmed with BetterGov.PH.',
    cells: keys,
  }));
  swapInto(tmp, join(OUT, 'health'));
  manifest.datasets.health_points = { title: 'UP WebGIS critical facilities (health), via BetterGov.PH', page: HEALTH.page, file: `data/raw/${HEALTH.file}`, sha256: sha, built, output: 'health/', cells: keys.length, facilities: kept, skipped };
  console.log(`health: ${kept.toLocaleString('en')} facilities in ${keys.length} cells (${skipped} duplicates or unusable records skipped)`);
  return 'updated';
}

// ---- air quality ----------------------------------------------------------------------------

const AIR = {
  owner: 'bwandowando',
  page: (year) => `https://www.kaggle.com/datasets/bwandowando/${kaggleSlug(year)}`,
  api: 'https://www.kaggle.com/api/v1',
  upstream: 'https://openweathermap.org/api/air-pollution',
  // About 140 points are listed; fewer than this means the dataset changed shape.
  expect: { points: [100, 200], pm25: [2, 60] },
};

/**
 * Optional Kaggle credentials. Public datasets download without any, but a token avoids anonymous
 * rate limits: KAGGLE_API_TOKEN (new-style token, sent as a bearer token), or KAGGLE_USERNAME and
 * KAGGLE_KEY, or the kaggle.json that `kaggle` saves in ~/.kaggle (or $KAGGLE_CONFIG_DIR).
 * Sent to www.kaggle.com only; fetch drops it on the redirect to the storage bucket.
 */
function kaggleAuth() {
  if (process.env.KAGGLE_API_TOKEN) return { Authorization: `Bearer ${process.env.KAGGLE_API_TOKEN}` };
  let { KAGGLE_USERNAME: user, KAGGLE_KEY: key } = process.env;
  const file = join(process.env.KAGGLE_CONFIG_DIR ?? join(homedir(), '.kaggle'), 'kaggle.json');
  if (!(user && key) && existsSync(file)) ({ username: user, key } = JSON.parse(readFileSync(file, 'utf8')));
  return user && key ? { Authorization: `Basic ${Buffer.from(`${user}:${key}`).toString('base64')}` } : {};
}

/** Every file in one year's dataset: [{ name: 'YYYYMM/Cities.csv/Cities.csv', totalBytes }]. [] if there is no such dataset yet. */
async function kaggleFiles(year, headers) {
  const files = [];
  let token = '';
  for (let page = 0; page < 20; page++) {
    const url = `${AIR.api}/datasets/list/${AIR.owner}/${kaggleSlug(year)}${token ? `?pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = await fetch(url, { headers });
    if (res.status === 404) return files;
    if (!res.ok) throw new Error(`HTTP ${res.status} listing ${kaggleSlug(year)}${res.status === 401 || res.status === 403 ? ' (check KAGGLE_USERNAME/KAGGLE_KEY, or unset them)' : ''}`);
    const j = await res.json();
    files.push(...(j.datasetFiles ?? []));
    if (!j.hasNextPageToken) break;
    token = j.nextPageToken;
  }
  return files;
}

async function buildAirFile(manifest) {
  // Downloads each month's two CSVs into data/raw/air/YYYYMM/ (about 9 MB a month), keeping copies
  // that already match Kaggle's file size, then summarises the twelve latest complete months. Runs
  // offline from the cached files when Kaggle can't be reached. Files from `kaggle datasets download`
  // work too: put each month's Cities.csv and YYYYMM_CombinedData.csv in data/raw/air/YYYYMM/.
  const dir = join(RAW, 'air');
  mkdirSync(dir, { recursive: true });
  const headers = kaggleAuth();
  const nowMonth = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7); // Philippine time
  const thisYear = Number(nowMonth.slice(0, 4));
  let fetched = 0, online = true;
  const years = new Set();
  try {
    for (const year of [thisYear - 1, thisYear]) {
      const files = await kaggleFiles(year, headers);
      if (files.length) years.add(year);
      for (const f of files) {
        const m = /^(\d{6})\/(Cities\.csv|\d{6}_CombinedData\.csv)\//.exec(f.name);
        if (!m || m[1] >= nowMonth.replace('-', '')) continue; // the month in progress isn't used
        const dest = join(dir, m[1], m[2] === 'Cities.csv' ? 'Cities.csv' : `${m[1]}_CombinedData.csv`);
        if (existsSync(dest) && statSync(dest).size === f.totalBytes && !FORCE) continue;
        mkdirSync(join(dir, m[1]), { recursive: true });
        if (existsSync(dest)) rmSync(dest);
        await download(`${AIR.api}/datasets/download/${AIR.owner}/${kaggleSlug(year)}/${encodeURIComponent(f.name)}`, dest, headers);
        fetched++;
      }
    }
  } catch (e) {
    online = false;
    console.warn(`air: Kaggle unavailable (${e.message}); using the files already in data/raw/air`);
  }

  // Month folders with both files, oldest first. The month still in progress is not used.
  const folders = readdirSync(dir).filter((d) => /^\d{6}$/.test(d)
    && existsSync(join(dir, d, 'Cities.csv')) && existsSync(join(dir, d, `${d}_CombinedData.csv`))).sort();
  const complete = folders.filter((d) => `${d.slice(0, 4)}-${d.slice(4)}` < nowMonth);
  if (!complete.length) throw new Error(`no monthly files in data/raw/air${online ? '' : ' and Kaggle is unreachable'}`);
  const last = complete.at(-1);
  const months = monthsEnding(`${last.slice(0, 4)}-${last.slice(4)}`);
  const missing = months.filter((m) => !folders.includes(m.replace('-', '')));
  if (missing.length > 2) throw new Error(`air: no files for ${missing.join(', ')}; not publishing`);

  const hash = createHash('sha256');
  const acc = createAccumulator();
  // The month before the window too: its file can hold the first hour of the window.
  const use = folders.filter((d) => { const m = `${d.slice(0, 4)}-${d.slice(4)}`; return m >= monthsEnding(months[0], 2)[0] && m <= months.at(-1); });
  for (const d of use) {
    const cities = readFileSync(join(dir, d, 'Cities.csv'), 'utf8');
    const combined = readFileSync(join(dir, d, `${d}_CombinedData.csv`), 'utf8');
    hash.update(cities).update(combined);
    const rows = acc.add(`${d.slice(0, 4)}-${d.slice(4)}`, cities, combined);
    console.log(`air: ${d}: ${rows.toLocaleString('en')} hourly readings`);
  }
  const sha = hash.digest('hex');
  const prev = manifest.datasets.air_quality;
  if (prev?.sha256 === sha && !FORCE && existsSync(join(OUT, 'air/aqi.json'))) {
    console.log('air: source unchanged since the last build; nothing to do (use --force to rebuild)');
    return 'unchanged';
  }

  const regions = await hierarchy(RAW, 'air');
  if (!regions.length) throw new Error('no PSGC hierarchy (offline and nothing cached)');
  const names = new Map(regions.flatMap((r) => r.children.flatMap((p) => p.children.map((m) => [m.psgc, m.name]))));
  const locate = locator(await municityAreas(regions));
  const { points, problems, possibleHours } = summarise(acc, months, { locate, townName: (c) => names.get(c) ?? null });
  check('air: points', points.length, AIR.expect.points);
  const avg = points.reduce((s, p) => s + p.pm2_5, 0) / points.length;
  check('air: average PM2.5 across points', Math.round(avg), AIR.expect.pm25);
  for (const p of points) {
    const total = p.levels.reduce((s, v) => s + v, 0);
    if (Math.abs(total - 100) > 1) throw new Error(`air: ${p.label} index shares add up to ${total}; not publishing`);
  }
  const relabelled = points.filter((p) => mislabelled(p.label, p.town)).map((p) => `${p.label} -> ${p.town ?? 'outside boundaries'}`);
  const unplaced = points.filter((p) => !p.psgc).length;
  if (unplaced > 5) throw new Error(`air: ${unplaced} points fall outside every boundary; not publishing`);

  const latestYear = Math.max(...years, Number(months.at(-1).slice(0, 4)));
  const doc = {
    source: 'BwandoWando, Philippine Cities Air Quality Index Data (Kaggle), from the OpenWeather Air Pollution API',
    sourceUrl: AIR.page(latestYear),
    upstreamUrl: AIR.upstream,
    licence: 'Air pollution data © OpenWeather, ODbL. The Kaggle copy is published as CC0.',
    retrieved: new Date().toISOString(),
    months,
    possibleHours,
    levels: LEVELS,
    note: 'One entry per point the dataset samples, placed in the city/municipality its coordinates fall in (psgc, town); label is the dataset\'s own name for it, which is sometimes a same-named place elsewhere. Figures are OpenWeather\'s modelled hourly air quality, not ground monitor readings; the model is coarse (tens of km), so nearby points often match. approximate = the point is just outside every simplified boundary and was given the nearest town. levels = share of hours (%) at each OpenWeather index level 1-5 (Good, Fair, Moderate, Poor, Very poor). pm2_5, pm10, no2, o3, so2, co = mean concentration in µg/m³ over the months. monthly = mean PM2.5 per month.',
    points,
  };
  const tmp = join(OUT, 'air.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'aqi.json'), JSON.stringify(doc));
  swapInto(tmp, join(OUT, 'air'));
  manifest.datasets.air_quality = {
    title: doc.source, page: doc.sourceUrl, upstream: AIR.upstream, licence: doc.licence, sha256: sha,
    retrieved: fetched ? doc.retrieved : (prev?.retrieved ?? doc.retrieved), built: doc.retrieved, output: 'air/aqi.json',
    months: [months[0], months.at(-1)], points: points.length, relabelled, problems: [...acc.problems, ...problems],
  };
  console.log(`air: ${points.length} points, ${months[0]} to ${months.at(-1)}, average PM2.5 ${avg.toFixed(1)} µg/m³${fetched ? `; ${fetched} files downloaded` : ''}`);
  if (relabelled.length) console.log(`air: ${relabelled.length} points sit in a different place from their name (shown under the place they are in):\n  ${relabelled.join('\n  ')}`);
  for (const p of [...acc.problems, ...problems]) console.warn(`air: ${p}`);
  return 'updated';
}

// ---- main -----------------------------------------------------------------------------------

const manifest = readManifest();
const results = {};
let failed = false;
const run = async (name, fn) => {
  try { results[name] = await fn(manifest); }
  catch (e) { failed = true; results[name] = 'failed'; console.error(`${name}: ${e.message}`); }
};

if (only === 'index') { writeCensusIndex(join(OUT, 'pop2020')); process.exit(0); }
if (!only || only === 'census') await run('census', buildCensus);
if (!only || only === 'poverty') await run('poverty', buildPovertyFile);
if (!only || only === 'housing') await run('housing', buildHousingFile);
if (!only || only === 'map') await run('map', buildMapFile);
if (!only || only === 'places') await run('places', buildPlacesFile);
if (!only || only === 'postal') await run('postal', buildPostalFile);
if (only === 'facilities') await run('facilities', buildFacilitiesFile);
if (only === 'air') await run('air', buildAirFile);
if (!only || only === 'health') await run('health', buildHealthFile);

if (Object.values(results).includes('updated')) {
  manifest.generated = new Date().toISOString();
  writeManifest(manifest);
}
console.log(`\nsummary: ${Object.entries(results).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('not touched (read live from their publishers): NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch');
process.exit(failed ? 1 : 0);
