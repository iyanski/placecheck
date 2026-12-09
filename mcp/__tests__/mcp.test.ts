// MCP server: place search, PSGC lookup, response shaping and the HTTP endpoint, against the real
// hosted JSON in public/data. Nothing here touches the network.
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createServer as httpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { serveDataFrom } from '../data';
import { placeByPsgc, searchPlaces, municityOf } from '../places';
import { hazards, publicError, zonal } from '../summaries';
import { zonalFor } from '../../src/lib/zonal';
import { googleLabel, googlePrecision, findAddress } from '../geocoder';
import { handleMcp } from '../http';
import { getText } from '../../src/lib/http';

serveDataFrom('public/data');

describe('place search', () => {
  it('finds cities, barangays within a named city, and regions by their bracketed name', async () => {
    expect((await searchPlaces('Lapu-Lapu'))[0]).toMatchObject({ psgc: '0731100000', level: 'municity', province: { name: 'Cebu' } });
    expect((await searchPlaces('Lahug, Cebu City'))[0]).toMatchObject({ psgc: '0730600041', level: 'barangay', municity: { psgc: '0730600000' } });
    expect((await searchPlaces('Central Visayas'))[0]).toMatchObject({ psgc: '0700000000', level: 'region' });
  });
  it('narrows same-named towns by province', async () => {
    const all = await searchPlaces('San Isidro', { level: 'municity', limit: 50 });
    expect(all.length).toBeGreaterThan(3);
    const ne = await searchPlaces('San Isidro, Nueva Ecija');
    expect(ne).toHaveLength(1);
    expect(ne[0].province?.name).toBe('Nueva Ecija');
  });
  it('looks up any level by PSGC, including barangays via their city', async () => {
    expect(municityOf('0730600041')).toBe('0730600000');
    expect(await placeByPsgc('0730600041')).toMatchObject({ name: 'Lahug (Pob.)', level: 'barangay', municity: { name: 'City of Cebu' } });
    expect(await placeByPsgc('730600000')).toMatchObject({ level: 'municity', municity: { psgc: '0730600000' } });
    expect(await placeByPsgc('0730600999')).toBeUndefined();
  });
});

describe('data folder', () => {
  it('serves /data/ paths from disk and refuses to leave the folder', async () => {
    expect(JSON.parse(await getText('/data/manifest.json')).datasets).toBeTruthy();
    await expect(getText('/data/../package.json')).rejects.toMatchObject({ status: 404 });
    await expect(getText('/data/nope.json')).rejects.toMatchObject({ status: 404 });
  });
});

describe('response shaping', () => {
  it('reports a barangay’s zonal values against its city, and the city’s alone when the schedule skips it', async () => {
    const agus = zonal(await zonalFor('0731100000', '0731100001'))!;
    expect(agus).toMatchObject({ scope: 'barangay', barangay: { name: 'Agus', perSqm: { residential: { medianPhp: 8000, entries: 19 } } } });
    expect(agus.municity).toMatchObject({ name: 'City of Lapu-Lapu', perSqm: { residential: { medianPhp: 6500 } }, entries: 742 });
    expect(agus.schedule).toEqual({ newestYear: 2019, inForce: [expect.objectContaining({ departmentOrder: 'DO 090-2019', rdo: expect.stringContaining('RDO No. 80') })] });
    expect(agus.stale).toBeTruthy(); // 2019 is five or more years back
    const city = zonal(await zonalFor('0731100000', '0731100999'), 'Nowhere')!;
    expect(city).toMatchObject({ scope: 'city or municipality', barangayNotListed: expect.stringContaining('Nowhere') });
    expect(city.barangay).toBeUndefined();
    expect(await zonalFor('0000000000')).toBeUndefined(); // no schedule: no section, not an error
  });
  it('never reports a hazard layer that failed to load as "none mapped"', () => {
    const out = hazards({ state: 'ok', value: [{ key: 'flood_100yr', level: 0, error: 'HTTP 503' }, { key: 'landslide', level: 0 }] })!;
    expect(out.atPoint[0]).toMatchObject({ level: null, class: expect.stringMatching(/^Unknown/) });
    expect(out.atPoint[1]).toMatchObject({ level: 0, class: 'None mapped' });
  });
  it('strips query strings from errors', () => {
    expect(publicError('HTTP 403 for https://example.com/x?key=SECRET&q=1')).toBe('HTTP 403 for https://example.com/x');
    expect(publicError('fetch failed')).toBe('The source did not respond');
  });
  it('labels and grades Google results', () => {
    expect(googleLabel('SM Seaside City Cebu', 'SRP, Cebu City, Cebu')).toBe('SM Seaside City Cebu, SRP, Cebu City, Cebu');
    expect(googleLabel('Cebu City', 'Cebu City, Cebu, Philippines')).toBe('Cebu City, Cebu, Philippines');
    expect(googlePrecision(['street_address'])).toBe('exact');
    expect(googlePrecision(['route'])).toBe('street');
    expect(googlePrecision(['locality', 'political'])).toBe('area');
  });
  it('takes pasted coordinates without calling a geocoder', async () => {
    expect(await findAddress('10.3103, 123.9494')).toEqual([expect.objectContaining({ lat: 10.3103, lon: 123.9494, source: 'coordinates' })]);
  });
});

