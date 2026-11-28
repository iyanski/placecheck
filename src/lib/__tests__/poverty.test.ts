import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build helper without type declarations
import { buildPovertyDoc, normName, readSheet, similar } from '../../../scripts/lib/poverty.mjs';

// Shaped like PSA's "2023 SAE with PSGC" sheet: group labels, then a year row, then data.
const SHEET = [
  [null, 'Annex 1. Statistical Table on 2018, 2021 and 2023 City- and Municipal-Level Poverty Estimates'],
  ['PSGC', 'Region/Province', 'Municipality/City', 'Poverty Incidence', null, null, 'Coefficient of Variation', null, null, 'Standard Error', null, null, '90% Confidence Interval'],
  ['ID', null, null, null, null, null, null, null, null, null, null, null, 'Lower Limit', 'Upper Limit', 'Lower Limit', 'Upper Limit', 'Lower Limit', 'Upper Limit'],
  [null, null, null, 2018, 2021, 2023, 2018, 2021, 2023, 2018, 2021, 2023, 2018, 2018, 2021, 2021, 2023, 2023],
  [null, 'Region VII (Central Visayas)'],
  [72226, 'Cebu', 'Lapu-Lapu', 8.2, 6.1, 5.0, 12.7, 10, 9, 1, 1, 1, 6.5, 9.8, 5, 7, 4.2, 5.8],
  [72237, null, 'Pinamungajan', 30.1, 25.2, 20.3, 9, 9, 9, 1, 1, 1, 26, 34, 21, 29, 17, 23],
  [133901, '1st district', 'Tondo', 4, 2, 2, 15, 9, 6, 0.5, 0.2, 0.1, 3, 5, 1.8, 2.5, 1.7, 2.3],
  ['Notes:'],
];

describe('poverty SAE parser', () => {
  it('normalises names and tolerates PSA typos', () => {
    expect(normName('City of Lapu-Lapu (Opon)')).toBe('lapulapu');
    expect(normName('Kalookan City')).toBe('caloocan');
    expect(similar('pinamungajan', 'pinamungahan')).toBeGreaterThan(0.8);
    expect(similar('lapulapu', 'quezon')).toBeLessThan(0.2);
  });

  it('reads years, CV and confidence limits from the header rows', () => {
    const rows = readSheet(SHEET);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ code: '072226', province: 'Cebu', name: 'Lapu-Lapu' });
    expect(rows[0].est[2023]).toEqual([5, 9, 4.2, 5.8]);
    expect(rows[0].est[2018]).toEqual([8.2, 12.7, 6.5, 9.8]);
  });

  it('matches old codes to current PSGC and weights Manila districts by population', () => {
    const census = {
      '0702226000': { name: 'City of Lapu-Lapu' }, // not the real code; stands in for a code-digit match
      '0702237000': { name: 'Pinamungahan' },
      '1380600000': { name: 'Tondo I/Ii' },
    };
    const manila = { barangays: { '1380601001': { total: 100 } } };
    const { doc, unmatched } = buildPovertyDoc([{ file: 't.xlsx', name: '2023', rows: SHEET }], census, manila, {});
    expect(unmatched).toEqual([]);
    expect(doc.years).toEqual([2018, 2021, 2023]);
    expect(doc.areas['0702237000'].est[2023][0]).toBe(20.3);
    expect(doc.areas['1380600000']).toMatchObject({ name: 'City of Manila', from: 'districts' });
    expect(doc.areas['1380600000'].est[2023][0]).toBe(2);
  });
});

// @ts-expect-error plain .mjs build helper without type declarations
import { buildHousingDoc } from '../../../scripts/lib/housing.mjs';

describe('BSP RPPI area membership', () => {
  const census = {
    '1380600000': { name: 'City of Manila' },
    '0402101000': { name: 'Alfonso' }, // Cavite
    '0702223000': { name: 'Danao City' },
    '0701218000': { name: 'Danao' }, // Bohol
    '1130700000': { name: 'City of Davao' },
    '1102318000': { name: 'Island Garden City of Samal' },
    '0600000001': { name: 'Elsewhere' },
  };
  const area = { yoy: 1, qoq: 1, median: { all: 3e6, condo: 3e6, house: 3e6 } };
  const src = { title: 't', areas: {
    ph: { name: 'Philippines', ...area }, ncr: { name: 'NCR', ...area },
    gma: { name: 'GMA', ...area, provinces: { Cavite: '0402100000' } },
    cebu: { name: 'Metro Cebu', ...area, region: '07', members: ['Danao@07022'] },
    mindanao: { name: 'Metro Mindanao', ...area, groups: [{ region: '11', members: ['Davao', 'Samal'] }] },
    other: { name: 'Other', ...area },
  } };

  it('maps cities by region, province and name, and leaves the rest as other', () => {
    const { doc, problems } = buildHousingDoc(src, census);
    expect(problems).toEqual([]);
    expect(doc.members).toEqual({ '1380600000': 'ncr', '0402101000': 'gma', '0702223000': 'cebu', '1130700000': 'mindanao', '1102318000': 'mindanao' });
  });

  it('reports a name that repeats within the region instead of guessing', () => {
    const { problems } = buildHousingDoc({ ...src, areas: { ...src.areas, cebu: { ...src.areas.cebu, members: ['Danao'] } } }, census);
    expect(problems[0]).toMatch(/Danao.*matched Danao/);
  });
});
