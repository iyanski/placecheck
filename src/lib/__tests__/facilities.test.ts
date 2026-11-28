import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script
import { breaks, countFacilities, countHealth, healthKinds, kindOf, locator, tileBounds, tileX, tileY } from '../../../scripts/lib/facilities.mjs';

const square = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

describe('facility counts for the map', () => {
  it('classifies like the area report', () => {
    expect(kindOf('education_facilities', { amenity: 'school' })).toBe('schools');
    expect(kindOf('education_facilities', { building: 'school' })).toBeNull();
    expect(kindOf('health_facilities', { amenity: 'hospital' })).toBeNull(); // from critical-facilities instead
    expect(kindOf('health_facilities', { amenity: 'pharmacy' })).toBe('amenities');
    expect(kindOf('points_of_interest', { shop: 'supermarket' })).toBe('amenities');
    expect(kindOf('points_of_interest', { amenity: 'restaurant' })).toBeNull();
  });

  it('assigns each place once to the town that contains it', async () => {
    // Two towns side by side inside one z12 tile around Cebu City.
    const x = tileX(123.89), y = tileY(10.31);
    const [w, s, e, n] = tileBounds(x, y);
    const mid = (w + e) / 2;
    const locate = locator([{ psgc: 'A', geometry: square(w, s, mid, n) }, { psgc: 'B', geometry: square(mid, s, e, n) }]);
    const pt = (fx: number, fy: number) => [[{ x: fx * 4096, y: fy * 4096 }]];
    const tiles = (async function* () {
      yield { x, y, layers: {
        education_facilities: [
          { id: 1, tags: { amenity: 'school', id: 'n1' }, rings: pt(0.25, 0.5), extent: 4096 },
          { id: 2, tags: { amenity: 'school', id: 'n1' }, rings: pt(0.25, 0.5), extent: 4096 }, // same object again
          { id: 3, tags: { amenity: 'university', id: 'w2' }, rings: [[{ x: 3000, y: 2000 }, { x: 3200, y: 2000 }, { x: 3200, y: 2200 }]], extent: 4096 },
        ],
        health_facilities: [{ id: 4, tags: { amenity: 'clinic', id: 'n3' }, rings: pt(0.75, 0.25), extent: 4096 }],
      } };
    })();
    const { counts, outside } = await countFacilities(tiles, locate);
    expect(counts).toEqual({ A: [1, 0, 0, 0], B: [1, 0, 0, 0] });
    const pt2 = (fx: number) => ({ type: 'Point', coordinates: [w + (e - w) * fx, (s + n) / 2] });
    const out = countHealth([
      { type: 'hospital', name: 'Vicente Sotto Memorial Medical Center', geometry: pt2(0.75) },
      { type: 'hospital', name: 'Barangay Health Station', geometry: pt2(0.25) },
      { type: 'hospital', name: 'Barangay Health Station', geometry: pt2(0.25) }, // duplicate
      { type: 'school', name: 'X', geometry: pt2(0.25) },
      { type: 'hospital', name: 'Far away', geometry: { type: 'Point', coordinates: [0, 0] } },
    ], locate, counts);
    expect(counts).toEqual({ A: [1, 1, 0, 0], B: [1, 1, 0, 1] });
    expect(out).toBe(1);
    expect(outside).toBe(0);
  });

  it('treats named hospitals as hospitals too', () => {
    expect(healthKinds({ type: 'hospital', name: 'Davao Doctors Hospital', geometry: { type: 'Point' } })).toEqual(['health', 'hospitals']);
    expect(healthKinds({ type: 'hospital', name: 'Rural Health Unit', geometry: { type: 'Point' } })).toEqual(['health']);
    expect(healthKinds({ type: 'school', name: 'X', geometry: { type: 'Point' } })).toEqual([]);
  });

  it('makes four rising class breaks from the rates', () => {
    const b = breaks(Array.from({ length: 100 }, (_, i) => i / 10));
    expect(b).toHaveLength(4);
    expect(b).toEqual([...b].sort((p: number, q: number) => p - q));
  });
});
