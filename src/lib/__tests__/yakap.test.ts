import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script
import { asOfDate, clinicRecord, fixMojibake, isoDate, matchClinics, parseYakap, phoneNumbers, provinceKey } from '../../../scripts/lib/yakap.mjs';

type Item = { str: string; x: number; y: number; w: number; size: number };
const X = { no: 32, name: 42.7, tel: 219.6, email: 329, street: 465.3, municipality: 603.9, expires: 719.9, sector: 761.8 };
const item = (str: string, x: number, y: number, size = 9.7): Item => ({ str, x, y, w: str.length * 3, size });
const header = (): Item[] => [
  item('List of Accredited YAKAP Clinics for CY 2026 Updated as of November 30, 2026', 13, 577),
  ...[['NAME OF HEALTH FACILITY', 82], ['TEL_NO', 261], ['EMAIL', 386], ['STREET', 522], ['MUNICIPALITY', 633], ['EXPIRE DATE', 713], ['SEC', 758]]
    .map(([s, x]) => item(s as string, x as number, 508.6)),
  item('Page 1 of 1', 380, 20),
];
/** One printed row: every cell on the row's line unless given as [line, offset] pairs. */
const row = (no: number, y: number, cells: Partial<Record<keyof typeof X, string | [string, number][]>>): Item[] => [
  item(String(no), X.no, y),
  ...Object.entries(cells).flatMap(([k, v]) => (typeof v === 'string' ? [[v, 0] as [string, number]] : v!).map(([s, dy]) => item(s, X[k as keyof typeof X], y + dy))),
];
const full = { email: 'a@b.ph', expires: '12/31/2026', sector: 'G' } as const;

describe('YAKAP PDF parsing (build script)', () => {
  it('reads rows under their region and province headings, joining wrapped cells', () => {
    const page = [
      ...header(),
      item('CORDILLERA ADMINISTRATIVE REGION', 23.4, 481, 10.2),
      item('ABRA', 23.4, 468),
      ...row(1, 452, { ...full, name: 'BANGUED RHU', tel: '9177997644', street: 'ZONE 5', municipality: 'BANGUED', sector: 'P' }),
      ...row(2, 428, { ...full, name: [['FAR NORTH LUZON GENERAL HOSPITAL AND TRAINING', 5], ['CENTER', -5]], street: [['SAPA-SAPA POBLACION, TAWI-', 5], ['TAWI', -5]], municipality: 'LUNA', email: [['long.name@', 5], ['doh.gov.ph', -5]] }),
    ];
    const { asOf, rows, warnings } = parseYakap([page]);
    expect(asOf).toBe('2026-11-30');
    expect(warnings).toEqual([]);
    expect(rows).toEqual([
      { no: 1, region: 'CORDILLERA ADMINISTRATIVE REGION', province: 'ABRA', name: 'BANGUED RHU', tel: '9177997644', email: 'a@b.ph', street: 'ZONE 5', municipality: 'BANGUED', expires: '12/31/2026', sector: 'P' },
      expect.objectContaining({ no: 2, name: 'FAR NORTH LUZON GENERAL HOSPITAL AND TRAINING CENTER', street: 'SAPA-SAPA POBLACION, TAWI-TAWI', email: 'long.name@doh.gov.ph' }),
    ]);
  });

  it('gives a line as close to the next row as its own to the row it keeps centred', () => {
    // Row 1's street is three lines, the last 10.2 pt below it and 10.0 pt above row 2.
    const page = [
      ...header(),
      item('REGION XI', 23.4, 481, 10.2), item('DAVAO CITY', 23.4, 468),
      ...row(1, 433, { ...full, name: 'SERRANO CLINIC', municipality: 'DAVAO CITY', street: [['UNIT DOOR 1 BLDG. 4, CORONET', 10], ['PROPERTY, BRGY. 40-D, QUIMPO', 0], ['BOULEVARD', -10.2]] }),
      ...row(2, 412.8, { ...full, name: 'SPMC', municipality: 'DAVAO CITY', street: 'J.P. LAUREL AVE., BAJADA,' }),
    ];
    const { rows } = parseYakap([page]);
    expect(rows.map((r: { street: string }) => r.street)).toEqual(['UNIT DOOR 1 BLDG. 4, CORONET PROPERTY, BRGY. 40-D, QUIMPO BOULEVARD', 'J.P. LAUREL AVE., BAJADA,']);
  });

  it('runs a phone list broken mid-number back together and repairs mis-decoded Ñ', () => {
    const page = [
      ...header(), item('REGION I', 23.4, 481, 10.2), item('LA UNION', 23.4, 468),
      ...row(1, 440, { ...full, name: 'LAS PIÃ‘AS CLINIC', municipality: 'SAN FERNANDO CITY', tel: [['072-', 10], ['6875804/09193603709/096613861', 0], ['5', -10]] }),
    ];
    const [r] = parseYakap([page]).rows;
    expect(r.tel).toBe('072-6875804/09193603709/0966138615');
    expect(r.name).toBe('LAS PIÑAS CLINIC');
  });

  it('stops on a page without the expected column headers, and flags gaps in the numbering', () => {
    expect(() => parseYakap([[item('NAME OF HEALTH FACILITY', 82, 508)]])).toThrow(/missing column headers/);
    const page = [...header(), item('REGION I', 23.4, 481, 10.2), item('ABRA', 23.4, 468), ...row(2, 440, { ...full, name: 'X', municipality: 'Y' })];
    expect(parseYakap([page]).warnings).toContain('row 1 is numbered 2');
  });

  it('cleans field values', () => {
    expect(asOfDate('List of Accredited YAKAP Clinics for CY 2026 Updated as of November 30, 2026')).toBe('2026-11-30');
    expect(isoDate('12/31/2027')).toBe('2027-12-31');
    expect(phoneNumbers('09273858485 / 09062667629')).toEqual(['09273858485', '09062667629']);
    expect(phoneNumbers('9177997644')).toEqual(['09177997644']);
    expect(phoneNumbers('746204798 / 288888811')).toEqual(['0746204798', '0288888811']);
    expect(phoneNumbers('8518-8602')).toEqual(['8518-8602']);
    expect(phoneNumbers('(02) 8288 8811 loc 2279')).toEqual(['(02) 8288 8811 loc 2279']);
    expect(phoneNumbers('NONE')).toEqual([]);
    expect(fixMojibake('DOÃ‘A AURORA, doÃ±a')).toBe('DOÑA AURORA, doña');
    expect(fixMojibake('PLAIN TEXT')).toBe('PLAIN TEXT');
    expect(provinceKey('PROVINCE OF RIZAL')).toBe(provinceKey('Rizal'));
    expect(provinceKey('ILOILO PROVINCE')).toBe(provinceKey('Iloilo'));
    expect(provinceKey('NORTH COTABATO')).toBe(provinceKey('Cotabato'));
    expect(provinceKey('MOUNTAIN PROVINCE')).toBe(provinceKey('Mountain Province'));
  });
});

