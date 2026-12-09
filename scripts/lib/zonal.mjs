// BIR zonal values: pure helpers for scripts/build-data.mjs (zonal). The source is the PSGC-linked
// handover CSV (one row per zonal-value entry, every historical revision of every RDO workbook).
// These helpers pick the current revision, read the value cell, group classifications and summarise.

/** Minimal streaming CSV parser (RFC 4180: quoted fields, doubled quotes, newlines inside quotes). */
export function csvParser(onRow) {
  let field = '', row = [], quoted = false, pendingQuote = false;
  return {
    push(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        const ch = chunk[i];
        if (quoted) {
          if (pendingQuote) {
            pendingQuote = false;
            if (ch === '"') { field += '"'; continue; }
            quoted = false; // closing quote; fall through to the unquoted handling of ch
          } else if (ch === '"') { pendingQuote = true; continue; }
          else { field += ch; continue; }
        }
        if (ch === '"' && field === '') quoted = true;
        else if (ch === ',') { row.push(field); field = ''; }
        else if (ch === '\n') { row.push(field); field = ''; onRow(row); row = []; }
        else if (ch !== '\r') field += ch;
      }
    },
    end() {
      if (pendingQuote) { pendingQuote = false; quoted = false; }
      if (field !== '' || row.length) { row.push(field); onRow(row); }
      field = ''; row = [];
    },
  };
}

/** "RDO No. 13-Tuguegarao City, Cagayan" -> "13"; the same RDO can arrive in two attachments. */
export const rdoKey = (s) => (/RDO\s*No\.?\s*(\d+\s*[A-Z]?)/i.exec(s)?.[1].replace(/\s+/g, '').toUpperCase() ?? s.trim());

const fullYear = (y) => (y.length === 4 ? Number(y) : Number(y) + (Number(y) < 50 ? 2000 : 1900));

/**
 * Sort key for a worksheet, oldest first: [year of its Department Order, sheet number]. Each sheet is
 * one DO ("Sheet 9 (DO 047-2023)", "Sheet 11 (48-22)", "Sheet4 (DO 74-18"). A sheet whose name carries
 * no DO ("Sarangani Province") sorts first, so it is used only when nothing dated covers the town.
 */
export function sheetOrder(sheet) {
  const m = /(\d{1,3})\s*-\s*(\d{4}|\d{2})(?!\d)/.exec(sheet);
  const n = /sheet\s*(\d+)/i.exec(sheet);
  return [m ? fullYear(m[2]) : 0, n ? Number(n[1]) : 0];
}

export const cmpOrder = (a, b) => a[0] - b[0] || a[1] - b[1];

/** "DO 047-2023" from a sheet name, or '' (shown as the revision a value comes from). */
export function doLabel(sheet) {
  const m = /(\d{1,3})\s*-\s*(\d{4}|\d{2})(?!\d)/.exec(sheet);
  return m ? `DO ${m[1].padStart(3, '0')}-${fullYear(m[2])}` : '';
}

/**
 * Sheets whose value columns put the newest revision first. Everywhere else the extra columns run
 * previous revision, BIR / appraiser / assessor recommendations, then the new zonal value last.
 */
export const NEWEST_FIRST = new Set([
  'RDO No. 4 - Calasiao, Central Pangasinan.xls|Sheet 11 (DO 14-2017)', // "4TH REV | 3RD REV"
]);

const NUM = /^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/;
const num = (s) => {
  const t = String(s).replace(/[₱P\s]/g, '');
  return NUM.test(t) ? Number(t.replace(/,/g, '')) : NaN;
};

/** The zonal value (₱ per square metre) from a row's value cells, or null when it has none. */
export function zonalValue(cells, newestFirst = false) {
  const vals = cells.map(num).filter((v) => Number.isFinite(v) && v > 0);
  if (!vals.length) return null;
  return newestFirst ? vals[0] : vals[vals.length - 1];
}

