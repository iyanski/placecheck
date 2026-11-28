#!/usr/bin/env node
// Converts source spreadsheets into small static JSON under public/data, which the app fetches by
// PSGC code. Run with network access: `npm run data`. Downloads are cached in data/raw/.
//
//   public/data/pop2020/<municity PSGC>.json   2020 census by barangay (PSA via HDX, CC BY)
//   public/data/pop2020/index.json             city/municipality totals, for directory pages
//   public/data/poverty/sae.json               PSA small area poverty estimates (city/municipality)
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ExcelJS from 'exceljs';
import { rowReader, groupByMunicity } from './lib/census.mjs';
import { buildPoverty } from './lib/poverty.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = join(ROOT, 'data/raw');
const OUT = join(ROOT, 'public/data');
mkdirSync(RAW, { recursive: true });

const CENSUS = {
  url: 'https://data.humdata.org/dataset/11530271-63a5-4749-8c11-bc5de0bf6a8f/resource/444f71d1-41f3-474e-a93e-df6cfe8ad642/download/2020-census-total-popn_single-age_malefemale_admin4.xlsx',
  file: 'census2020-bgy-age-sex.xlsx',
  page: 'https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020',
};

async function download(url, dest) {
  if (existsSync(dest)) return console.log(`cached ${dest}`);
  console.log(`downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest + '.part'));
  const { renameSync } = await import('node:fs');
  renameSync(dest + '.part', dest);
}

/** Streams the first worksheet as arrays of cell values (row 1 = header). */
async function* sheetRows(path) {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, { sharedStrings: 'cache', worksheets: 'emit' });
  for await (const ws of reader) {
    for await (const row of ws) yield row.values.slice(1); // exceljs rows are 1-indexed
    return;
  }
}

async function buildCensus() {
  const src = join(RAW, CENSUS.file);
  await download(CENSUS.url, src);
  let read, n = 0;
  const records = [];
  for await (const row of sheetRows(src)) {
    if (!read) { read = rowReader(row.map(String)); continue; }
    const r = read(row);
    if (r) { records.push(r); n++; }
  }
  const meta = { source: 'PSA 2020 Census of Population and Housing, via HDX (CC BY)', sourceUrl: CENSUS.page, year: 2020 };
  const docs = groupByMunicity(records, meta);
  const dir = join(OUT, 'pop2020');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [psgc, doc] of docs) writeFileSync(join(dir, `${psgc}.json`), JSON.stringify(doc));
  console.log(`census: ${n} barangays -> ${docs.size} files in public/data/pop2020`);
  buildCensusIndex();
}

/** One small file with every city/municipality's totals, so region and province pages need one fetch. */
function buildCensusIndex() {
  const dir = join(OUT, 'pop2020');
  const index = {};
  for (const f of readdirSync(dir)) {
    if (!/^\d{10}\.json$/.test(f)) continue;
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    index[d.municity.psgc] = { name: d.municity.name, total: d.totals.total, medianAge: d.totals.medianAge, barangays: Object.keys(d.barangays).length };
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(index));
  console.log(`census index: ${Object.keys(index).length} cities/municipalities`);
}

async function buildPovertyFile() {
  const candidates = readdirSync(RAW).filter((f) => /sae|poverty/i.test(f) && /\.xlsx?$/i.test(f));
  if (!candidates.length) {
    console.warn('poverty: no PSA SAE spreadsheet in data/raw (psa.gov.ph needs a browser download); skipping');
    return;
  }
  const doc = await buildPoverty(join(RAW, candidates[0]), ExcelJS);
  mkdirSync(join(OUT, 'poverty'), { recursive: true });
  writeFileSync(join(OUT, 'poverty/sae.json'), JSON.stringify(doc));
  console.log(`poverty: ${Object.keys(doc.areas).length} areas from ${candidates[0]}`);
}

const only = process.argv[2];
if (!only || only === 'census') await buildCensus();
if (only === 'index') buildCensusIndex();
if (!only || only === 'poverty') await buildPovertyFile();
