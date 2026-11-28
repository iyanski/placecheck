import { describe, expect, it } from 'vitest';
import { findPlaces, millions, placeIndex, summarize, type HierRegion } from '../regions';

const tree: HierRegion[] = [
  { psgc: '1300000000', name: 'National Capital Region (NCR)', kind: 'Region', children: [
    { psgc: '1307400000', name: 'NCR, Second District (Not a Province)', kind: 'District', children: [
      { psgc: '1307404000', name: 'Quezon City', kind: 'City' }, { psgc: '1307405000', name: 'City of Marikina', kind: 'City' },
    ] },
    { psgc: '1307600000', name: 'NCR, Fourth District (Not a Province)', kind: 'District', children: [{ psgc: '1307609000', name: 'Pateros', kind: '' }] },
  ] },
  { psgc: '0700000000', name: 'Region VII (Central Visayas)', kind: 'Region', children: [
    { psgc: '0701200000', name: 'Bohol', kind: 'Province', children: [{ psgc: '0701201000', name: 'Alburquerque', kind: 'Municipality' }] },
  ] },
];
const pop = { towns: { 1307404000: [2960048], 1307405000: [456059], 1307609000: [65227], '0701201000': [11650] } };

describe('summarize', () => {
  const s = summarize(tree, pop);
  it('orders regions north to south and fills codes and groups', () => {
    expect(s.regions.map((r) => [r.code, r.short, r.group])).toEqual([['NCR', 'Metro Manila', 'luzon'], ['VII', 'Central Visayas', 'visayas']]);
  });
  it('counts districts, cities and municipalities, and lists NCR by its largest cities', () => {
    const ncr = s.regions[0];
    expect([ncr.provinces, ncr.districts, ncr.cities, ncr.municipalities, ncr.population]).toEqual([0, 2, 2, 1, 3481334]);
    expect(ncr.includes).toEqual(['Quezon City', 'City of Marikina']);
    expect(s.regions[1].includes).toEqual(['Bohol']);
  });
  it('totals across regions', () => {
    expect(s.totals).toEqual({ regions: 2, provinces: 1, cities: 2, municipalities: 2, population: 3492984 });
  });
  it('leaves population out when there is no data', () => {
    expect(summarize(tree).regions[0].population).toBeUndefined();
  });
});

describe('places finder', () => {
  const ix = placeIndex(tree, (...c) => `/places/${c.join('/')}/`);
  it('indexes provinces and towns with where they are', () => {
    expect(ix.find((h) => h.name === 'Bohol')).toMatchObject({ kind: 'Province', href: '/places/0700000000/0701200000/', where: 'Central Visayas' });
    expect(ix.find((h) => h.name === 'Pateros')).toMatchObject({ kind: 'Municipality', where: 'Metro Manila' });
  });
  it('matches without "City of" and ranks prefix matches first', () => {
    expect(findPlaces(ix, 'mari').map((h) => h.name)).toEqual(['City of Marikina']);
    expect(findPlaces(ix, 'q')).toEqual([]);
  });
});

it('millions', () => {
  expect([millions(109033245), millions(13484462), millions(2280000), millions(98000)]).toEqual(['109M', '13.5M', '2.28M', '98K']);
});
