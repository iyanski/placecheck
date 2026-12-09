// PlaceCheck as an MCP server: the same data and code as the website, as tools an AI assistant can call.
// Transport-agnostic; mcp/http.ts serves it over Streamable HTTP (Vercel, local dev), mcp/stdio.ts locally.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { reportFor } from '../src/lib/report';
import { inPhilippines } from '../src/lib/geocode';
import { povertyFor } from '../src/lib/poverty';
import { housingFor } from '../src/lib/housing';
import { zonalFor } from '../src/lib/zonal';
import { airForTown } from '../src/lib/air';
import { liveAirEnabled } from '../src/lib/waqi';
import { facilitiesFor, loadFacilityDocs } from '../src/lib/facilities';
import { regionalCrime, populationFor } from '../src/lib/crimewatch';
import { censusIndex } from '../src/lib/directory';
import type { Area, AreaChain } from '../src/lib/boundaries';
import { placesUrl } from '../src/lib/urls';
import { parseZip, placesForZip, zipsFor } from '../src/lib/postal';
import { findAddress, geocoderName, type GeoHit } from './geocoder';
import { censusDoc, placeByPsgc, searchPlaces, isPsgc, type PlaceEntry, type PlaceRef } from './places';
import * as S from './summaries';

export const VERSION = '0.1.0';

const INSTRUCTIONS = `PlaceCheck answers "what is it like to live here?" for any address in the Philippines, with every figure traced to an open source.
- For an address or landmark, call get_area_report with the address (or lat/lon). It covers schools, amenities and transport within 1 km, noise, the barangay's population, poverty, housing prices, BIR zonal values for the barangay, facilities in the city, air quality over the last 12 months, flood/landslide/storm-surge hazards at the point and regional crime.
- For a named city, municipality, province, region or barangay without an address, call search_places, then get_place_profile with its PSGC code.
- For a ZIP code, or a town's ZIP codes, call lookup_zip_code.
- Crime data stops at the region (that is all the PNP publishes). Cite sources and caveats when you relay figures, and lead with schools, amenities and transport before hazards and crime.`;

const siteUrl = () => (process.env.SITE_URL || 'https://placecheck.bettergov.ph').replace(/\/+$/, '');

const json = (value: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] });

