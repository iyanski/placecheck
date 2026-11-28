import { describe, expect, it } from 'vitest';
import { haversine, pointInRings, tileFor, distanceToGeometry } from '../geo';
import { normName } from '../crimewatch';
import { parseCoords } from '../geocode';
import { groupOf, noiseEstimate, tilesAround, type Poi } from '../osm';

describe('geo', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  it('point in polygon with holes (even-odd)', () => {
    expect(pointInRings(1, 1, [sq])).toBe(true);
    expect(pointInRings(5, 5, [sq, hole])).toBe(false);
    expect(pointInRings(11, 5, [sq])).toBe(false);
  });
  it('haversine Manila to Cebu is about 570 km', () => {
    const d = haversine({ lat: 14.5995, lon: 120.9842 }, { lat: 10.3157, lon: 123.8854 });
    expect(d / 1000).toBeGreaterThan(560);
    expect(d / 1000).toBeLessThan(580);
  });
  it('tile math matches the slippy-map formula', () => {
    const t = tileFor({ lat: 14.5995, lon: 120.9842 }, 14);
    expect([t.x, t.y]).toEqual([13698, 7520]);
    expect(t.px).toBeGreaterThanOrEqual(0);
    expect(t.px).toBeLessThan(4096);
  });
  it('distance to boundary', () => {
    const d = distanceToGeometry({ lat: 0, lon: 0.01 }, { type: 'Polygon', coordinates: [[[0, -1], [0, 1], [-1, 1], [-1, -1], [0, -1]]] });
    expect(Math.round(d)).toBe(1113);
  });
});

describe('names and input', () => {
  it('normalises PSA and OSM city names', () => {
    expect(normName('City of Lapu-Lapu')).toBe(normName('Lapu-Lapu City'));
    expect(normName('Sto. Niño')).toBe('santo nino');
    expect(normName('City of Las Piñas')).toBe('las pinas');
  });
  it('parses pasted coordinates inside PH only', () => {
    expect(parseCoords('10.3157, 123.8854')).toEqual({ lat: 10.3157, lon: 123.8854 });
    expect(parseCoords('51.5, -0.12')).toBeNull();
    expect(parseCoords('Makati')).toBeNull();
  });
});

describe('noise estimate', () => {
  const poi = (group: Poi['group'], distance: number, tags: Record<string, string> = {}): Poi => ({ id: `${group}${distance}`, lat: 0, lon: 0, tags, group, distance });
  it('is quiet with nothing nearby', () => expect(noiseEstimate([]).band).toBe('Quiet'));
  it('is loud next to a trunk road, rail and an airport', () => {
    expect(noiseEstimate([poi('road_major', 40, { highway: 'trunk' }), poi('rail', 80), poi('airport', 2000)]).band).toBe('Loud');
  });
});

describe('osm tiles', () => {
  it('maps HOT layers to report groups', () => {
    expect(groupOf('education_facilities', { amenity: 'university' })).toBe('college');
    expect(groupOf('education_facilities', { amenity: 'school' })).toBe('school');
    expect(groupOf('education_facilities', { building: 'school' })).toBeNull();
    expect(groupOf('health_facilities', { healthcare: 'pharmacy' })).toBe('pharmacy');
    expect(groupOf('roads', { highway: 'bus_stop' })).toBe('bus');
    expect(groupOf('roads', { highway: 'residential' })).toBeNull();
    expect(groupOf('points_of_interest', { amenity: 'karaoke_box' })).toBe('nightlife');
  });
  it('covers the search radius with 1 to 4 z12 tiles', () => {
    const t = tilesAround({ lat: 14.6318, lon: 121.0838 }, 1000);
    expect(t.length).toBeGreaterThanOrEqual(1);
    expect(t.length).toBeLessThanOrEqual(4);
  });
});

describe('google places precision', () => {
  it('maps place types to report precision', async () => {
    const { precisionOfTypes } = await import('../google');
    expect(precisionOfTypes(['street_address', 'geocode'])).toBe('exact');
    expect(precisionOfTypes(['establishment', 'point_of_interest'])).toBe('exact');
    expect(precisionOfTypes(['route', 'geocode'])).toBe('street');
    expect(precisionOfTypes(['sublocality_level_1', 'political'])).toBe('area');
  });
});

describe('interiorPoint', () => {
  it('lands inside a C-shaped polygon whose centroid is outside', async () => {
    const { interiorPoint, pointInGeometry } = await import('../geo');
    const c: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 1], [1, 1], [1, 2], [3, 2], [3, 3], [0, 3], [0, 0]]] };
    const p = interiorPoint(c)!;
    expect(pointInGeometry(p, c)).toBe(true);
  });
});
