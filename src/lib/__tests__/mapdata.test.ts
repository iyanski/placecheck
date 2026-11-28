import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script
import { aggregate } from '../../../scripts/lib/mapdata.mjs';

describe('map province aggregate', () => {
  it('weights town estimates by population for the latest year covering half the people', () => {
    const towns = [
      { pop: 100, pi: { 2018: 20, 2023: 10 } },
      { pop: 300, pi: { 2018: 40, 2023: 30 } },
      { pop: 600, pi: { 2018: 5 } }, // highly urbanised city: 2018 only
    ];
    // 2023 covers 400 of 1,000 people (under half), so 2018 is used: (20*100 + 40*300 + 5*600) / 1000
    expect(aggregate(towns)).toEqual([1000, 17, 2018, 1]);
    expect(aggregate(towns.slice(0, 2))).toEqual([400, 25, 2023, 1]);
  });
  it('reports coverage and leaves out poverty when nothing covers half', () => {
    expect(aggregate([{ pop: 300, pi: { 2023: 10 } }, { pop: 100, pi: {} }])).toEqual([400, 10, 2023, 0.75]);
    expect(aggregate([{ pop: 100, pi: {} }])).toEqual([100]);
  });
});