const town = (psgc: string, name: string, kind = 'Municipality') => ({ psgc, name, kind });
const REGIONS = [
  { psgc: '0100000000', name: 'Region I (Ilocos Region)', kind: 'Region', children: [
    { psgc: '0102800000', name: 'Ilocos Norte', kind: 'Province', children: [town('0102811000', 'Banna'), town('0102812000', 'City of Laoag', 'City')] },
  ] },
  { psgc: '0500000000', name: 'Region V (Bicol Region)', kind: 'Region', children: [
    { psgc: '0501700000', name: 'Camarines Sur', kind: 'Province', children: [town('0501724000', 'City of Naga', 'City'), town('0501701000', 'Baao')] },
  ] },
  { psgc: '0700000000', name: 'Region VII (Central Visayas)', kind: 'Region', children: [
    { psgc: '0702200000', name: 'Cebu', kind: 'Province', children: [town('0702234000', 'City of Naga', 'City'), town('0702235000', 'Madridejos')] },
  ] },
  { psgc: '1300000000', name: 'National Capital Region (NCR)', kind: 'Region', children: [
    { psgc: '1303900000', name: 'NCR, City of Manila, First District (Not a Province)', kind: 'District', children: [town('1380600000', 'City of Manila', 'City')] },
    { psgc: '1307600000', name: 'NCR, Fourth District (Not a Province)', kind: 'District', children: [town('1381701000', 'Pateros'), town('1381500000', 'City of Taguig', 'City')] },
  ] },
];
const clinic = (no: number, province: string, municipality: string, region = 'REGION I') => ({ no, region, province, name: `CLINIC ${no}`, tel: '', email: '', street: '', municipality, expires: '12/31/2026', sector: 'G' });

describe('YAKAP town matching (build script)', () => {
  it('matches by name, bracketed name, spelling and city heading, and tells same-named cities apart by region', () => {
    const rows = [
      clinic(1, 'ILOCOS NORTE', 'LAOAG CITY'),
      clinic(2, 'ILOCOS NORTE', 'ESPIRITU (BANNA)'),
      clinic(3, 'CEBU PROVINCE', 'MADREDEJOS', 'REGION VII'),
      clinic(4, 'CITY OF MANILA', 'TONDO, MANILA', 'NATIONAL CAPITAL REGION & RIZAL'),
      clinic(5, 'NAGA CITY', 'NAGA CITY', 'REGION V'),
      clinic(6, 'PATEROS', 'PATEROS', 'NATIONAL CAPITAL REGION & RIZAL'),
      clinic(7, 'ILOCOS NORTE', 'NOWHERE'),
    ];
    const { matched, unmatched, unknownHeadings } = matchClinics(rows, REGIONS);
    expect(matched.map((m: { no: number; psgc: string; how: string }) => [m.no, m.psgc, m.how])).toEqual([
      [1, '0102812000', 'name'], [2, '0102811000', 'name'], [3, '0702235000', 'spelling'], [4, '1380600000', 'heading'], [5, '0501724000', 'name'], [6, '1381701000', 'name'],
    ]);
    expect(unmatched.map((u: { no: number }) => u.no)).toEqual([7]);
    expect(unknownHeadings).toEqual([]);
  });

  it('uses hand-checked overrides, and rejects one naming no town', () => {
    const { matched } = matchClinics([clinic(1, 'ILOCOS NORTE', 'NOWHERE')], REGIONS, { 'ILOCOS NORTE|NOWHERE': '0102811000' });
    expect(matched[0]).toMatchObject({ psgc: '0102811000', town: 'Banna', how: 'manual' });
    expect(() => matchClinics([], REGIONS, { 'X|Y': '9999999999' })).toThrow(/no town/);
  });

  it('publishes a cleaned record', () => {
    const [m] = matchClinics([{ ...clinic(1, 'ILOCOS NORTE', 'LAOAG CITY'), tel: '9177997644', sector: 'P' }], REGIONS).matched;
    expect(clinicRecord(m)).toEqual({
      no: 1, name: 'CLINIC 1', sector: 'private', street: '', municipality: 'LAOAG CITY', province: 'ILOCOS NORTE', philhealthRegion: 'REGION I',
      tel: '9177997644', phones: ['09177997644'], email: '', accreditedUntil: '2026-12-31', psgc: '0102812000', town: 'City of Laoag',
    });
  });
});
