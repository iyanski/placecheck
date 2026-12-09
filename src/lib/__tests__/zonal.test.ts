import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script without types
import { boundaryCode, boundaryTown, csvParser, doLabel, groupsOf, normClass, placeKey, rdoKey, scaleBreaks as buildBreaks, sheetOrder, stats, townSummary, zonalValue, zoneKeys } from '../../../scripts/lib/zonal.mjs';
import { RAMP, classOf, colorOf, filled, inGroup, phpShort, rampAt, shownGroups, streetKey, streetKeys, type Zone } from '../zonal';

describe('zonal build helpers', () => {
  it('parses quoted CSV with embedded commas, quotes, JSON and newlines across chunks', () => {
    const rows: string[][] = [];
    const p = csvParser((r: string[]) => rows.push(r));
    p.push('a,b,c\n1,"x, y","[""7300""]"\n2,"multi\nli');
    p.push('ne",""\n3,,last');
    p.end();
    expect(rows).toEqual([['a', 'b', 'c'], ['1', 'x, y', '["7300"]'], ['2', 'multi\nline', ''], ['3', '', 'last']]);
  });

  it('orders worksheets by the year of their Department Order, then sheet number', () => {
    expect(sheetOrder('Sheet 9 (DO 047-2023)')).toEqual([2023, 9]);
    expect(sheetOrder('Sheet 8 (DO 045-19) ')).toEqual([2019, 8]);
    expect(sheetOrder('Sheet 1 (DO 22-94)')).toEqual([1994, 1]);
    expect(sheetOrder('Sheet 11 (48-22)')).toEqual([2022, 11]);
    expect(sheetOrder('Sheet4 (DO 74-18')).toEqual([2018, 4]);
    expect(sheetOrder('Sheet 12 (DO015-2023)')).toEqual([2023, 12]);
    expect(sheetOrder('Sarangani Province')).toEqual([0, 0]);
    expect(doLabel('Sheet 8 (DO 45-19)')).toBe('DO 045-2019');
  });

  it('reads the new zonal value from multi-column schedules', () => {
    expect(zonalValue(['7300'])).toBe(7300);
    // previous revision, BIR / appraiser / assessor recommendations, then the new value
    expect(zonalValue(['450', '720.46', '718', '450', '719'])).toBe(719);
    expect(zonalValue(['**', '989.9', '1042', '600', '1016'])).toBe(1016);
    expect(zonalValue(['18000', 'NEW'])).toBe(18000);
    expect(zonalValue(['25000', '25000', '0'])).toBe(25000);
    expect(zonalValue(['1,250.50'])).toBe(1250.5);
    expect(zonalValue(['11000', '8000'], true)).toBe(11000);
    expect(zonalValue(['', '**'])).toBeNull();
  });

  it('normalises classes and groups them for the map layers', () => {
    expect(normClass('**CR')).toBe('CR');
    expect(normClass('RR* ')).toBe('RR');
    expect(groupsOf('RR')).toEqual(['res', 'all']);
    expect(groupsOf('RR3')).toEqual(['res', 'all']);
    expect(groupsOf('CR2')).toEqual(['com', 'all']);
    expect(groupsOf('I')).toEqual(['ind', 'all']);
    expect(groupsOf('A50')).toEqual(['agr', 'all']);
    expect(groupsOf('A49/A50')).toEqual(['agr', 'all']);
    expect(groupsOf('X')).toEqual(['all']);
    expect(groupsOf('RC')).toEqual([]);
  });

  it('summarises and breaks values', () => {
    expect(stats([100, 300, 200])).toEqual([200, 200, 100, 300, 3]);
    expect(stats([])).toBeNull();
    // A long-tailed spread like the barangay averages: ₱20 to ₱350,000.
    const tail = Array.from({ length: 3000 }, (_, i) => Math.round(20 * Math.exp((i / 2999) ** 1.6 * Math.log(17500))));
    const b = buildBreaks(tail);
    expect(b).toHaveLength(10);
    expect(b.every((x: number, i: number) => i === 0 || x > b[i - 1])).toBe(true);
    // Above the median, steps are (roughly, after rounding) equal multiples of each other.
    const ratios = b.slice(5).map((x: number, i: number) => x / b[4 + i]);
    expect(Math.max(...ratios) / Math.min(...ratios)).toBeLessThan(1.15);
    expect(buildBreaks([1, 2, 3])).toBeNull();
  });

  it('maps PSGC Q2 2024 codes onto the boundary files', () => {
    expect(rdoKey('RDO No. 13-Tuguegarao City, Cagayan')).toBe('13');
    expect(rdoKey('RDO No. 25A-West, Bulacan')).toBe('25A');
    expect(boundaryTown('1380605000')).toBe('1380600000'); // Santa Cruz, Manila
    expect(boundaryTown('1906602000')).toBe('0906602000'); // Jolo, Sulu
    expect(boundaryCode('1906602001')).toBe('0906602001');
    expect(boundaryTown('0102812000')).toBe('0102812000');
  });
});

