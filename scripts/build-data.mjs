#!/usr/bin/env node
// Builds the datasets PlaceCheck hosts itself, as static JSON under public/data. Everything else
// (NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch) is read live from its publisher's
// own files and is deliberately not touched here.
//
//   npm run data              build from the source files in data/raw/ (the census downloads once if missing)
//   npm run data -- census    one dataset: census | poverty | housing | index
//   add --force               rebuild even when the source is unchanged
//
// Outputs:
//   public/data/pop2020/<municity PSGC>.json   2020 census by barangay (PSA via HDX, CC BY)
//   public/data/pop2020/index.json             city/municipality totals, for directory pages
//   public/data/poverty/sae.json               PSA small area poverty estimates 2018-2023 (city/municipality)
//   public/data/housing/rppi.json              BSP property prices for its five areas, and which area each city is in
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
import { buildHousingDoc } from './lib/housing.mjs';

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

async function sha256(path) {
  const h = createHash('sha256');
  await pipeline(createReadStream(path), h);
  return h.digest('hex');
}

/** Downloads url to dest unless it is already there, via a .part file so an interrupted download never looks complete. */
async function download(url, dest) {
  if (existsSync(dest)) { console.log(`cached ${dest}`); return false; }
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

if (Object.values(results).includes('updated')) {
  manifest.generated = new Date().toISOString();
  writeManifest(manifest);
}
console.log(`\nsummary: ${Object.entries(results).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('not touched (read live from their publishers): NOAH hazards, OpenStreetMap tiles, PSGC boundaries, CrimeWatch');
process.exit(failed ? 1 : 0);
