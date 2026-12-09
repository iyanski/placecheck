// Turns the site's report data into compact JSON for AI assistants: no geometry, no raw OSM tags,
// every figure with its year, unit and source, and caveats stated next to the numbers they qualify.
// Section order follows the site: what's nearby first, hazards and crime last.
import type { Area, AreaChain } from '../src/lib/boundaries';
import type { ReportParts, Loadable } from '../src/lib/report';
import { HAZARD_LAYERS } from '../src/lib/hazards';
import { by, nearest, noiseEstimate, RADIUS_M, type Poi, type PoiGroup } from '../src/lib/osm';
import { regionUrl, placeUrl, type Metric, type PopRow } from '../src/lib/crimewatch';
import { LOW_PRECISION_CV, type Poverty } from '../src/lib/poverty';
import type { Housing } from '../src/lib/housing';
import { HEALTH_RADIUS_M, HOSPITAL_SEARCH_M, type HealthFacility, type HealthNearby } from '../src/lib/health';
import type { BgyCensus } from '../src/lib/census';
import { per10k, type FacilityView, type Facilities } from '../src/lib/facilities';
import { goodOrFair, PM25_GUIDE, type Air } from '../src/lib/air';
import { AQI_BANDS, type LiveAir } from '../src/lib/waqi';
import { AIR_SRC, BOUNDARY_SRC, CENSUS_SRC, CW_SRC, HEALTH_SRC, NOAH_SRC, OSM_SRC, POSTAL_SRC, RPPI_SRC, SAE_SRC } from '../src/lib/sources';
import type { ZipArea } from '../src/lib/postal';
import { BIR_SRC, GROUPS, isStale, type Group, type Summary, type ZonalHere } from '../src/lib/zonal';

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const m = (n: number) => Math.round(n);

export const areaRef = (a?: Area) => a && { psgc: a.psgc, name: a.name, kind: a.kind, areaKm2: round(a.areaKm2), ...(a.approximate && { approximate: true }) };

export const location = (c: AreaChain) => ({
  region: areaRef(c.region),
  province: areaRef(c.province),
  municity: areaRef(c.municity),
  barangay: areaRef(c.barangay),
});

const poiRef = (p?: Poi) => p && { name: p.name ?? null, distanceM: m(p.distance), lat: round(p.lat, 6), lon: round(p.lon, 6) };

const AMENITY_GROUPS: PoiGroup[] = ['market', 'supermarket', 'mall', 'food', 'bank', 'pharmacy', 'worship', 'police', 'fire'];

export function amenities(pois: Poi[]) {
  return {
    radiusM: RADIUS_M,
    counts: Object.fromEntries(AMENITY_GROUPS.map((g) => [g, by(pois, g).length])),
    nearest: Object.fromEntries(AMENITY_GROUPS.flatMap((g) => { const p = nearest(pois, g); return p ? [[g, poiRef(p)]] : []; })),
    note: 'Mapped in OpenStreetMap within walking distance (1 km). Coverage is thorough in big cities and patchy elsewhere, so a low count can mean unmapped rather than absent.',
  };
}

export function schools(pois: Poi[], max = 10) {
  const list = (g: PoiGroup) => by(pois, g).slice(0, max).map(poiRef);
  return { radiusM: RADIUS_M, basic: { count: by(pois, 'school').length, nearest: list('school') }, higher: { count: by(pois, 'college').length, nearest: list('college') } };
}

const healthRef = (f: HealthFacility) => ({
  name: f.name, kind: f.kind, distanceM: m(f.distance), ...(f.ownership && { ownership: f.ownership }), ...(f.speciality && { speciality: f.speciality }),
  lat: round(f.lat, 6), lon: round(f.lon, 6),
});

export function health(h: HealthNearby, max = 15) {
  return {
    radiusM: HEALTH_RADIUS_M,
    nearestHospital: h.nearestHospital ? healthRef(h.nearestHospital) : null,
    counts: h.counts,
    nearest: h.list.slice(0, max).map(healthRef),
    note: `Hospitals, clinics, birthing homes, health centres (rural health units) and barangay health stations within ${HEALTH_RADIUS_M / 1000} km, from UP WebGIS critical facilities and OpenStreetMap merged; nearestHospital looks up to ${HOSPITAL_SEARCH_M / 1000} km. Kind is read from the name and OSM tags. ownership is given only when known (OSM operator type, LGU-run health centres and stations, or a provincial, district, city or municipal hospital name). Listings can be out of date; no bed counts, emergency rooms or opening hours.`,
  };
}

export function transport(pois: Poi[]) {
  const mode = (g: PoiGroup) => ({ count: by(pois, g).length, nearest: poiRef(nearest(pois, g)) ?? null });
  return {
    radiusM: RADIUS_M,
    rail: mode('rail'),
    bus: mode('bus'),
    ferry: mode('ferry'),
    airport: poiRef(nearest(pois, 'airport')) ?? null,
    note: 'Bus stops and terminals as mapped in OpenStreetMap; jeepney and UV Express routes are mostly not mapped. Airports only within the map tiles read around the point.',
  };
}