const geocodeFailed = (e: unknown) => `Address search is unavailable right now (${S.publicError((e as Error).message)}). Pass lat and lon instead, or try again shortly.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

const placeOut = (p: PlaceEntry) => ({
  psgc: p.psgc, name: p.name, kind: p.kind, level: p.level,
  ...(p.municity && p.level === 'barangay' && { municity: { psgc: p.municity.psgc, name: p.municity.name } }),
  ...(p.province && p.level !== 'province' && { province: { psgc: p.province.psgc, name: p.province.name } }),
  ...(p.level !== 'region' && { region: { psgc: p.region.psgc, name: p.region.name } }),
});

/** Enough of an AreaChain for the name-joined CrimeWatch lookup, from directory entries (no geometry). */
const asArea = (r: PlaceRef, level: Area['level']): Area => ({ level, psgc: r.psgc, name: r.name, kind: r.kind, areaKm2: 0, geometry: { type: 'Point', coordinates: [0, 0] }, approximate: false });

export function createServer(): McpServer {
  const server = new McpServer({ name: 'placecheck', title: 'PlaceCheck', version: VERSION, websiteUrl: 'https://github.com/iyanski/placecheck' }, { instructions: INSTRUCTIONS });

  server.registerTool('geocode_address', {
    title: 'Find an address in the Philippines',
    description: `Turns a Philippine address, landmark or "lat, lon" pair into coordinates (${geocoderName()}). Returns up to \`limit\` candidates with how precisely each pins the address (exact, street or area). Use it when an address is ambiguous; get_area_report geocodes on its own.`,
    inputSchema: { query: z.string().min(2).max(300).describe('Address, landmark or "14.5995, 120.9842"'), limit: z.number().int().min(1).max(10).optional().describe('Default 5') },
    annotations: READ_ONLY,
  }, async ({ query, limit }) => {
    let hits: GeoHit[];
    try { hits = await findAddress(query, limit ?? 5); } catch (e) { return fail(geocodeFailed(e)); }
    return json({ query, candidates: hits, ...(!hits.length && { note: 'No match in the Philippines. Try adding the city or province, or pass coordinates.' }) });
  });

  server.registerTool('get_area_report', {
    title: 'Area report for an address or point',
    description: 'Everything PlaceCheck knows about one spot in the Philippines: schools, amenities and transport within 1 km (OpenStreetMap), hospitals, clinics and health centres within 2 km with the nearest hospital (UP WebGIS and OpenStreetMap), a noise estimate, the 2020 census for its barangay, city poverty incidence (PSA), BSP housing prices, BIR zonal values per m² for the barangay and its city (residential, commercial, industrial, agricultural), facility counts for the city, air quality over the last 12 months (OpenWeather, modelled, nearest sampled point within 25 km) and, where configured, the nearest monitoring station’s live reading (WAQI), Project NOAH flood/landslide/debris-flow/storm-surge hazard at the exact point, and regional crime (CrimeWatch). Pass either an address or lat and lon. Takes a few seconds; sections that fail are listed under `unavailable`.',
    inputSchema: {
      address: z.string().min(2).max(300).optional().describe('Address or landmark; the best match is used'),
      lat: z.number().min(4).max(22).optional(),
      lon: z.number().min(116).max(128).optional(),
    },
    annotations: READ_ONLY,
  }, async ({ address, lat, lon }) => {
    let point: { lat: number; lon: number }, place: GeoHit | undefined;
    if (lat != null && lon != null) point = { lat, lon };
    else if (address) {
      try { [place] = await findAddress(address, 1); } catch (e) { return fail(geocodeFailed(e)); }
      if (!place) return fail(`No match in the Philippines for "${address}". Add the city or province, or pass lat and lon.`);
      point = { lat: place.lat, lon: place.lon };
    } else return fail('Pass an address, or both lat and lon.');
    if (!inPhilippines(point)) return fail('That point is outside the Philippines.');

    const parts = await reportFor(point);
    const errors: Record<string, string> = {};
    const chain = S.take(parts.areas, 'location', errors);
    if (!chain) return fail(errors.location ?? 'This point is outside Philippine boundaries.');
    const pois = S.take(parts.pois, 'nearby', errors);
    const care = S.take(parts.health, 'hospitals and clinics', errors);
    const census = S.take(parts.census, 'people', errors);
    const cwPop = S.take(parts.population, 'population growth', errors);
    const pov = S.take(parts.poverty, 'poverty', errors);
    const home = S.take(parts.housing, 'housing', errors);
    const land = S.take(parts.zonal, 'zonal values', errors);
    const crime = S.take(parts.crime, 'crime', errors);
    const airQ = S.take(parts.air, 'air quality', errors);
    const live = S.take(parts.liveAir, 'live air quality', errors);
    if (parts.hazards.state === 'error') errors.hazards = S.publicError(parts.hazards.error);
    else if (parts.hazards.state === 'ok' && parts.hazards.value.every((h) => h.error)) errors.hazards = 'The hazard maps did not respond';
    const zipCodes = chain.municity ? await zipsFor(chain.municity.psgc).catch((e: Error) => { errors['ZIP codes'] = S.publicError(e.message); return undefined; }) : undefined;
    const fac = chain.municity
      ? await facilitiesFor('municity', chain.municity.psgc, chain.municity.name, chain.province && { psgc: chain.province.psgc, name: chain.province.name }).catch((e: Error) => { errors.facilities = S.publicError(e.message); return undefined; })
      : undefined;
    const site = siteUrl();
    return json({
      point: { ...point, ...(place && { matched: place.label, precision: place.precision, geocoder: place.source }) },
      location: S.location(chain),
      zipCodes: S.zipCodes(zipCodes),
      ...(site && { placecheckUrl: `${site}/?${new URLSearchParams({ q: place?.label ?? `${point.lat}, ${point.lon}`, lat: point.lat.toFixed(6), lon: point.lon.toFixed(6) })}` }),
      schools: pois && S.schools(pois),
      healthCare: care && S.health(care),
      amenities: pois && S.amenities(pois),
      transport: pois && S.transport(pois),
      noise: pois && S.noise(pois),
      people: S.people(census, cwPop),
      poverty: S.poverty(pov),
      housing: S.housing(home),
      zonalValues: S.zonal(land, chain.barangay?.name),
      cityFacilities: S.facilities(fac),
      airQuality: S.air(airQ) ?? (parts.air.state === 'ok' ? { note: 'No air quality point within 25 km; the dataset covers about 140 places, mostly cities.' } : undefined),
      ...(liveAirEnabled() && { airQualityNow: S.liveAir(live) ?? (parts.liveAir.state === 'ok' ? { note: 'No monitoring station reports within 25 km right now.' } : undefined) }),
      hazards: S.hazards(parts.hazards),
      crime: S.crime(crime, chain.region),
      ...(Object.keys(errors).length && { unavailable: errors }),
      sources: S.SOURCES,
    });
  });

  server.registerTool('search_places', {
    title: 'Search Philippine places by name',
    description: 'Finds regions, provinces, cities, municipalities and barangays by name (or a city by its 4-digit ZIP code) and returns their PSGC codes and parents. Narrow with commas: "San Isidro, Nueva Ecija", or "Lahug, Cebu City" for a barangay (barangays are only searched inside the city named after the comma).',
    inputSchema: {
      query: z.string().min(2).max(200),
      level: z.enum(['region', 'province', 'municity', 'barangay']).optional().describe('municity = city or municipality'),
      limit: z.number().int().min(1).max(50).optional().describe('Default 10'),
    },
    annotations: { ...READ_ONLY, openWorldHint: false },
  }, async ({ query, level, limit }) => {
    const zip = parseZip(query);
    if (zip) {
      const towns = await placesForZip(zip);
      return json({ query, zip, results: towns.map((t) => ({ psgc: t.psgc, name: t.name, kind: 'City or municipality', level: 'municity', ...(t.area && { postOfficeArea: t.area }), province: t.province, region: t.region })) });
    }
    if (isPsgc(query)) {
      const p = await placeByPsgc(query);
      return json({ query, results: p ? [placeOut(p)] : [] });
    }
    const results = await searchPlaces(query, { level, limit });
    return json({ query, results: results.map(placeOut) });
  });

  server.registerTool('get_place_profile', {
    title: 'Profile of a city, municipality, province, region or barangay',
    description: 'Area-wide figures for a PSGC code (from search_places): ZIP codes of a city or municipality, population and age (2020 census), poverty incidence, BSP housing prices, BIR zonal values per m² (city or municipality, and barangay), counts of schools, hospitals, health facilities and shops per 10,000 people compared with the province and the Philippines, air quality for a city or municipality the air quality dataset samples, and regional crime. For a barangay, its census figures within its city. No point-level hazards or walking-distance amenities; use get_area_report for an address.',
    inputSchema: { psgc: z.string().regex(/^\d{9,10}$/).describe('9 or 10-digit PSGC code') },
    annotations: READ_ONLY,
  }, async ({ psgc }) => {
    const p = await placeByPsgc(psgc);
    if (!p) return fail(`No place with PSGC ${psgc}. Use search_places to find codes.`);
    const errors: Record<string, string> = {};
    const soft = <T,>(name: string, f: () => Promise<T>) => f().catch((e: Error) => { errors[name] = S.publicError(e.message); return undefined; });
    const town = p.municity;
    const province = p.province && { psgc: p.province.psgc, name: p.province.name };

    const [crime, pov, home, fac, census, cw, popDocs, airQ, zipCodes, land] = await Promise.all([
      soft('crime', () => regionalCrime(p.region.psgc)),
      town ? soft('poverty', () => povertyFor(town.psgc)) : undefined,
      town ? soft('housing', () => housingFor(town.psgc)) : undefined,
      p.level === 'barangay' ? undefined : soft('facilities', () => facilitiesFor(p.level as 'region' | 'province' | 'municity', p.psgc, p.name, province)),
      town ? soft('people', () => censusDoc(town.psgc)) : undefined,
      town ? soft('population growth', () => populationFor({ region: asArea(p.region, 'region'), province: p.province && asArea(p.province, 'province'), municity: asArea(town, 'municity') } as AreaChain)) : undefined,
      p.level === 'province' || p.level === 'region' ? soft('people', () => Promise.all([loadFacilityDocs(), censusIndex()])) : undefined,
      p.level === 'municity' ? soft('air quality', () => airForTown(p.psgc)) : undefined,
      town ? soft('ZIP codes', () => zipsFor(town.psgc)) : undefined,
      town ? soft('zonal values', () => zonalFor(town.psgc, p.level === 'barangay' ? p.psgc : undefined)) : undefined,
    ]);

    let people: unknown;
    if (census) {
      const list = Object.entries(census.barangays);
      const b = p.level === 'barangay' ? census.barangays[p.psgc] : undefined;
      const rank = b ? list.map(([, x]) => x.total).sort((x, y) => y - x).indexOf(b.total) + 1 : undefined;
      people = { year: census.year, ...(b && { barangay: { ...b, rankInCity: rank, barangaysInCity: list.length } }), municity: { name: census.municity.name, ...census.totals, barangays: list.length }, ...S.people(undefined, cw) };
    } else if (popDocs) {
      const [[, pop], index] = popDocs;
      const total = p.level === 'province' ? pop.provinces[p.psgc]?.[0] : Object.entries(pop.provinces).filter(([k]) => k.slice(0, 2) === p.psgc.slice(0, 2)).reduce((s, [, v]) => s + v[0], 0);
      const towns = Object.entries(index).filter(([k]) => k.startsWith(p.psgc.slice(0, p.level === 'province' ? 5 : 2))).length;
      people = { year: 2020, population: total ?? null, citiesAndMunicipalities: towns };
    }
    let provincePoverty: unknown;
    if (p.level === 'province' && popDocs) {
      const row = popDocs[0][1].provinces[p.psgc];
      if (row?.[1] != null) provincePoverty = { scope: 'province', year: row[2], incidencePct: row[1], populationCoveredPct: Math.round(row[3] * 100), note: 'Population-weighted average of the town estimates, not a PSA provincial estimate.' };
    }
    const site = siteUrl();
    const codes = [p.region.psgc, p.province?.psgc, town?.psgc];
    return json({
      place: placeOut(p),
      ...(site && p.level !== 'barangay' && { placecheckUrl: site + placesUrl(...codes) }),
      people,
      zipCodes: S.zipCodes(zipCodes),
      facilities: S.facilities(fac),
      poverty: S.poverty(pov) ?? provincePoverty,
      housing: S.housing(home),
      zonalValues: S.zonal(land, p.level === 'barangay' ? p.name : undefined),
      airQuality: S.air(airQ),
      crime: S.crime(crime, p.region),
      ...(Object.keys(errors).length && { unavailable: errors }),
      sources: S.SOURCES,
    });
  });

  server.registerTool('lookup_zip_code', {
    title: 'Philippine ZIP codes',
    description: 'Either the city or municipality a 4-digit ZIP code belongs to (with the post office area for cities that have several, such as Metro Manila and Davao), or every ZIP code of a city or municipality by PSGC code. From GeoNames (CC BY 4.0), following the PHLPost list; institutional ZIP codes (camps, agencies, PO boxes) are not included.',
    inputSchema: {
      zip: z.string().regex(/^\d{4}$/).optional().describe('A 4-digit ZIP code'),
      psgc: z.string().regex(/^\d{9,10}$/).optional().describe('City or municipality PSGC code from search_places'),
    },
    annotations: { ...READ_ONLY, openWorldHint: false },
  }, async ({ zip, psgc }) => {
    const site = siteUrl();
    if (zip) {
      const towns = await placesForZip(zip);
      if (!towns.length) return fail(`No city or municipality in the ZIP code list has ${zip}. It may be an institutional ZIP code, or not in GeoNames' list.`);
      return json({ zip, places: towns.map((t) => ({ psgc: t.psgc, name: t.name, ...(t.area && { postOfficeArea: t.area }), province: t.province, region: t.region, ...(site && { placecheckUrl: site + placesUrl(t.region.psgc, t.province.psgc, t.psgc) }) })), source: S.POSTAL_SOURCE });
    }
    if (psgc) {
      const p = await placeByPsgc(psgc);
      const town = p?.municity;
      if (!p || !town) return fail(`No city or municipality with PSGC ${psgc}. Use search_places to find codes.`);
      return json({ place: placeOut({ ...town, region: p.region, province: p.province, level: 'municity' }), zipCodes: S.zipCodes(await zipsFor(town.psgc)) ?? [], source: S.POSTAL_SOURCE });
    }
    return fail('Pass a 4-digit zip, or a city or municipality psgc.');
  });

  server.registerTool('list_barangays', {
    title: 'Barangays of a city or municipality',
    description: 'Every barangay in a city or municipality with its PSGC code, 2020 population and median age, largest first.',
    inputSchema: { municity_psgc: z.string().regex(/^\d{9,10}$/).describe('City or municipality PSGC code from search_places') },
    annotations: { ...READ_ONLY, openWorldHint: false },
  }, async ({ municity_psgc }) => {
    const doc = await censusDoc(municity_psgc);
    if (!doc) return fail(`No census file for ${municity_psgc}. Is it a city or municipality code? Use search_places.`);
    const barangays = Object.entries(doc.barangays)
      .map(([psgc, b]) => ({ psgc, name: b.name, population: b.total, medianAge: b.medianAge }))
      .sort((a, b) => b.population - a.population);
    return json({ municity: doc.municity, year: doc.year, population: doc.totals.total, barangays, source: doc.source });
  });

  server.registerTool('list_sources', {
    title: 'Data sources, licences and limits',
    description: 'Where every PlaceCheck figure comes from, its licence, and what the data cannot tell you. Use when citing figures or when asked how reliable they are.',
    inputSchema: {},
    annotations: { ...READ_ONLY, openWorldHint: false },
  }, async () => json({
    sources: S.SOURCES,
    limits: [
      'Crime figures stop at the region; the PNP publishes nothing lower as open data.',
      'OpenStreetMap coverage is thorough in large cities and patchy elsewhere, so a short list can mean unmapped, not absent.',
      'Census figures are from May 2020. Poverty estimates are PSA small area estimates (2018 to 2023). Housing prices are BSP figures for five broad areas.',
      'Zonal values are BIR’s schedules for taxing land sales, revised per town every few years (2010 to 2024 for the schedules in force); they are not market prices and usually trail them.',
      'Hazards are Project NOAH maps; earthquake, liquefaction and volcanic hazards are not included.',
      'Air quality is OpenWeather’s modelled hourly air quality for about 140 sampled points (mostly cities), not ground monitor readings; places more than 25 km from a point have none.',
      'Simplified boundaries can place a point near a border in the neighbouring barangay.',
      'ZIP codes come from GeoNames’ copy of the PHLPost list, matched to towns by name and location; post office area names are as listed there and some are dated.',
    ],
    geocoder: geocoderName(),
    code: 'https://github.com/iyanski/placecheck (MIT)',
  }));

  return server;
}