describe('zonal client helpers', () => {
  it('matches app groups to the build groups', () => {
    for (const cls of ['RR', 'RR3', 'R', 'CR', 'CR1', 'I', 'I2', 'A', 'A40', 'A49/A50', 'X', 'GP', 'RC', 'CC', 'PS']) {
      const groups = groupsOf(cls) as string[];
      for (const g of ['res', 'com', 'ind', 'agr', 'all'] as const) expect(inGroup(cls, g), `${cls} ${g}`).toBe(groups.includes(g));
    }
  });

  it('fills blank street and vicinity cells down, as the schedules mean them', () => {
    const z: Zone = { b: 'x', l: 'POBLACION', r: [
      ['RIZAL ST', 'A ST - B ST', 'RR', 7300, 0, 1],
      ['', 'B ST - C ST', 'CR', 8700, 0, 2],
      ['', '', 'RR', 7000, 0, 3],
      ['MABINI ST', '', 'RR', 5000, 0, 4],
    ] };
    expect(filled(z).map((f) => [f.street, f.vicinity, f.carried])).toEqual([
      ['RIZAL ST', 'A ST - B ST', false],
      ['RIZAL ST', 'B ST - C ST', true],
      ['RIZAL ST', 'B ST - C ST', true],
      ['MABINI ST', '', false],
    ]);
  });

  it('matches schedule street labels to OpenStreetMap names', () => {
    expect(streetKey('GEN. LUNA ST.')).toBe('GENERAL LUNA STREET');
    expect(streetKey('General Luna Street')).toBe('GENERAL LUNA STREET');
    expect(streetKey('Sta. Rosa Ave (formerly X)')).toBe('SANTA ROSA AVENUE');
    expect(streetKey('INTERIOR')).toBe('');
    expect(streetKey('ALL OTHER STREETS')).toBe('');
    expect(streetKeys('RIZAL ST / BONIFACIO ST')).toEqual(expect.arrayContaining(['RIZAL STREET', 'BONIFACIO STREET', 'RIZAL']));
    expect(streetKeys('Rizal')).toContain('RIZAL');
  });

  it('classes values against breaks and formats pesos', () => {
    expect(classOf(100, [300, 540])).toBe(0);
    expect(classOf(300, [300, 540])).toBe(1);
    expect(classOf(9999, [300, 540])).toBe(2);
    expect(phpShort(820)).toBe('₱820');
    expect(phpShort(1200)).toBe('₱1.2K');
    expect(phpShort(35000)).toBe('₱35K');
    expect(phpShort(2160000)).toBe('₱2.2M');
  });

  it('matches workbook and zone labels to PSGC names', () => {
    expect(placeKey('Science City of Muñoz')).toBe('MUNOZ');
    expect(placeKey('ANTIPOLO CITY')).toBe(placeKey('City of Antipolo'));
    expect(placeKey('Poblacion (Pob.)')).toBe('POBLACION');
    expect(placeKey('840')).toBe(placeKey('Barangay 840'));
    expect(placeKey('STA. CRUZ')).toBe(placeKey('Santa Cruz'));
    expect(zoneKeys('DASMARIÑAS VILLAGE')).toContain(placeKey('Dasmariñas'));
    expect(zoneKeys('SAN LORENZO -   SAN LORENZO VILLAGE*')).toContain('SAN LORENZO');
    expect(zoneKeys('POST PROPER NORTHSIDE (continuation)')).toEqual(['POST PROPER NORTHSIDE']);
    // A numbered zone isn't Barangay 15.
    expect(zoneKeys('15 - CONSULAR AREA')).not.toContain('15');
  });

  it('cuts a small regional scale and spreads a short one from green to red', () => {
    // NCR has 17 cities: the regional scales accept as few as 8 figures.
    expect(buildBreaks([1, 2, 3], 8)).toBeNull();
    const b = buildBreaks([100, 120, 150, 200, 260, 330, 400, 520, 640, 800, 1000, 1300, 1600, 2000], 8);
    expect(b.length).toBe(10);
    expect(b.every((x: number, i: number) => i === 0 || x > b[i - 1])).toBe(true);
    expect(buildBreaks([500, 500, 500, 500, 500, 500, 500, 500], 8)).toBeNull();
    expect(RAMP).toHaveLength(11);
    expect(rampAt(4, 10)).toBe(RAMP[4]);
    expect(rampAt(0, 2)).toBe(RAMP[0]);
    expect(rampAt(1, 2)).toBe(RAMP[5]);
    expect(rampAt(2, 2)).toBe(RAMP[10]);
    expect(colorOf(10_000, [100, 200])).toBe(RAMP[10]);
    expect(colorOf(null, [100, 200])).not.toBe(RAMP[0]);
  });

  it('slims a town file to its figures, its schedules and how many entries sit on no barangay', () => {
    const src = (sheet: string) => ({ rdo: 'RDO No. 1', do: doLabel(sheet), sheet, workbook: 'w.xls', url: 'https://bir/x.zip' });
    const doc = {
      code: '0100000000', name: 'Town', province: 'p', region: 'r',
      src: [src('Sheet 3 (DO 12-2016)'), src('Sheet 9 (DO 047-2023)')],
      s: { res: [100, 100, 100, 100, 2] },
      b: { '0100000001': { n: 'Uno', s: { res: [100, 100, 100, 100, 1] }, nb: 1 } },
      z: [{ b: '0100000001', l: 'UNO', r: [['A ST', '', 'RR', 100, 0, 5]] }, { b: '', l: 'ZONE 9', m: 'u', r: [['B ST', '', 'RR', 100, 1, 6], ['', '', 'CR', 200, 1, 7]] }],
    };
    expect(townSummary(doc)).toEqual({
      code: '0100000000', name: 'Town', y: 2023, e: 3, u: 2, s: doc.s,
      src: [{ rdo: 'RDO No. 1', do: 'DO 012-2016', url: 'https://bir/x.zip' }, { rdo: 'RDO No. 1', do: 'DO 047-2023', url: 'https://bir/x.zip' }],
      b: { '0100000001': { n: 'Uno', s: { res: [100, 100, 100, 100, 1] } } },
    });
    expect(townSummary({ ...doc, src: [src('Sarangani Province')] }).y).toBeUndefined();
  });

  it('shows the land classes a place has, and all land only when it has none of them', () => {
    expect(shownGroups({ com: [1, 1, 1, 1, 1], res: [1, 1, 1, 1, 1], all: [1, 1, 1, 1, 2] })).toEqual(['res', 'com']);
    expect(shownGroups({ all: [1, 1, 1, 1, 1] })).toEqual(['all']);
    expect(shownGroups({})).toEqual([]);
  });
});