export function noise(pois: Poi[]) {
  return { ...noiseEstimate(pois), note: 'A heuristic from distance to major roads, rail stations, airports and nightlife, not a measurement.' };
}

export function people(census?: BgyCensus, cw?: PopRow) {
  const b = census?.barangay;
  return {
    census: census && {
      year: census.year,
      barangay: b && { ...b, rankInCity: census.rank, barangaysInCity: census.count, ...(census.matchedBy === 'name' && { matchedByName: true }) },
      municity: census.city,
    },
    growth: cw && {
      pop2015: cw.pop2015, pop2020: cw.pop2020, pop2024: cw.pop2024, growth2020to2024Pct: cw.growth,
      crimewatchUrl: placeUrl(cw.slug),
      ...(cw.suspect && { suspect: 'CrimeWatch shows identical figures for several towns with this name; treat these as unreliable.' }),
    },
  };
}

export function poverty(p?: Poverty, scope = 'city or municipality') {
  if (!p) return undefined;
  const [inc, cv, lo, hi] = p.latest.est;
  return {
    scope,
    year: p.latest.year,
    incidencePct: inc,
    ci90Pct: lo != null && hi != null ? [lo, hi] : null,
    coefficientOfVariationPct: cv,
    ...(cv != null && cv > LOW_PRECISION_CV && { lowPrecision: `PSA treats estimates with a coefficient of variation above ${LOW_PRECISION_CV}% as less reliable.` }),
    lessPoorThanSharePct: round(p.lessPoorThan * 100, 0),
    comparedWith: p.peers,
    series: p.series.map((s) => ({ year: s.year, incidencePct: s.est[0] })),
    ...(p.fromDistricts && { note: 'Average of the city’s district estimates, weighted by 2020 population.' }),
    ...(p.hucOnly2018 && { note: 'PSA has only published 2018 estimates for highly urbanised cities so far.' }),
    definition: 'Share of the population below the official poverty threshold (PSA small area estimates).',
  };
}

export function housing(h?: Housing) {
  if (!h) return undefined;
  const area = (a: Housing['area']) => ({ name: a.name, medianPricePhp: a.median, yoyPct: a.yoy, qoqPct: a.qoq, ...(a.covers && { covers: a.covers }) });
  return { quarter: h.quarter, bspArea: area(h.area), philippines: area(h.national), basis: h.basis, sourceUrl: h.sourceUrl, note: 'BSP publishes prices for five broad areas only, not per city.' };
}

const ZONAL_KEY: Record<Group, string> = { res: 'residential', com: 'commercial', ind: 'industrial', agr: 'agricultural', all: 'allLand' };

/** Zonal values per m² by land class: median, average, range and how many schedule entries. */
const perSqm = (s: Summary) => Object.fromEntries(GROUPS.filter((g) => s[g]).map((g) => {
  const [average, median, min, max, entries] = s[g]!;
  return [ZONAL_KEY[g], { medianPhp: median, averagePhp: average, minPhp: min, maxPhp: max, entries }];
}));

export function zonal(z?: ZonalHere, barangayName?: string) {
  if (!z) return undefined;
  const { town, barangay: b } = z;
  return {
    scope: b ? 'barangay' : 'city or municipality',
    ...(b && { barangay: { name: b.name, psgc: b.psgc, perSqm: perSqm(b.s) } }),
    ...(!b && barangayName && { barangayNotListed: `BIR’s schedule lists nothing under ${barangayName}; these are the figures for the whole city or municipality.` }),
    municity: { name: town.name, psgc: town.code, perSqm: perSqm(town.s), entries: town.e, entriesNotOnOneBarangay: town.u },
    schedule: { newestYear: town.y ?? null, inForce: town.src.map((x) => ({ departmentOrder: x.do || null, rdo: x.rdo, url: x.url })) },
    ...(isStale(town.y) && { stale: `The newest schedule in force is from ${town.y}; BIR is meant to revise each town’s schedule every three years, so current land values are likely higher.` }),
    note: 'BIR zonal values: the value per m² of land BIR sets street by street or zone by zone as the floor for taxes on sales and transfers. Not market prices, and usually below them. Figures summarise the schedule’s entries; condominium units and parking slots are excluded.',
  };
}

export function facilities(v?: FacilityView) {
  if (!v) return undefined;
  const f = (x: Facilities) => ({
    schools: x.schools, hospitals: x.hospitals, healthFacilities: x.health, shopsAndServices: x.services, population2020: x.pop ?? null,
    per10k: x.pop ? { schools: round(per10k(x.schools, x.pop)!), hospitals: round(per10k(x.hospitals, x.pop)!, 2), healthFacilities: round(per10k(x.health, x.pop)!) } : null,
  });
  return { name: v.name, here: f(v.here), compare: v.compare.map((c) => ({ name: c.name, ...f(c.f) })), note: 'Counts of what is mapped (OpenStreetMap schools and shops) or listed (UP WebGIS health facilities) for the whole area.' };
}

