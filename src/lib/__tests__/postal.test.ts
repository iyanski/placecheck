import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script
import { areaLabel, editDistance, matchZips, norm, parseGeonames, postalDoc } from '../../../scripts/lib/postal.mjs';
import { parseZip, townsForZip, zipLabel, zipsIn, type PostalDoc } from '../postal';

const row = (zip: string, place: string, province: string, extra: Partial<Record<'city' | 'accuracy' | 'lat' | 'lon', string | number>> = {}) =>
  ['PH', zip, place, 'Region', '01', province, '28', extra.city ?? '', '', extra.lat ?? 14, extra.lon ?? 121, extra.accuracy ?? 4].join('\t');

const town = (psgc: string, name: string, kind = 'Municipality') => ({ psgc, name, kind });
const REGIONS = [
  { psgc: '0100000000', name: 'Region I', kind: 'Region', children: [
    { psgc: '0102800000', name: 'Ilocos Norte', kind: 'Province', children: [town('0102812000', 'City of Laoag', 'City'), town('0102801000', 'Adams'), town('0102815000', 'Paoay')] },
    { psgc: '0102900000', name: 'Ilocos Sur', kind: 'Province', children: [town('0102901000', 'Paoay')] }, // made-up twin, to test province narrowing
  ] },
  { psgc: '1300000000', name: 'NCR', kind: 'Region', children: [
    { psgc: '1303900000', name: 'NCR, City of Manila, First District (Not a Province)', kind: 'District', children: [town('1380600000', 'City of Manila', 'City')] },
    { psgc: '1307400000', name: 'NCR, Second District (Not a Province)', kind: 'District', children: [town('1381300000', 'Quezon City', 'City')] },
  ] },
  { psgc: '1900000000', name: 'BARMM', kind: 'Region', children: [
    { psgc: '1908700000', name: 'Maguindanao del Norte', kind: 'Province', children: [town('1908706000', 'Kabuntalan')] },
    { psgc: '1908800000', name: 'Maguindanao del Sur', kind: 'Province', children: [town('1908816000', 'Pagalungan')] },
  ] },
];

describe('ZIP matching (build script)', () => {
  it('normalises the ways GeoNames and PSGC write town names', () => {
    expect(norm('City of Laoag')).toBe(norm('Laoag City'));
    expect(norm('Quezon City CPO')).toBe(norm('Quezon City'));
    expect(norm('Sta. Cruz')).toBe(norm('Santa Cruz'));
    expect(norm('Gov. Generoso')).toBe(norm('Governor Generoso'));
    expect(norm('Science City of Muñoz')).toBe('sciencecityofmunoz');
    expect(editDistance('baliuag', 'baliwag')).toBe(1);
  });

  it('parses GeoNames rows and drops the ones without a ZIP', () => {
    const rows = parseGeonames([row('2900', 'Laoag City', 'Province of Ilocos Norte'), 'PH\t\tbroken'].join('\n'));
    expect(rows).toEqual([expect.objectContaining({ zip: '2900', place: 'Laoag City', province: 'Province of Ilocos Norte', accuracy: 4 })]);
  });

  it('matches by name within the province, by NCR city, by spelling and by point, and leaves institutions out', () => {
    const rows = parseGeonames([
      row('2900', 'Laoag City', 'Province of Ilocos Norte'),
      row('2902', 'Paoay', 'Province of Ilocos Norte'), // also a Paoay in Ilocos Sur: the province decides
      row('2903', 'Adamz', 'Province of Ilocos Norte'), // one letter off
      row('1101', 'Diliman', 'Eastern Manila District', { city: 'Quezon City' }),
      row('1006', 'Binondo', 'Capital District'),
      row('9610', 'Pagalungan', 'Maguindanao del Norte'), // filed under the sister province since the split
      row('2905', 'Some Barangay', 'Province of Ilocos Norte', { lat: 18.2, lon: 120.6 }),
      row('2906', 'Estimated Barangay', 'Province of Ilocos Norte', { lat: 18.2, lon: 120.6, accuracy: 1 }),
      row('0800', 'Social Security System', ''),
    ].join('\n'));
    const locate = () => '0102812000';
    const { matched, skipped, unmatched } = matchZips(rows, REGIONS, locate);
    const got = Object.fromEntries(matched.map((m: { zip: string; psgc: string; how: string }) => [m.zip, `${m.psgc} ${m.how}`]));
    expect(got).toEqual({
      2900: '0102812000 name', 2902: '0102815000 name', 2903: '0102801000 spelling',
      1101: '1381300000 city', 1006: '1380600000 city', 9610: '1908816000 name', 2905: '0102812000 point',
    });
    expect(unmatched.map((r: { zip: string }) => r.zip)).toEqual(['2906']); // estimated points aren't trusted
    expect(skipped.map((r: { zip: string }) => r.zip)).toEqual(['0800']);
  });

  it('applies hand-checked overrides, and rejects an override to a code that does not exist', () => {
    const rows = parseGeonames(row('9606', 'Kabuntulan', 'Province of Maguindanao'));
    expect(matchZips(rows, REGIONS, undefined, { 9606: '1908706000' }).matched[0]).toMatchObject({ psgc: '1908706000', how: 'manual' });
    expect(matchZips(rows, REGIONS, undefined, { 9606: null }).skipped).toHaveLength(1);
    expect(() => matchZips(rows, REGIONS, undefined, { 9606: '9999999999' })).toThrow(/no town/);
  });

  it('groups by town with post office areas only where they add something', () => {
    expect(areaLabel('Manila CPO - Ermita')).toBe('Ermita');
    expect(areaLabel('Makati CPO (Inc. Buendia Up To Edsa)')).toBe('Makati');
    const doc = postalDoc([
      { zip: '1101', place: 'Diliman', psgc: 'Q', name: 'Quezon City' },
      { zip: '1100', place: 'Quezon City CPO', psgc: 'Q', name: 'Quezon City' },
      { zip: '1101', place: 'UP Village', psgc: 'Q', name: 'Quezon City' },
      { zip: '2900', place: 'Laoag City', psgc: 'L', name: 'City of Laoag' },
    ], { source: 'test' });
    expect(doc.towns).toEqual({ L: [['2900', '']], Q: [['1100', ''], ['1101', 'Diliman, UP Village']] });
  });
});

describe('ZIP lookups (app)', () => {
  const doc: PostalDoc = { source: '', sourceUrl: '', licence: '', towns: { L: [['2900', '']], Q: [['1100', ''], ['1101', 'Diliman']], S: [['9999', 'Shared']], T: [['9999', '']] } };
  it('recognises a ZIP typed on its own or with a label', () => {
    for (const q of ['2900', ' 2900 ', 'ZIP 2900', 'zip code: 2900', 'Postal code 2900', 'PH 2900']) expect(parseZip(q)).toBe('2900');
    for (const q of ['290', '29000', 'Laoag 2900', '10.3, 123.9']) expect(parseZip(q)).toBeNull();
  });
  it('finds towns by ZIP and labels a town’s ZIPs', () => {
    expect(townsForZip(doc, '1101')).toEqual([{ psgc: 'Q', area: 'Diliman' }]);
    expect(townsForZip(doc, '9999')).toHaveLength(2);
    expect(townsForZip(doc, '0000')).toEqual([]);
    expect(zipLabel(zipsIn(doc, 'L'))).toBe('2900');
    expect(zipLabel(zipsIn(doc, 'Q'))).toBe('1100–1101');
    expect(zipLabel(zipsIn(doc, 'nope'))).toBe('');
  });
});
