// PhilHealth's list of accredited YAKAP clinics (Yaman ng Kalusugan Program, the primary care benefit
// that replaced Konsulta in 2025), published as a PDF table that PhilHealth updates about monthly:
// https://www.philhealth.gov.ph/partners/providers/facilities/accredited/YAKAP.pdf
//
// The PDF is a printed spreadsheet: one numbered row per clinic, grouped under PhilHealth regional
// office headings (larger type) and province headings, which are provinces or, for independent cities,
// the city ("BAGUIO CITY", "CITY OF MANILA"). Long cells wrap onto extra lines centred on the row, so
// every piece of text is given to the row number nearest it on the page, in the column it starts in.
//
// The list has no coordinates, so clinics are matched to PSGC cities and municipalities by the
// heading and the MUNICIPALITY column, and an address finds the clinics in its town.

import { editDistance, norm } from './postal.mjs';

/** Left edge of each column, in PDF points, and the header label printed over it. */
export const COLUMNS = [
  { key: 'name', left: 40, label: 'NAME OF HEALTH FACILITY' },
  { key: 'tel', left: 215, label: 'TEL_NO' },
  { key: 'email', left: 325, label: 'EMAIL' },
  { key: 'street', left: 460, label: 'STREET' },
  { key: 'municipality', left: 600, label: 'MUNICIPALITY' },
  { key: 'expires', left: 715, label: 'EXPIRE DATE' },
  { key: 'sector', left: 758, label: 'SEC' },
];
const NUMBER_RIGHT = 40; // row numbers and headings sit left of the name column
const REGION_SIZE = 10; // regional office headings are 10.2 pt, province headings 9.7 pt
const SECTOR = { G: 'government', P: 'private' };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Reads every page's text items as { str, x, y, w, size } with pdfjs (a devDependency of the data build). */
export async function pdfPages(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0, isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    pages.push(items.filter((it) => it.str?.trim()).map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, size: Math.abs(it.transform[0]) })));
  }
  await task.destroy();
  return pages;
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();
const columnOf = (x) => { let c = null; for (const col of COLUMNS) if (x >= col.left - 2) c = col; return c; };