export function air(a?: Air) {
  if (!a) return undefined;
  const p = a.point;
  const levels = ['good', 'fair', 'moderate', 'poor', 'veryPoor'];
  return {
    period: { from: a.months[0], to: a.months.at(-1) },
    point: { town: p.town, psgc: p.psgc, lat: p.lat, lon: p.lon, distanceKm: round(a.km), inSameCityOrMunicipality: a.sameTown },
    goodOrFairPctOfHours: goodOrFair(p),
    pctOfHoursByLevel: Object.fromEntries(levels.map((k, i) => [k, p.levels[i]])),
    meanUgM3: { pm2_5: p.pm2_5, pm10: p.pm10, no2: p.no2, o3: p.o3, so2: p.so2, co: p.co },
    pm25AnnualGuidelineUgM3: { denr: PM25_GUIDE.denr, who: PM25_GUIDE.who },
    monthlyPm25UgM3: Object.fromEntries(a.months.map((m, i) => [m, p.monthly[i]])),
    hoursWithReadings: p.hours,
    scale: 'OpenWeather air quality index: 1 good, 2 fair, 3 moderate, 4 poor, 5 very poor (PM2.5 under 10, 10-25, 25-50, 50-75, 75+ µg/m³).',
    note: 'Modelled hourly air quality from the OpenWeather Air Pollution API for one sampled point, not ground monitor readings; it describes the general air of the area, not a street. The model works at a scale of tens of kilometres, so neighbouring towns often share figures.' + (a.sameTown ? '' : ' The place has no point of its own; this is the nearest one.'),
    sourceUrl: a.sourceUrl,
  };
}

export function liveAir(l?: LiveAir) {
  if (!l) return undefined;
  return {
    usAqi: l.aqi, level: AQI_BANDS[l.band].label, dominantPollutant: l.dominant, pollutantSubIndices: l.pollutants,
    station: { name: l.station.name, distanceKm: round(l.station.km), url: l.station.url }, observed: l.time,
    attribution: ['World Air Quality Index Project', ...l.attributions.map((a) => a.name).filter((n) => !/World Air Quality/i.test(n))],
    note: 'Live reading from the nearest monitoring station (US EPA AQI scale). Credit the World Air Quality Index Project and the originating agency when relaying it.',
  };
}

export function hazards(h: ReportParts['hazards']) {
  if (h.state !== 'ok') return undefined;
  return {
    atPoint: h.value.map((r) => {
      const L = HAZARD_LAYERS.find((l) => l.key === r.key)!;
      // A layer that failed to load is unknown, never "none mapped".
      if (r.error) return { hazard: r.key, label: L.label, level: null, class: 'Unknown: the hazard map could not be read' };
      return { hazard: r.key, label: L.label, level: r.level, class: r.level ? L.levels[r.level] : 'None mapped', ...(r.detail && { detail: r.detail }) };
    }),
    scale: '0 none mapped, 1 low, 2 medium, 3 high, null unknown',
    note: '“None mapped” means no Project NOAH hazard area covers this point; NOAH maps are province-level studies, so it is not a guarantee of safety. Earthquake, liquefaction and volcanic hazards are on PHIVOLCS HazardHunterPH (https://hazardhunter.georisk.gov.ph/), which has no open API. Air quality is under `airQuality`.',
  };
}

export function crime(metrics: Metric[] | undefined, region: { psgc: string; name: string }) {
  if (!metrics) return undefined;
  return {
    scope: `Region: ${region.name}`,
    indicators: metrics.map((x) => ({ id: x.id, label: x.label, year: x.year, value: x.value, unit: x.unit, philippines: x.national ?? null, ...(x.caveat && { caveat: x.caveat }) })),
    crimewatchUrl: regionUrl(region.psgc),
    note: 'The PNP publishes open crime data only down to the region, so this describes the whole region, not this neighbourhood.',
  };
}

export const SOURCES = [OSM_SRC, HEALTH_SRC, CENSUS_SRC, CW_SRC, SAE_SRC, RPPI_SRC, BIR_SRC, AIR_SRC, NOAH_SRC, BOUNDARY_SRC, POSTAL_SRC].map((s) => ({ name: s.label, url: s.href }));
export const POSTAL_SOURCE = { name: POSTAL_SRC.label, url: POSTAL_SRC.href };

/** A town's ZIP codes: [{ zip, postOfficeArea? }], the area only for towns with several. */
export function zipCodes(list?: ZipArea[]) {
  if (!list?.length) return undefined;
  return list.map((z) => ({ zip: z.zip, ...(z.area && { postOfficeArea: z.area }) }));
}

/** Value of a part, or undefined; failures are collected for the response's `unavailable` list. */
export function take<T>(l: Loadable<T>, name: string, errors: Record<string, string>): T | undefined {
  if (l.state === 'ok') return l.value;
  if (l.state === 'error') errors[name] = publicError(l.error);
  return undefined;
}

/** Error text safe to hand to a client: no query strings (they can carry keys or the user's address). */
export const publicError = (msg: string) =>
  msg === 'fetch failed' || /aborted/i.test(msg) ? 'The source did not respond' : msg.replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1').slice(0, 300);