describe('HTTP endpoint', () => {
  let srv: Server, url: URL;
  beforeAll(async () => {
    srv = httpServer((req, res) => void handleMcp(req, res));
    await new Promise<void>((r) => srv.listen(0, r));
    url = new URL(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/mcp`);
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));

  it('lists the tools and answers a call over Streamable HTTP', async () => {
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(url));
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['geocode_address', 'get_area_report', 'get_place_profile', 'list_barangays', 'list_sources', 'lookup_zip_code', 'search_places']);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const r = await c.callTool({ name: 'list_barangays', arguments: { municity_psgc: '0731100000' } });
    const body = JSON.parse((r.content as { text: string }[])[0].text);
    expect(body.barangays).toHaveLength(30);
    expect(body.barangays[0].population).toBeGreaterThanOrEqual(body.barangays[1].population);
    const call = async (name: string, args: Record<string, unknown>) => JSON.parse(((await c.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
    expect((await call('lookup_zip_code', { zip: '6015' })).places).toEqual([expect.objectContaining({ psgc: '0731100000', name: 'City of Lapu-Lapu', province: expect.objectContaining({ name: 'Cebu' }) })]);
    expect((await call('lookup_zip_code', { zip: '1101' })).places[0]).toMatchObject({ name: 'Quezon City', postOfficeArea: expect.stringContaining('Diliman') });
    expect((await call('lookup_zip_code', { psgc: '0731100000' })).zipCodes).toEqual([{ zip: '6015' }, { zip: '6016', postOfficeArea: 'Mactan Airport' }]);
    expect((await call('search_places', { query: 'ZIP 2900' })).results).toEqual([expect.objectContaining({ name: 'City of Laoag', level: 'municity' })]);
    const lapu = await call('get_place_profile', { psgc: '0731100000' });
    expect(lapu.zipCodes[0]).toEqual({ zip: '6015' });
    expect(lapu.zonalValues).toMatchObject({ scope: 'city or municipality', municity: { perSqm: { commercial: { medianPhp: 11000 } } } });
    expect((await call('get_place_profile', { psgc: '0731100001' })).zonalValues).toMatchObject({ scope: 'barangay', barangay: { name: 'Agus' } });
    await c.close();
  });
  it('answers CORS preflight and plain GETs, and rejects bad JSON', async () => {
    const pre = await fetch(url, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(((await (await fetch(url)).json()) as { name: string }).name).toBe('placecheck');
    expect((await fetch(url, { headers: { accept: 'text/event-stream' } })).status).toBe(405);
    const bad = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(bad.status).toBe(400);
  });
});
