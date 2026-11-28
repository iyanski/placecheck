// Figures for the home page map: population and poverty incidence per province/district and per
// city/municipality, so the browser needs one small file rather than the census index and the
// poverty document.
//
// PSA publishes poverty estimates for cities and municipalities only. A province figure here is the
// average of its towns' estimates weighted by 2020 population, for the latest year that covers at
// least half the province's people (highly urbanised cities only have 2018). It is labelled as such
// in the app and is not PSA's own provincial estimate.

import { normName } from './poverty.mjs';

const r1 = (v) => Math.round(v * 10) / 10;

/** towns: [{ pop, pi: { year: incidence } }]. Returns [pop, incidence, year, share of pop covered] or [pop]. */
export function aggregate(towns) {
  const pop = towns.reduce((t, m) => t + (m.pop ?? 0), 0);
  if (!pop) return [0];
  const years = [...new Set(towns.flatMap((m) => Object.keys(m.pi ?? {})))].map(Number).sort((a, b) => b - a);
  for (const y of years) {
    const has = towns.filter((m) => m.pop && m.pi?.[y] != null);
    const covered = has.reduce((t, m) => t + m.pop, 0);
    if (covered / pop >= 0.5) return [pop, r1(has.reduce((t, m) => t + m.pi[y] * m.pop, 0) / covered), y, Math.round((covered / pop) * 100) / 100];
  }
  return [pop];
}

/** regions: hierarchy; census: pop2020 index; poverty: sae.json document. */
export function buildMapDoc(regions, census, poverty, meta) {
  const towns = {}, provinces = {}, all = [];
  const missing = [];
  // The census predates some PSGC changes (Maguindanao split into Norte and Sur in 2022), so a code
  // that isn't in the census falls back to the one census entry in the same region with that name.
  const norm = normName; // drops brackets and "City of": "Shariff Aguak (Maganoy)" -> shariffaguak
  const byName = new Map();
  for (const [c, v] of Object.entries(census)) { const k = c.slice(0, 2) + norm(v.name); byName.set(k, byName.has(k) ? null : c); }
  const censusCode = (m) => (census[m.psgc] ? m.psgc : byName.get(m.psgc.slice(0, 2) + norm(m.name)) ?? null);
  for (const r of regions) for (const p of r.children) {
    const list = [];
    for (const m of p.children) {
      const cc = censusCode(m);
      const pop = cc ? census[cc].total : undefined;
      const est = poverty.areas[m.psgc]?.est ?? (cc && poverty.areas[cc]?.est) ?? {};
      const pi = Object.fromEntries(Object.entries(est).filter(([, e]) => e?.[0] != null).map(([y, e]) => [y, e[0]]));
      if (pop == null) missing.push(`${m.name} (${m.psgc})`);
      const t = { pop, pi };
      list.push(t);
      const y = Math.max(...Object.keys(pi).map(Number));
      towns[m.psgc] = Number.isFinite(y) ? [pop ?? null, pi[y], y] : [pop ?? null];
    }
    provinces[p.psgc] = aggregate(list);
    all.push(...list);
  }
  return {
    doc: { ...meta, years: poverty.years, national: aggregate(all), provinces, towns },
    missing,
  };
}
