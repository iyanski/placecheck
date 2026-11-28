#!/usr/bin/env node
// Builds the datasets PlaceCheck hosts itself, as static JSON under public/data. Everything else
// (NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch) is read live from its publisher's
// own files and is deliberately not touched here.
//
//   npm run data              build from cached downloads in data/raw/ (download only if missing)
//   npm run data:refresh      re-download every source, rebuild only what changed
//   npm run data -- census    one dataset: census | poverty | index
//   add --force               rebuild even when the source is unchanged
//
// Outputs:
//   public/data/pop2020/<municity PSGC>.json   2020 census by barangay (PSA via HDX, CC BY)
//   public/data/pop2020/index.json             city/municipality totals, for directory pages
//   public/data/poverty/sae.json               PSA small area poverty estimates (city/municipality)
//   public/data/manifest.json                  provenance: source URL, retrieval time, SHA-256, counts
//
// Each dataset is built into a temporary folder, checked, and only then swapped in, so a failed or
// suspicious run never leaves the site with half-written data.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ExcelJS from 'exceljs';
import { rowReader, groupByMunicity } from './lib/census.mjs';
import { buildPoverty } from './lib/poverty.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = join(ROOT, 'data/raw');
const OUT = join(ROOT, 'public/data');
const MANIFEST = join(OUT, 'manifest.json');
mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const REFRESH = args.includes('--refresh');
const FORCE = args.includes('--force');
const only = args.find((a) => !a.startsWith('--'));

const CENSUS = {
  id: 'census2020',
  title: 'PSA 2020 Census of Population and Housing, via HDX (CC BY)',
  page: 'https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020',
  // HDX CKAN API: look the resource up by name so a re-upload under a new resource ID is still found.
  api: 'https://data.humdata.org/api/3/action/package_show?id=popn-single-year-age-sex-and-barangay-census-2020',
  match: /admin4.*\.xlsx$|single.?age.*admin4/i,
  fallback: 'https://data.humdata.org/dataset/11530271-63a5-4749-8c11-bc5de0bf6a8f/resource/444f71d1-41f3-474e-a93e-df6cfe8ad642/download/2020-census-total-popn_single-age_malefemale_admin4.xlsx',
  file: 'census2020-bgy-age-sex.xlsx',
  // Sanity bounds: the 2020 census counted 109,035,343 people in about 42,000 barangays.
  expect: { barangays: [40_000, 44_000], files: [1_600, 1_700], population: [105e6, 112e6] },
};

const POVERTY = {
  id: 'poverty_sae',
  title: 'PSA Small Area Poverty Estimates, 2018 and 2021',
  page: 'https://psa.gov.ph/statistics/poverty-sae/stat-tables',
};

// ---- helpers -------------------------------------------------------------------------------

const readManifest = () => (existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { datasets: {} });
const writeManifest = (m) => writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');

async function sha256(path) {
  const h = createHash('sha256');
  await pipeline(createReadStream(path), h);
  return h.digest('hex');
}

async function resolveCensusUrl() {
  try {
    const res = await fetch(CENSUS.api);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { result } = await res.json();
    const hit = result.resources.find((r) => CENSUS.match.test(r.name ?? '') || CENSUS.match.test(r.url ?? ''));
    if (hit?.url) return { url: hit.url, sourceUpdated: hit.last_modified ?? result.metadata_modified };
    console.warn('census: HDX listing has no admin4 XLSX; using the known resource URL');
  } catch (e) {
    console.warn(`census: HDX API unavailable (${e.message}); using the known resource URL`);
  }
  return { url: CENSUS.fallback };
}

/** Downloads url to dest. With refresh, always fetches to a .part file and replaces dest. */
async function download(url, dest, refresh) {
  if (existsSync(dest) && !refresh) { console.log(`cached ${dest}`); return false; }
  console.log(`downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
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
  const { url, sourceUpdated } = REFRESH ? await resolveCensusUrl() : { url: CENSUS.fallback };
  const fetched = await download(url, src, REFRESH);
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
    title: CENSUS.title, page: CENSUS.page, url, sourceUpdated, sha256: hash, bytes: statSync(src).size,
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
  // Download the SAE tables in a browser and save them in data/raw/ with "sae" or "poverty" in the name.
  const candidates = readdirSync(RAW).filter((f) => /sae|poverty/i.test(f) && /\.xlsx?$/i.test(f));
  if (!candidates.length) {
    console.warn(`poverty: skipped. psa.gov.ph blocks scripted downloads; save the SAE spreadsheet from ${POVERTY.page} into data/raw/ (name containing "sae" or "poverty") and run again`);
    return 'skipped';
  }
  const src = join(RAW, candidates.sort((a, b) => statSync(join(RAW, b)).mtimeMs - statSync(join(RAW, a)).mtimeMs)[0]);
  const hash = await sha256(src);
  if (manifest.datasets[POVERTY.id]?.sha256 === hash && !FORCE && existsSync(join(OUT, 'poverty/sae.json'))) {
    console.log('poverty: spreadsheet unchanged since the last build; nothing to do');
    return 'unchanged';
  }
  const doc = await buildPoverty(src, ExcelJS);
  const tmp = join(OUT, 'poverty.tmp');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, 'sae.json'), JSON.stringify(doc));
  swapInto(tmp, join(OUT, 'poverty'));
  manifest.datasets[POVERTY.id] = { title: POVERTY.title, page: POVERTY.page, file: src.split('/').pop(), sha256: hash, retrieved: new Date().toISOString(), output: 'poverty/sae.json', areas: Object.keys(doc.areas).length };
  console.log(`poverty: ${Object.keys(doc.areas).length} areas from ${src.split('/').pop()}`);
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

if (Object.values(results).includes('updated')) {
  manifest.generated = new Date().toISOString();
  writeManifest(manifest);
}
console.log(`\nsummary: ${Object.entries(results).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('not touched (read live from their publishers): NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch');
process.exit(failed ? 1 : 0);
