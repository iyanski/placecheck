import { describe, expect, it } from 'vitest';
import { bandOf, parseFeed } from '../waqi';

const feed = (geo: [number, number], aqi: number | string = 57) => ({
  status: 'ok',
  data: {
    aqi, dominentpol: 'pm25', iaqi: { pm25: { v: 57 }, pm10: { v: 20 }, t: { v: 29 } },
    city: { geo, name: 'Makati, Philippines', url: 'https://aqicn.org/city/philippines/makati' },
    time: { s: '2026-12-03 09:00:00', tz: '+08:00', iso: '2026-12-03T09:00:00+08:00' },
    attributions: [{ name: 'EMB', url: 'https://emb.gov.ph/' }, { name: 'World Air Quality Index Project', url: 'https://waqi.info/' }],
  },
});

describe('live air quality (WAQI)', () => {
  it('bands the US EPA index', () => {
    expect([0, 50, 51, 100, 101, 151, 201, 301].map(bandOf)).toEqual([0, 0, 1, 1, 2, 3, 4, 5]);
  });

  it('reads the nearest station and keeps only pollutant sub-indices', () => {
    const r = parseFeed(feed([14.555, 121.024]), { lat: 14.55, lon: 121.03 })!;
    expect(r).toMatchObject({ aqi: 57, band: 1, dominant: 'pm25', pollutants: { pm25: 57, pm10: 20 }, time: '2026-12-03T09:00:00+08:00' });
    expect(r.station.km).toBeLessThan(1);
    expect(r.attributions).toHaveLength(2);
  });

  it('ignores stations out of reach or without a current reading', () => {
    expect(parseFeed(feed([31.2, 121.4]), { lat: 14.55, lon: 121.03 })).toBeUndefined();
    expect(parseFeed(feed([14.555, 121.024], '-'), { lat: 14.55, lon: 121.03 })).toBeUndefined();
  });

  it('reports API errors', () => {
    expect(() => parseFeed({ status: 'error', data: 'Invalid key' }, { lat: 14.55, lon: 121.03 })).toThrow('WAQI: Invalid key');
  });
});
