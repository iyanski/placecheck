import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script
import { createAccumulator, hourOf, locateNear, mislabelled, monthCoord, monthsEnding, parseCities, parseReadings, summarise } from '../../../scripts/lib/air.mjs';
import { airAt, type AirDoc } from '../air';

// Real rows from the Kaggle dataset (November 2026), trimmed.
const HEAD = '"datetime","main.aqi","components.co","components.no","components.no2","components.o3","components.so2","components.pm2_5","components.pm10","components.nh3","city_name"';
const CITIES = `"city_name","coord.lon","coord.lat"
"Angeles City",120.5833,15.15
"Antipolo",121.19,15.6181
"Baguio",120.5931,16.4164
"Calapan",121.1765,13.4071
"Calapan",121.1803,13.4117
"Far Apart",121.0,14.0
"Far Apart",123.0,10.0`;

describe('reading the Kaggle files', () => {
  it('rounds timestamps to the Philippine hour', () => {
    expect(hourOf('2026-10-31 23:51:30+08:00')).toBe('2026-11-01T00');
    expect(hourOf('2026-11-01 00:00:13+08:00')).toBe('2026-11-01T00');
    expect(hourOf('2026-11-01 11:03:28+08:00')).toBe('2026-11-01T11');
    expect(hourOf('not a date')).toBeNull();
  });

  it('parses cities, keeping repeated names', () => {
    const c = parseCities(CITIES);
    expect(c.get('Baguio')).toEqual([[120.5931, 16.4164]]);
    expect(c.get('Calapan')).toHaveLength(2);
    expect(monthCoord(c.get('Calapan'))![1]).toBeCloseTo(13.4094, 3);
    expect(monthCoord(c.get('Far Apart'))).toBeNull();
  });

  it('parses readings and skips rows without an index', () => {
    const rows = [...parseReadings(`${HEAD}
"2026-11-01 14:00:04+08:00",3.0,302.26,0.2,3.35,123.39,7.27,32.77,38.25,2.42,"Antipolo"
"2026-11-01 15:00:04+08:00",,302.26,0.2,3.35,123.39,7.27,32.77,38.25,2.42,"Antipolo"
`)];
    expect(rows).toEqual([{ name: 'Antipolo', hour: '2026-11-01T14', aqi: 3, values: [32.77, 38.25, 3.35, 123.39, 7.27, 302.26] }]);
  });

  it('refuses files whose columns changed', () => {
    expect(() => [...parseReadings('"datetime","aqi","city"\n')]).toThrow(/unexpected columns/);
    expect(() => parseCities('"name","lon","lat"\n')).toThrow(/unexpected columns/);
  });

  it('lists the twelve months ending with a month', () => {
    expect(monthsEnding('2026-11')).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(monthsEnding('2026-01', 2)).toEqual(['2025-12', '2026-01']);
  });

  it('compares labels with the town a point falls in', () => {
    expect(mislabelled('Angeles City', 'Angeles City')).toBe(false);
    expect(mislabelled('City of Marikina', 'City of Marikina')).toBe(false);
    expect(mislabelled('Biñan', 'City of Biñan')).toBe(false);
    expect(mislabelled('Antipolo', 'Rizal')).toBe(true);
    expect(mislabelled('San Pedro Laguna', 'City of San Pedro')).toBe(false);
    expect(mislabelled('Baguio', null)).toBe(true);
  });

  it('places a point just offshore in the nearest town', () => {
    const land = ([lon]: number[]) => (lon < 121 ? '0402100000' : null);
    expect(locateNear(land, [120.9, 14.5])).toEqual({ psgc: '0402100000', approximate: false });
    expect(locateNear(land, [121.02, 14.5])).toEqual({ psgc: '0402100000', approximate: true });
    expect(locateNear(land, [121.2, 14.5])).toBeNull();
  });
});

describe('summarising a month', () => {
  // Every hour of November for one point, alternating Good and Moderate, plus a duplicate hour.
  const hours = Array.from({ length: 30 * 24 }, (_, i) => {
    const t = new Date(Date.UTC(2026, 10, 1) - 8 * 3600e3 + i * 3600e3).toISOString().replace('T', ' ').slice(0, 19) + '+00:00';
    const good = i % 2 === 0;
    return `"${t}",${good ? 1 : 3}.0,140,0,2,40,1,${good ? 5 : 35},8,0.2,"Baguio"`;
  });
  const combined = [HEAD, ...hours, hours[0], `"2026-11-02 00:00:00+08:00",1.0,1,0,1,1,1,1,1,0,"Far Apart"`].join('\n');

  it('averages, counts index levels and places the point', () => {
    const acc = createAccumulator();
    expect(acc.add('2026-11', CITIES, combined)).toBe(720);
    expect(acc.problems).toEqual(['2026-11 Far Apart: listed at places more than 5 km apart; month skipped']);
    const { points, problems } = summarise(acc, ['2026-11'], { locate: () => '1430300000', townName: () => 'City of Baguio' });
    expect(problems).toEqual([]);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ label: 'Baguio', psgc: '1430300000', town: 'City of Baguio', hours: 720, coverage: 1, levels: [50, 0, 50, 0, 0], pm2_5: 20, pm10: 8, monthly: [20] });
  });

  it('leaves out points with too few hours', () => {
    const acc = createAccumulator();
    acc.add('2026-11', CITIES, [HEAD, ...hours.slice(0, 100)].join('\n'));
    const { points, problems } = summarise(acc, ['2026-11'], { locate: () => null, townName: () => null });
    expect(points).toEqual([]);
    expect(problems[0]).toMatch(/Baguio: readings for 14% of hours; left out/);
  });
});

describe('air quality for a report', () => {
  const pt = (label: string, lon: number, lat: number, psgc: string, town: string) => ({ label, lon, lat, psgc, town, hours: 8000, coverage: 0.95, levels: [60, 30, 8, 2, 0], pm2_5: 12, pm10: 18, no2: 4, o3: 50, so2: 3, co: 200, monthly: [] });
  const doc = { months: ['2025-12', '2026-11'], levels: [], points: [pt('Makati City', 121.0327, 14.5503, '1380300000', 'City of Makati'), pt('Baguio', 120.5931, 16.4164, '1430300000', 'City of Baguio')] } as unknown as AirDoc;

  it('uses the point in the same town first, else the nearest within reach', () => {
    expect(airAt(doc, { lon: 121.05, lat: 14.56 }, '1380300000')).toMatchObject({ sameTown: true, point: { town: 'City of Makati' } });
    const next = airAt(doc, { lon: 121.0, lat: 14.6 }, '1380600000');
    expect(next).toMatchObject({ sameTown: false, point: { town: 'City of Makati' } });
    expect(next!.km).toBeGreaterThan(5);
    expect(airAt(doc, { lon: 125.6, lat: 7.07 }, '1102400000')).toBeUndefined(); // Davao: nothing near
  });
});
