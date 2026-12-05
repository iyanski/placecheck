// Philippine ZIP codes from the GeoNames postal-code dump (CC BY 4.0), matched to PSGC cities and
// municipalities. GeoNames lists one row per ZIP and post-office area: a whole town ("Laoag City
// 2900"), or one district of a city with several ZIPs ("Binondo 1006", "Diliman 1101"). Its old
// 9-digit PSGC codes don't match today's, so rows are matched by name, then by where the point falls.
//
//   1. NCR rows name their city outright (admin3): match that name.
//   2. The place name is a town name: match it, preferring the town in the row's province.
//   3. Otherwise the place is a district or barangay: take the town its point falls in, but only when
//      that town is in the row's province (GeoNames' points are often estimates).
// Institutional ZIPs (Camp Crame, Asian Development Bank, PO boxes) have no province and are left out.

const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Lower case, no accents or punctuation, common abbreviations spelled out, "City of X" = "X City" = "X". */
export function norm(name) {
  let s = strip(String(name)).toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\bsta\.?\s/g, 'santa ').replace(/\bsto\.?\s/g, 'santo ').replace(/\bgen\.?\s/g, 'general ')
    .replace(/\bpres?\.?\s/g, 'president ').replace(/\bsen\.?\s/g, 'senator ').replace(/\bmt\.?\s/g, 'mount ').replace(/\bgov\.?\s/g, 'governor ')
    .replace(/[.'’`-]/g, ' ').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  s = s.replace(/ cpo\b.*$/, '').replace(/ (city|municipality)$/, '').replace(/^(city|municipality) of /, '');
  return s.replace(/\s+/g, '');
}

/** Province names as GeoNames writes them ("Province of Ilocos Norte") and as PSGC does ("Ilocos Norte"). */
export const normProvince = (name) => norm(String(name).replace(/^Province of /i, ''));

/** Parses GeoNames' tab-separated postal file (country, ZIP, place, admin1-3 names and codes, lat, lon, accuracy). */
export function parseGeonames(text) {
  return text.split('\n').filter((l) => l.trim()).map((line) => {
    const f = line.split('\t');
    return { zip: f[1], place: f[2].trim(), region: f[3], province: f[5], city: f[7], lat: Number(f[9]), lon: Number(f[10]), accuracy: Number(f[11]) || null };
  }).filter((r) => /^\d{4}$/.test(r.zip));
}

/** Edit distance, for one-letter spelling differences (Baliuag/Baliwag, Ozamis/Ozamiz). */
export function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Provinces split or renamed since GeoNames' list was made: a row filed under the key may be in any of these. */
const SPLITS = {
  maguindanao: ['maguindanaodelnorte', 'maguindanaodelsur'],
  maguindanaodelnorte: ['maguindanaodelsur'],
  maguindanaodelsur: ['maguindanaodelnorte'],
  davaodelsur: ['davaooccidental'],
  compostelavalley: ['davaodeoro'],
};

/**
 * Matches GeoNames rows to towns.
 * regions: the PSGC hierarchy (region -> province/district -> city/municipality), as hierarchy() returns it.
 * locate: optional ([lon, lat]) -> town PSGC or null, for district and barangay rows.
 * overrides: { [zip]: town PSGC | null } checked by hand (data/manual/postal-overrides.json); null drops the ZIP.
 * Returns { matched: [{ zip, place, psgc, name, how }], skipped: [...rows], unmatched: [...rows] }.
 */
export function matchZips(rows, regions, locate, overrides = {}) {
  const towns = [];
  for (const r of regions) for (const p of r.children ?? []) for (const t of p.children ?? []) {
    towns.push({ psgc: t.psgc, name: t.name, key: norm(t.name), province: p.psgc, provinceKey: normProvince(p.name), region: r.psgc });
  }
  const byName = new Map();
  for (const t of towns) {
    if (!byName.has(t.key)) byName.set(t.key, []);
    byName.get(t.key).push(t);
  }
  const townOf = new Map(towns.map((t) => [t.psgc, t]));
  for (const [zip, psgc] of Object.entries(overrides)) {
    if (psgc && !townOf.has(psgc)) throw new Error(`postal override ${zip}: no town with PSGC ${psgc}`);
  }
  // GeoNames' NCR "provinces" are districts, so any NCR row counts as the same province as any NCR town.
  const inProvince = (t, row, loose) => {
    const k = normProvince(row.province);
    if (!k) return false;
    if (t.region.startsWith('13')) return /manila|capital/.test(k);
    if (/manila|capital/.test(k)) return false;
    return t.provinceKey === k || (loose && (SPLITS[k] ?? []).includes(t.provinceKey));
  };
  const one = (list) => (list.length === 1 ? list[0] : null);

  const matched = [], skipped = [], unmatched = [];
  for (const row of rows) {
    if (row.zip in overrides) {
      const psgc = overrides[row.zip];
      if (psgc) matched.push({ zip: row.zip, place: row.place, psgc, name: townOf.get(psgc).name, how: 'manual' });
      else skipped.push(row);
      continue;
    }
    if (!row.province) { skipped.push(row); continue; } // institutional ZIPs: no place to put them
    const key = norm(row.place);
    const tiers = [
      ['city', () => (row.city ? one((byName.get(norm(row.city)) ?? []).filter((t) => t.region.startsWith('13'))) : null)],
      ['city', () => (/capital district/i.test(row.province) ? one(byName.get('manila') ?? []) : null)],
      ['name', () => one((byName.get(key) ?? []).filter((t) => inProvince(t, row, false)))],
      ['name', () => one((byName.get(key) ?? []).filter((t) => inProvince(t, row, true)))],
      ['spelling', () => (key.length >= 5 ? one(towns.filter((t) => inProvince(t, row, true) && editDistance(t.key, key) === 1)) : null)],
      ['prefix', () => one(towns.filter((t) => inProvince(t, row, true) && t.key.length >= 6 && key.startsWith(t.key)))],
      // A district or barangay: the town its point falls in. Only GeoNames' better points (accuracy 4+);
      // its estimated ones (1) often sit in the wrong town.
      ['point', () => {
        if (!locate || (row.accuracy ?? 0) < 4 || !Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return null;
        const t = townOf.get(locate([row.lon, row.lat]));
        return t && inProvince(t, row, true) ? t : null;
      }],
    ];
    let hit = null, how = null;
    for (const [h, f] of tiers) { hit = f(); if (hit) { how = h; break; } }
    if (hit) matched.push({ zip: row.zip, place: row.place, psgc: hit.psgc, name: hit.name, how });
    else unmatched.push(row);
  }
  return { matched, skipped, unmatched };
}

/** Cleans a post-office area name for display: "Manila CPO - Ermita" -> "Ermita", "Makati CPO (Inc. ...)" -> "Makati". */
export function areaLabel(place) {
  let s = place.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const dash = /\bCPO\s*-\s*(.+)$/i.exec(s);
  if (dash) s = dash[1];
  return s.replace(/\s+CPO\b/i, '').replace(/\s+/g, ' ').trim();
}

/**
 * Groups matched rows by town. towns[psgc] = [[zip, area], ...] sorted by ZIP; area is '' when the row
 * names the town itself. One ZIP per town needs no area; several get the post-office area names.
 */
export function postalDoc(matched, meta) {
  const towns = {};
  for (const m of matched) {
    const isTown = norm(m.place) === norm(m.name);
    const area = isTown ? '' : areaLabel(m.place);
    const list = (towns[m.psgc] ??= []);
    const same = list.find(([z]) => z === m.zip);
    if (same) { if (area && !same[1].split(', ').includes(area)) same[1] = same[1] ? `${same[1]}, ${area}` : area; }
    else list.push([m.zip, area]);
  }
  const sorted = Object.fromEntries(Object.keys(towns).sort().map((k) => [k, towns[k].sort((a, b) => a[0].localeCompare(b[0]))]));
  return { ...meta, towns: sorted };
}