/** "**CR", "CR*", "rr " -> "CR", "RR". */
export const normClass = (s) => String(s).replace(/[*\s.`'"]/g, '').toUpperCase();

/** Map layers. Condominium classes are per square metre of floor area, so they stay out of the land layers. */
export const GROUPS = ['res', 'com', 'ind', 'agr', 'all'];
export function groupsOf(cls) {
  if (cls === 'RC' || cls === 'CC' || cls === 'PS') return []; // condominium units and parking slots
  // Some schedules number their classes by street tier (RR1 to RR7, CR1 to CR4, I1).
  if (/^RR?\d*$/.test(cls)) return ['res', 'all'];
  if (/^CR\d*$/.test(cls)) return ['com', 'all'];
  if (/^I\d*$/.test(cls)) return ['ind', 'all'];
  if (cls.split('/').every((c) => /^A\d*$/.test(c))) return ['agr', 'all']; // also "A49/A50"
  return ['all'];
}

/** [average, median, min, max, count], whole pesos; null for no values. */
export function stats(values) {
  if (!values?.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  const avg = v.reduce((t, x) => t + x, 0) / v.length;
  return [Math.round(avg), Math.round(median), Math.round(v[0]), Math.round(v[v.length - 1]), v.length];
}

/** Collects values per group and returns { res: stats, ... } with only the groups that have values. */
export class GroupAcc {
  constructor() { this.v = {}; }
  add(cls, value) { for (const g of groupsOf(cls)) (this.v[g] ??= []).push(value); }
  merge(other) { for (const [g, vs] of Object.entries(other.v)) for (const x of vs) (this.v[g] ??= []).push(x); }
  summary() { return Object.fromEntries(GROUPS.filter((g) => this.v[g]?.length).map((g) => [g, stats(this.v[g])])); }
}

/** Rounds to two significant figures (1,234 -> 1,200; 87 -> 87). */
export const nice = (x) => (x <= 0 ? 0 : Number(x.toPrecision(2)));

/**
 * Ten class breaks (eleven colours, dark green to dark red). The cheaper half is cut into five steps
 * holding equal numbers of areas; the dearer half into six steps of equal price ratio, from the
 * median up to about the 99.9th percentile. Barangay averages run from about ₱1,000 at the median to
 * ₱350,000 a square metre, so equal-count steps would put a 100-fold range under one red. Breaks are
 * rounded to two significant figures and kept strictly increasing; null under minCount figures.
 * Mirrored by scaleBreaks in src/lib/zonal.ts for the on-screen scale.
 */
export function scaleBreaks(values, minCount = 21) {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (v.length < minCount) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];
  const mid = q(0.5);
  const top = q(Math.min(0.999, 1 - 1.5 / v.length));
  const raw = [q(0.1), q(0.2), q(0.3), q(0.4), mid];
  for (let i = 1; i <= 5; i++) raw.push(mid * (top / mid) ** (i / 5));
  const out = [];
  for (const x of raw) {
    const b = nice(x);
    if (b > v[0] && (!out.length || b > out[out.length - 1])) out.push(b);
  }
  return out.length >= 2 ? out : null;
}

/**
 * A PSGC Q2 2024 code as the boundary files write it. Sulu was in BARMM (19) in that release and is in
 * Region IX (09) in the boundary files; Manila's 14 sub-municipalities are drawn inside the city.
 */
export const boundaryCode = (code) => (code.startsWith('19066') ? `09066${code.slice(5)}` : code);
export const boundaryTown = (code) => {
  const c = boundaryCode(code);
  return c.startsWith('13806') ? '1380600000' : c;
};

/**
 * A place name reduced for matching a schedule's label to a PSGC name: no accents, case, punctuation
 * or bracketed notes; "City of", "Barangay" and "Sto."/"Sta." spelled one way.
 * "Science City of Muñoz" and "MUNOZ" -> "MUNOZ"; "Poblacion (Pob.)" -> "POBLACION"; "Barangay 840" -> "840".
 */
export function placeKey(s) {
  const k = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/\([^)]*\)?/g, ' ').replace(/[*.'`"’]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  return k.replace(/^(?:SCIENCE )?CITY OF |^MUNICIPALITY OF /, '').replace(/ CITY$/, '')
    .replace(/^(?:BARANGAY|BRGY|BGY) (?=\S)/, '')
    .replace(/\bSTO\b/g, 'SANTO').replace(/\bSTA\b/g, 'SANTA').trim();
}

/** Keys a zone label might match a barangay by: itself, without "Village"/"Subd.", and a name before " - ". */
export function zoneKeys(label) {
  const forms = [label, String(label).split(/\s+-\s+/)[0]];
  const out = new Set();
  for (const [i, f] of forms.entries()) {
    const k = placeKey(f);
    if (!k || (i > 0 && /^\d+$/.test(k))) continue; // "15 - Consular Area" is a zone number, not Barangay 15
    out.add(k);
    const bare = k.replace(/ (?:VILLAGE|VILL|SUBDIVISION|SUBD|HOMES|ESTATES?)$/, '');
    if (bare && bare !== k) out.add(bare);
  }
  return [...out];
}

/**
 * The small file area reports and place pages load for a town (zonal/summary/<PSGC>.json): its figures
 * and each barangay's, and the schedules they come from, without the entries themselves. Manila's full
 * town file is about 500 KB; this is under 70 KB. e: entries in force; u: those on no single barangay.
 */
export function townSummary(doc) {
  const years = doc.src.map((x) => sheetOrder(x.sheet)[0]).filter(Boolean);
  const e = doc.z.reduce((n, z) => n + z.r.length, 0);
  const u = doc.z.reduce((n, z) => n + (z.b ? 0 : z.r.length), 0);
  return {
    code: doc.code, name: doc.name,
    ...(years.length ? { y: Math.max(...years) } : {}),
    src: doc.src.map((x) => ({ rdo: x.rdo, do: x.do, url: x.url })),
    s: doc.s, e, u,
    b: Object.fromEntries(Object.entries(doc.b).map(([k, v]) => [k, { n: v.n, s: v.s }])),
  };
}
