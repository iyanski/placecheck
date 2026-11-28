// BSP Residential Property Price Index: assigns every city and municipality to one of BSP's five
// areas (NCR, Balance GMA, Metro Cebu, Metro Mindanao, Other areas) using the coverage table in the
// report, so a page can show its area's median prices and price change. Pure; no I/O.
import { normName, similar } from './poverty.mjs';

/**
 * src: data/manual/bsp-rppi.json. census: pop2020 index { psgc: { name } }.
 * Returns { doc, problems } where doc.members maps psgc -> area id for every non-"other" place.
 */
export function buildHousingDoc(src, census) {
  const codes = Object.keys(census);
  const members = {};
  const problems = [];
  const add = (psgc, area) => {
    if (members[psgc] && members[psgc] !== area) problems.push(`${census[psgc].name} (${psgc}) is in both ${members[psgc]} and ${area}`);
    members[psgc] = area;
  };
  const byName = (region, entry, area) => {
    const [name, prefix] = entry.split('@'); // "Danao@07022": only within that province code
    if (prefix) region = prefix;
    const want = normName(name);
    const inRegion = codes.filter((c) => c.startsWith(region));
    let hits = inRegion.filter((c) => normName(census[c].name) === want);
    // "Samal" is "Island Garden City of Samal"; allow a containing name when nothing matches exactly.
    if (!hits.length) hits = inRegion.filter((c) => normName(census[c].name).includes(want) || similar(normName(census[c].name), want) >= 0.85);
    if (hits.length === 1) add(hits[0], area);
    else problems.push(`${area}: "${name}" in region ${region} matched ${hits.length ? hits.map((c) => `${census[c].name} (${c})`).join(', ') : 'nothing'}`);
  };

  for (const [id, a] of Object.entries(src.areas)) {
    if (id === 'ncr') codes.filter((c) => c.startsWith('13')).forEach((c) => add(c, id));
    for (const p of Object.values(a.provinces ?? {})) codes.filter((c) => c.slice(0, 5) === p.slice(0, 5)).forEach((c) => add(c, id));
    for (const c of a.include ?? []) census[c] ? add(c, id) : problems.push(`${id}: ${c} is not a current city or municipality`);
    for (const g of [...(a.members ? [{ region: a.region, members: a.members }] : []), ...(a.groups ?? [])]) for (const n of g.members) byName(g.region, n, id);
  }

  const areas = Object.fromEntries(Object.entries(src.areas).map(([id, a]) => [id, {
    name: a.name, yoy: a.yoy, qoq: a.qoq, median: a.median, ...(a.covers && { covers: a.covers }),
    ...(id !== 'ph' && id !== 'other' && { places: Object.values(members).filter((m) => m === id).length }),
  }]));
  return {
    doc: { source: src.title, publisher: src.publisher, sourceUrl: src.report, quarter: src.quarter, basis: src.basis, areas, members },
    problems,
  };
}
