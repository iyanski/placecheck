// Pure transforms for the 2020 barangay census (PSA via HDX). Kept free of I/O so they can be unit tested.

/** PSGC 3Q 2026 moved Negros Occidental, Negros Oriental and Siquijor into the Negros Island Region
 *  (18) and Sulu into Region IX (09). The 2020 census still uses the old codes; remap them so they
 *  join to the current boundary files. */
const REMAP_BY_PROVINCE = { 'NEGROS OCCIDENTAL': '18', 'NEGROS ORIENTAL': '18', SIQUIJOR: '18', SULU: '09' };

export function currentPsgc(code, province) {
  const c = String(code).replace(/^PH/, '');
  if (!/^\d{10}$/.test(c)) return null;
  const to = REMAP_BY_PROVINCE[String(province ?? '').trim().toUpperCase()];
  return to ? to + c.slice(2) : c;
}

/** Barangay PSGC -> its city/municipality PSGC (last three digits zeroed). Manila's barangays sit
 *  under 14 sub-municipalities (1380601000 Tondo …); the boundary files key them by the city. */
export const municityOf = (psgc) => (psgc.startsWith('13806') ? '1380600000' : psgc.slice(0, 7) + '000');

const titleCase = (s) =>
  String(s).toLowerCase().replace(/(^|[\s(\-/])([a-zñ])/g, (_, a, b) => a + b.toUpperCase()).replace(/ (Of|De|Del|Ng) /g, (w) => w.toLowerCase());

/** Median of a single-year age histogram, where the last bucket is open ("80 and over"). */
export function medianAge(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let cum = 0;
  for (let age = 0; age < counts.length; age++) {
    if (cum + counts[age] >= total / 2) {
      // linear interpolation inside the year of age
      return Math.round((age + (total / 2 - cum) / counts[age]) * 10) / 10;
    }
    cum += counts[age];
  }
  return counts.length - 1;
}

/**
 * header: the sheet's first row. Returns a function that maps one data row to a record.
 * Columns: Region, Province, Mun, Bgy, BgyCode_new, BgyCode_old, Total_MF, Under 1_MF, 1_MF … 79_MF,
 * 80 and Over_MF, then the same for _M and _F.
 */
export function rowReader(header) {
  const ix = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Census sheet is missing column "${name}"`);
    return i;
  };
  const ages = ['Under 1_MF', ...Array.from({ length: 79 }, (_, i) => `${i + 1}_MF`), '80 and Over_MF'].map(ix);
  const c = { prov: ix('Province'), mun: ix('Mun'), bgy: ix('Bgy'), code: ix('BgyCode_new'), mf: ix('Total_MF'), m: ix('Total_M'), f: ix('Total_F') };
  const n = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')) || 0);
  return (row) => {
    const psgc = currentPsgc(row[c.code], row[c.prov]);
    if (!psgc) return null;
    const hist = ages.map((i) => n(row[i]));
    const sum = (a, b) => hist.slice(a, b).reduce((x, y) => x + y, 0);
    return {
      psgc,
      name: String(row[c.bgy]).trim(),
      municity: titleCase(String(row[c.mun]).trim()),
      total: n(row[c.mf]),
      male: n(row[c.m]),
      female: n(row[c.f]),
      age0to14: sum(0, 15),
      age15to64: sum(15, 65),
      age65plus: sum(65, 81),
      medianAge: medianAge(hist),
      hist, // dropped from the output; summed per city for the city median
    };
  };
}

/** Groups barangay records into one document per city/municipality, with totals for comparison. */
export function groupByMunicity(records, meta) {
  const out = new Map();
  for (const r of records) {
    const key = municityOf(r.psgc);
    let doc = out.get(key);
    if (!doc) {
      doc = { ...meta, municity: { psgc: key, name: r.municity }, totals: { total: 0, male: 0, female: 0, age0to14: 0, age15to64: 0, age65plus: 0, medianAge: null }, barangays: {}, _hist: [] };
      out.set(key, doc);
    }
    const { psgc, municity: _m, hist = [], ...rest } = r;
    doc.barangays[psgc] = rest;
    for (const k of ['total', 'male', 'female', 'age0to14', 'age15to64', 'age65plus']) doc.totals[k] += r[k];
    hist.forEach((v, i) => (doc._hist[i] = (doc._hist[i] ?? 0) + v));
  }
  for (const doc of out.values()) {
    doc.totals.medianAge = medianAge(doc._hist);
    delete doc._hist;
  }
  return out;
}
