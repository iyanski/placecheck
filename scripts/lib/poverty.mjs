// PSA Small Area Estimates (SAE) of poverty incidence for cities and municipalities.
//
// Input: the PSA workbooks saved in data/raw/ (psa.gov.ph blocks scripted downloads). The current
// release ("2023 SAE with PSGC noHUC") has 2018, 2021 and 2023 side by side but leaves out highly
// urbanised cities (HUCs); the "2018-2021 SAE with PSGC" workbook's 2018 sheet still has them. So
// HUCs get 2018 only, everyone else 2018-2023. Years before 2018 are ignored: they come from
// separate releases on older boundaries and aren't published as one comparable series.
//
// The sheets use old 6-digit codes (region, province, municipality: 072226). These are matched to
// current 10-digit PSGC codes by province+municipality digits first, then by name, and every match
// is checked against the name. Manila is published by district; its city figure is the average of
// the district figures weighted by 2020 census population.

export const MIN_YEAR = 2018;
const MANILA = '1380600000';

// Spellings in PSA's tables that differ from the PSGC name beyond what normName and the similarity check absorb.
const ALIAS = { kalookan: 'caloocan' };

/** Sørensen–Dice similarity of letter pairs, 0 to 1. Absorbs typos like "Idelfonso", "Jetafe", "Gen Tinio". */
export function similar(a, b) {
  const pairs = (s) => Array.from({ length: Math.max(s.length - 1, 0) }, (_, i) => s.slice(i, i + 2));
  const x = pairs(a), y = pairs(b);
  if (!x.length || !y.length) return a === b ? 1 : 0;
  const pool = [...y];
  let common = 0;
  for (const p of x) { const i = pool.indexOf(p); if (i >= 0) { common++; pool.splice(i, 1); } }
  return (2 * common) / (x.length + y.length);
}

const val = (c) => (c && typeof c === 'object' ? (c.result ?? c.text ?? (c.richText ? c.richText.map((t) => t.text).join('') : null)) : c);
const num = (c) => { const v = val(c); const n = typeof v === 'number' ? v : Number(String(v ?? '').trim()); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const str = (c) => String(val(c) ?? '').replace(/\s+/g, ' ').trim();

/** "City of Lapu-Lapu", "LAPU-LAPU CITY (OPON)" and "Lapu-Lapu City" all become "lapulapu". */
export const normName = (s) => String(s).toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)/g, ' ')
  .replace(/\b(city|of|municipality|capital)\b/g, ' ')
  .replace(/[^a-z0-9]/g, '')
  .replace(/^[a-z]+$/, (n) => ALIAS[n] ?? n);

/** The name and any alternative in brackets: "Picong (Sultan Gumander)" -> picong, sultangumander. */
const variants = (s) => [normName(s), ...[...String(s).matchAll(/\(([^)]*)\)/g)].map((m) => normName(m[1]))].filter(Boolean);
const nameScore = (a, b) => Math.max(...variants(a).flatMap((x) => variants(b).map((y) => similar(x, y))));

/**
 * Reads one sheet into rows of { code, name, est: { year: [pi, cv, lo, hi] } }.
 * Header layout varies between releases, so it is read from the labels: a row naming the column
 * groups (Poverty Incidence, Coefficient of Variation, Standard Error, 90% Confidence Interval),
 * then rows giving each column's year and Lower/Upper Limit.
 */
export function readSheet(rows, sheetName = '') {
  const labelAt = rows.findIndex((r) => r.some((c) => /poverty incidence/i.test(str(c))));
  if (labelAt < 0) return null;
  const width = Math.max(...rows.slice(0, labelAt + 6).map((r) => r.length));
  const group = [];
  let g = null;
  for (let i = 0; i < width; i++) {
    const t = str(rows[labelAt][i]).toLowerCase();
    if (/poverty incidence/.test(t)) g = 'pi';
    else if (/coefficient/.test(t)) g = 'cv';
    else if (/standard error/.test(t)) g = 'se';
    else if (/confidence/.test(t)) g = 'ci';
    else if (t) g = null;
    group[i] = g;
  }
  const firstData = rows.findIndex((r, i) => i > labelAt && num(r[0]) != null && str(r[2]));
  if (firstData < 0) return null;
  const yearOf = [], limit = [];
  for (const r of rows.slice(labelAt + 1, firstData)) {
    r.forEach((c, i) => {
      const n = num(c);
      if (n != null && n >= 1990 && n <= 2100) yearOf[i] = n;
      if (/lower/i.test(str(c))) limit[i] = 'lo';
      if (/upper/i.test(str(c))) limit[i] = 'hi';
    });
  }
  const titleYear = Number((rows.slice(0, labelAt + 1).flat().map(str).join(' ').match(/\b(20\d\d)\b/) ?? [])[1]) || Number((sheetName.match(/^(20\d\d)$/) ?? [])[1]) || null;
  const cols = []; // { i, kind: pi|cv|lo|hi, year }
  let ciSeen = 0;
  for (let i = 3; i < width; i++) {
    const kind = group[i] === 'ci' ? (limit[i] ?? (ciSeen++ % 2 ? 'hi' : 'lo')) : group[i];
    if (!kind || kind === 'se') continue;
    const piYears = cols.filter((c) => c.kind === 'pi').map((c) => c.year);
    const year = yearOf[i] ?? (piYears.length === 1 ? piYears[0] : titleYear);
    if (year) cols.push({ i, kind, year });
  }
  if (!cols.some((c) => c.kind === 'pi')) return null;

  const out = [];
  let province = '';
  for (const r of rows.slice(firstData)) {
    const code = num(r[0]), name = str(r[2]);
    if (str(r[1]) && !name) continue; // region heading
    if (str(r[1])) province = str(r[1]);
    if (code == null || !name) continue;
    const est = {};
    for (const c of cols) {
      const v = num(r[c.i]);
      if (v == null) continue;
      const e = (est[c.year] ??= [null, null, null, null]);
      e[{ pi: 0, cv: 1, lo: 2, hi: 3 }[c.kind]] = v;
    }
    for (const [y, e] of Object.entries(est)) if (e[0] == null || Number(y) < MIN_YEAR) delete est[y];
    if (Object.keys(est).length) out.push({ code: String(Math.trunc(code)).padStart(6, '0'), province, name, est });
  }
  return out;
}