/** "Updated as of November 30, 2026" in the page title -> "2026-11-30". */
export function asOfDate(title) {
  const m = /as of\s+([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/i.exec(title);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
  return month ? `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

/** "12/31/2026" -> "2026-12-31"; anything else is returned as written. */
export function isoDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : s;
}

/**
 * The numbers in a TEL_NO cell. The sheet stored many as numbers, so they lost their leading zero:
 * a 10-digit mobile number starting with 9 ("9177997644"), or a 9-digit landline with its area code
 * ("746204798" for (074) 620-4798, "288888811" for (02) 8888-8811). Both get it back; anything else is
 * kept as written.
 */
export function phoneNumbers(tel) {
  return tel.split(/\s*(?:\/|;|,|\bor\b|&)\s*/i).map((p) => p.trim()).filter((p) => /\d{5}/.test(p.replace(/\D/g, '')))
    .map((p) => (/^9\d{9}$/.test(p) || /^[2-8]\d{8}$/.test(p) ? `0${p}` : p));
}

/**
 * Joins a cell's wrapped lines. A line ending in a hyphen runs on ("TAWI-" + "TAWI"), an email address
 * runs on unless a second one starts, and a run of phone numbers too long for its column breaks
 * mid-number ("…/096613861" + "5").
 */
function joinLines(lines, key) {
  let out = '';
  for (const line of lines) {
    const nextEmail = key === 'email' && /@[^\s@/]+\.[a-z]{2,}$/i.test(out) && line.includes('@'); // a second address
    const runOn = (key === 'email' && !nextEmail) || out.endsWith('-') || (key === 'tel' && /\S{20,}$/.test(out) && /\d$/.test(out) && /^\d/.test(line));
    out += !out || runOn ? line : ` ${line}`;
  }
  return clean(out);
}

// Some cells were saved as UTF-8 and read back as Windows-1252, so Ñ shows as "Ã‘" and ñ as "Ã±".
const CP1252 = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const utf8 = new TextDecoder('utf-8', { fatal: true });
/** Undoes that for two-byte characters (Latin-1 letters such as Ñ, ñ, É); anything else is left alone. */
export function fixMojibake(s) {
  return s.replace(/[ÂÃ][\u00a0-\u00bf€‚„…‘’“”•–—™šœžŸ]/g, (m) => {
    try { return utf8.decode(new Uint8Array([m.charCodeAt(0), CP1252[m[1]] ?? m.charCodeAt(1)])); } catch { return m; }
  });
}

/**
 * Turns the pages' text items into clinic rows. Throws when a page lacks the expected column headers,
 * so a change of layout stops the build instead of publishing shuffled columns.
 * Returns { asOf, rows: [{ no, region, province, name, tel, email, street, municipality, expires, sector }], warnings }.
 */
export function parseYakap(pages) {
  const rows = [], warnings = [];
  let asOf = null, region = '', province = '';
  pages.forEach((items, i) => {
    const pageNo = i + 1;
    const title = items.find((it) => /Accredited YAKAP Clinics/i.test(it.str));
    if (title && !asOf) asOf = asOfDate(title.str);
    // The header row: every label present, and the data columns start where COLUMNS says they do.
    const header = COLUMNS.map((c) => items.find((it) => clean(it.str) === c.label));
    if (header.some((h) => !h)) throw new Error(`YAKAP page ${pageNo}: missing column headers ${COLUMNS.filter((_, k) => !header[k]).map((c) => c.label).join(', ')}`);
    const headerY = Math.min(...header.map((h) => h.y));
    const body = items.filter((it) => it.y < headerY - 3 && !/^Page \d+ of \d+$/i.test(clean(it.str)));

    // Row numbers and headings, top to bottom; headings set the region and province of the rows after them.
    const anchors = [];
    for (const it of body.filter((b) => b.x < NUMBER_RIGHT).sort((a, b) => b.y - a.y)) {
      const s = fixMojibake(clean(it.str));
      if (/^\d+$/.test(s)) anchors.push({ no: Number(s), y: it.y, region, province, cells: {} });
      else if (it.size >= REGION_SIZE) { region = s; province = ''; }
      else province = s;
    }
    if (!anchors.length) { warnings.push(`page ${pageNo}: no rows`); return; }

    // Each piece of text goes to the nearest row number. A wrapped line can sit about as far from the
    // next row as from its own (the third line of a three-line cell), so those wait until the rest are
    // placed and go to whichever row keeps that column's lines centred on its number.
    const pending = [];
    for (const it of body) {
      if (it.x < NUMBER_RIGHT) continue;
      const col = columnOf(it.x);
      const next = COLUMNS[COLUMNS.indexOf(col) + 1];
      if (next && it.x + it.w > next.left + 4) warnings.push(`page ${pageNo}: "${clean(it.str)}" runs from ${col.key} into ${next.key}`);
      const near = anchors.map((a) => ({ a, d: Math.abs(a.y - it.y) })).sort((p, q) => p.d - q.d);
      if (near[0].d > 30) warnings.push(`page ${pageNo}: "${clean(it.str)}" is ${near[0].d.toFixed(1)} pt from the nearest row (${near[0].a.no})`);
      if (near[1] && near[1].d - near[0].d < 1.5) pending.push({ it, col, options: near.slice(0, 2) });
      else (near[0].a.cells[col.key] ??= []).push(it);
    }
    for (const { it, col, options } of pending) {
      const offCentre = ({ a }) => {
        const ys = [...(a.cells[col.key] ?? []).map((c) => c.y), it.y];
        return Math.abs(ys.reduce((s, y) => s + y, 0) / ys.length - a.y);
      };
      const [p, q] = options.map(offCentre);
      if (Math.abs(p - q) < 1) warnings.push(`page ${pageNo}: "${clean(it.str)}" could be row ${options[0].a.no} or ${options[1].a.no}`);
      ((p <= q ? options[0] : options[1]).a.cells[col.key] ??= []).push(it);
    }

    for (const a of anchors) {
      const row = { no: a.no, region: a.region, province: a.province };
      for (const col of COLUMNS) {
        // Lines top to bottom; pieces of one line left to right.
        const parts = (a.cells[col.key] ?? []).sort((p, q) => (Math.abs(p.y - q.y) < 1.5 ? p.x - q.x : q.y - p.y));
        const lines = [];
        let lastY = null;
        for (const p of parts) {
          if (lastY !== null && Math.abs(p.y - lastY) < 1.5) lines[lines.length - 1] += ` ${p.str}`;
          else lines.push(p.str);
          lastY = p.y;
        }
        row[col.key] = fixMojibake(joinLines(lines.map(clean), col.key));
      }
      rows.push(row);
    }
  });

  // Rows are numbered 1..n without gaps; anything else means rows were lost or merged.
  rows.forEach((r, k) => { if (r.no !== k + 1) warnings.push(`row ${k + 1} is numbered ${r.no}`); });
  for (const r of rows) {
    if (!r.name) warnings.push(`row ${r.no}: no name`);
    if (!r.municipality) warnings.push(`row ${r.no} (${r.name}): no municipality`);
    if (!SECTOR[r.sector]) warnings.push(`row ${r.no} (${r.name}): sector "${r.sector}"`);
    if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(r.expires)) warnings.push(`row ${r.no} (${r.name}): expiry "${r.expires}"`);
    if (!r.region || !r.province) warnings.push(`row ${r.no} (${r.name}): no region or province heading`);
  }
  return { asOf, rows, warnings };
}

/** Province headings as PhilHealth writes them ("ILOILO PROVINCE", "PROVINCE OF RIZAL", "NORTH COTABATO") and as PSGC does. */
const PROVINCE_ALIASES = { northcotabato: 'cotabato', westernsamar: 'samar', compostelavalley: 'davaodeoro' };
export function provinceKey(name) {
  const k = norm(String(name).replace(/^province of /i, '').replace(/\s+province$/i, ''));
  return PROVINCE_ALIASES[k] ?? k;
}

/**
 * Matches clinic rows to PSGC cities and municipalities.
 * regions: the PSGC hierarchy (region -> province/district -> city/municipality), as hierarchy() returns it.
 * overrides: { ["HEADING|MUNICIPALITY"]: town PSGC } checked by hand (data/manual/yakap-overrides.json).
 * Each row gains psgc and town (null when unmatched) and how: manual | name | spelling | prefix | heading.
 * Returns { matched, unmatched, unknownHeadings }.
 */
export function matchClinics(rows, regions, overrides = {}) {
  const towns = [];
  for (const r of regions) for (const p of r.children ?? []) for (const t of p.children ?? []) {
    towns.push({ psgc: t.psgc, name: t.name, kind: t.kind, key: norm(t.name), province: p.psgc, provinceKey: provinceKey(p.name), region: r.psgc, regionName: r.name });
  }
  const townOf = new Map(towns.map((t) => [t.psgc, t]));
  for (const [k, psgc] of Object.entries(overrides)) if (!townOf.has(psgc)) throw new Error(`YAKAP override ${k}: no town with PSGC ${psgc}`);
  const one = (list) => (list.length === 1 ? list[0] : null);

  // What a heading stands for: a city ("BAGUIO CITY", "CITY OF MANILA"), a province, or a lone town
  // ("PATEROS"). A city name two regions share ("NAGA CITY") is told apart by the PhilHealth region.
  const headings = new Map();
  const unknownHeadings = new Set();
  const resolve = (heading, region) => {
    const cacheKey = `${heading}|${region}`;
    if (headings.has(cacheKey)) return headings.get(cacheKey);
    const key = norm(heading);
    const pick = (list) => one(list) ?? one(list.filter((t) => norm(t.regionName) === norm(region)));
    let out = null;
    const city = /\bcity\b/i.test(heading) ? pick(towns.filter((t) => t.kind === 'City' && t.key === key)) : null;
    if (city) out = { city, towns: towns.filter((t) => t.province === city.province) };
    else {
      const inProvince = towns.filter((t) => t.provinceKey === provinceKey(heading));
      if (inProvince.length) out = { city: null, towns: inProvince };
      else {
        const town = pick(towns.filter((t) => t.key === key));
        if (town) out = { city: town, towns: [town] };
      }
    }
    if (!out) unknownHeadings.add(heading);
    headings.set(cacheKey, out);
    return out;
  };

  const matched = [], unmatched = [];
  for (const row of rows) {
    const manual = overrides[`${row.province}|${row.municipality}`];
    const h = resolve(row.province, row.region);
    const key = norm(row.municipality);
    // "ESPIRITU (BANNA)", "CAGAYAN DE TAWI-TAWI (MAPUN)": the town may go by the name in brackets.
    const alt = norm((/\(([^)]+)\)/.exec(row.municipality) ?? [])[1] ?? '');
    let hit = null, how = null;
    if (manual) { hit = townOf.get(manual); how = 'manual'; }
    else if (h) {
      const tiers = [
        ['name', () => (h.city && h.city.key === key ? h.city : null)],
        ['name', () => one(h.towns.filter((t) => t.key === key))],
        ['name', () => (alt ? one(h.towns.filter((t) => t.key === alt)) : null)],
        ['spelling', () => (key.length >= 5 ? one(h.towns.filter((t) => editDistance(t.key, key) === 1)) : null)],
        ['spelling', () => (key.length >= 8 ? one(h.towns.filter((t) => editDistance(t.key, key) === 2)) : null)],
        ['prefix', () => (key.length >= 5 ? one(h.towns.filter((t) => t.key.length >= 5 && (key.startsWith(t.key) || t.key.startsWith(key)))) : null)],
        // Under a city's own heading, a municipality that names no town (a district, a barangay) is that city.
        ['heading', () => (h.city && !towns.some((t) => t.key === key && t.province === h.city.province) ? h.city : null)],
      ];
      for (const [name, f] of tiers) { hit = f(); if (hit) { how = name; break; } }
    }
    if (hit) matched.push({ ...row, psgc: hit.psgc, town: hit.name, how });
    else unmatched.push({ ...row, psgc: null, town: null, how: null });
  }
  return { matched, unmatched, unknownHeadings: [...unknownHeadings] };
}

/** One clinic as published: the PDF's fields, cleaned, with the PSGC town it was matched to. */
export function clinicRecord(r) {
  return {
    no: r.no,
    name: r.name,
    sector: SECTOR[r.sector] ?? r.sector,
    street: r.street,
    municipality: r.municipality,
    province: r.province,
    philhealthRegion: r.region,
    tel: r.tel,
    phones: phoneNumbers(r.tel),
    email: r.email,
    accreditedUntil: isoDate(r.expires),
    psgc: r.psgc,
    town: r.town,
  };
}
