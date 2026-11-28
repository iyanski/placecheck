import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script without types
import { currentPsgc, municityOf, medianAge, rowReader, groupByMunicity } from '../../../scripts/lib/census.mjs';

const ageCols = ['Under 1', ...Array.from({ length: 79 }, (_, i) => String(i + 1)), '80 and Over'];
const header = ['Region', 'Province', 'Mun', 'Bgy', 'BgyCode_new', 'BgyCode_old', 'Total_MF', ...ageCols.map((a) => `${a}_MF`), 'Total_M', ...ageCols.map((a) => `${a}_M`), 'Total_F', ...ageCols.map((a) => `${a}_F`)];

function row(prov: string, mun: string, bgy: string, code: string, hist: number[]) {
  const total = hist.reduce((a, b) => a + b, 0);
  return ['R', prov, mun, bgy, code, 'old', total, ...hist, Math.floor(total / 2), ...hist.map(() => 0), Math.ceil(total / 2), ...hist.map(() => 0)];
}

describe('census transform', () => {
  it('remaps NIR and Sulu codes to PSGC 3Q 2026', () => {
    expect(currentPsgc('PH0630200001', 'NEGROS OCCIDENTAL')).toBe('1830200001');
    expect(currentPsgc('PH0704610001', 'NEGROS ORIENTAL')).toBe('1804610001');
    expect(currentPsgc('PH1906602001', 'SULU')).toBe('0906602001');
    expect(currentPsgc('PH0731100001', 'CEBU')).toBe('0731100001');
    expect(currentPsgc('bad', 'CEBU')).toBeNull();
  });
  it('maps barangays to their city, including Manila sub-municipalities', () => {
    expect(municityOf('0731100022')).toBe('0731100000');
    expect(municityOf('1380601001')).toBe('1380600000');
  });
  it('computes a median age from a single-year histogram', () => {
    const h = new Array(81).fill(0);
    h[10] = 50; h[30] = 50;
    expect(medianAge(h)).toBe(11);
    expect(medianAge(new Array(81).fill(0))).toBeNull();
  });
  it('reads rows and groups them per city with totals', () => {
    const read = rowReader(header);
    const h = new Array(81).fill(0); h[5] = 10; h[40] = 20; h[70] = 5;
    const a = read(row('CEBU', 'CITY OF LAPU-LAPU (OPON)', 'Agus', 'PH0731100001', h));
    const b = read(row('CEBU', 'CITY OF LAPU-LAPU (OPON)', 'Babag', 'PH0731100002', h));
    expect(a).toMatchObject({ psgc: '0731100001', name: 'Agus', total: 35, age0to14: 10, age15to64: 20, age65plus: 5, municity: 'City of Lapu-Lapu (Opon)' });
    const docs = groupByMunicity([a, b], { year: 2020 });
    const doc = docs.get('0731100000');
    expect(doc.totals.total).toBe(70);
    expect(doc.totals.medianAge).toBe(a.medianAge);
    expect(doc.barangays['0731100001'].hist).toBeUndefined();
    expect(Object.keys(doc.barangays)).toEqual(['0731100001', '0731100002']);
  });
});