const round = (v, d = 2) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

/**
 * sheets: [{ file, name, rows }] from every workbook. census: the pop2020 index { psgc: { name } }.
 * manila: the pop2020 Manila document (for district weights), or null.
 */
export function buildPovertyDoc(sheets, census, manila, meta) {
  const codes = Object.keys(census);
  const byKey = new Map(codes.map((c) => [c.slice(2, 7), c])); // province (3) + municipality (2) digits
  const areas = {};
  const unmatched = [];
  const districts = {}; // year -> [{ pi, cv, lo, hi, w }]
  let sheetsUsed = 0;

  // Most recent release first, so its figures win where releases overlap.
  const parsed = sheets.map((s) => ({ ...s, data: readSheet(s.rows, s.name) })).filter((s) => s.data?.length)
    .sort((a, b) => Math.max(...b.data.flatMap((r) => Object.keys(r.est).map(Number))) - Math.max(...a.data.flatMap((r) => Object.keys(r.est).map(Number))) || b.data.length - a.data.length);

  for (const s of parsed) {
    sheetsUsed++;
    const used = new Set();
    const pending = [];
    const put = (psgc, r, how) => {
      used.add(psgc);
      const a = (areas[psgc] ??= { name: census[psgc].name, est: {} });
      for (const [y, e] of Object.entries(r.est)) a.est[y] ??= e.map((v) => round(v));
      a.match ??= how;
    };
    for (const r of s.data) {
      if (r.code.startsWith('1339')) { // Manila, by district
        const w = manila ? Object.entries(manila.barangays).filter(([p]) => p.startsWith('13806' + r.code.slice(4, 6))).reduce((t, [, b]) => t + b.total, 0) : 0;
        if (w) for (const [y, e] of Object.entries(r.est)) (districts[y] ??= [])[r.code] ??= { e, w };
        else unmatched.push(`${r.name} (${r.code}, ${s.file} ${s.name}): no census weight`);
        continue;
      }
      const c = byKey.get('0' + r.code.slice(2));
      // The code fixes the place; the name only guards against renumbering, so typos are tolerated.
      const nameOk = c && nameScore(census[c].name, r.name) >= 0.5;
      if (c && nameOk && !used.has(c)) put(c, r, 'code');
      else pending.push(r);
    }
    for (const r of pending) {
      const want = normName(r.name);
      let hits = codes.filter((c) => !used.has(c) && normName(census[c].name) === want);
      if (!hits.length) hits = codes.filter((c) => !used.has(c) && c.slice(0, 2) === r.code.slice(0, 2) && similar(normName(census[c].name), want) >= 0.8);
      if (hits.length > 1) hits = hits.filter((c) => c.slice(0, 2) === r.code.slice(0, 2));
      if (hits.length === 1) put(hits[0], r, 'name');
      else unmatched.push(`${r.name}, ${r.province} (${r.code}, ${s.file} ${s.name})${hits.length ? `: ${hits.length} candidates` : ''}`);
    }
  }

  if (manila && census[MANILA]) {
    const est = {};
    for (const [y, rows] of Object.entries(districts)) {
      const list = Object.values(rows);
      const W = list.reduce((t, d) => t + d.w, 0);
      const avg = (k) => (list.every((d) => d.e[k] != null) ? list.reduce((t, d) => t + d.e[k] * d.w, 0) / W : null);
      est[y] = [round(avg(0)), null, round(avg(2)), round(avg(3))];
    }
    if (Object.keys(est).length) areas[MANILA] = { name: 'City of Manila', est, match: 'districts' }; // census index names Manila after its first district
  }

  const years = [...new Set(Object.values(areas).flatMap((a) => Object.keys(a.est)))].map(Number).sort();
  return {
    doc: { ...meta, years, areas: Object.fromEntries(Object.entries(areas).sort(([a], [b]) => a.localeCompare(b)).map(([k, a]) => [k, { name: a.name, est: a.est, ...(a.match === 'districts' && { from: 'districts' }) }])) },
    unmatched: [...new Set(unmatched)],
    sheetsUsed,
    missing: codes.filter((c) => !areas[c]).map((c) => `${census[c].name} (${c})`),
  };
}

/** Loads every sheet of the given workbooks and builds the document. */
export async function buildPoverty(paths, ExcelJS, census, manila, meta) {
  const sheets = [];
  for (const path of paths) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    for (const ws of wb.worksheets) {
      const rows = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => { rows[n - 1] = row.values.slice(1); });
      sheets.push({ file: path.split('/').pop(), name: ws.name, rows: Array.from(rows, (r) => r ?? []) });
    }
  }
  return buildPovertyDoc(sheets, census, manila, meta);
}
