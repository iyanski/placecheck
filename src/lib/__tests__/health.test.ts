import { describe, expect, it } from 'vitest';
import { cellKey, cellsAround, classify, mergeHealth, ownershipOf, sameFacility, CELL_DEG, HEALTH_RADIUS_M, type UpRow } from '../health';
// @ts-expect-error plain ESM build script
import { cellKey as buildCellKey, healthCells, CELL_DEG as BUILD_CELL_DEG } from '../../../scripts/lib/health.mjs';
import type { Poi } from '../osm';

const at = { lon: 123.9494, lat: 10.3103 };
/** A point dx metres east of `at`. */
const east = (dx: number) => ({ lon: at.lon + dx / (111320 * Math.cos((at.lat * Math.PI) / 180)), lat: at.lat });
const poi = (name: string | undefined, dx: number, tags: Record<string, string> = {}): Poi => ({ id: `node/${dx}`, name, tags: { amenity: 'clinic', ...tags }, group: 'health', distance: dx, ...east(dx) });
const row = (name: string, dx: number): UpRow => { const p = east(dx); return [name, p.lon, p.lat]; };

describe('health facility kinds', () => {
  it('reads the kind from the name, typos included', () => {
    expect(classify('Bantacan Barangay Health Station')).toBe('station');
    expect(classify('Alegria Barangay Healtth Station')).toBe('station');
    expect(classify('Culipapa Sub Station')).toBe('station');
    expect(classify('Barangay 12 Health Center')).toBe('station');
    expect(classify('Carcar Rural Health Unit I')).toBe('centre');
    expect(classify('Guiuan Main Halth Center')).toBe('centre');
    expect(classify('Buhangin Helthcenter')).toBe('centre');
    expect(classify('Camarines Norte Provincial Hospital')).toBe('hospital');
    expect(classify('Charles W. Selby Memorial Hosp., Inc.')).toBe('hospital');
    expect(classify('Our Lady of the Rule Maternity and General Hospital')).toBe('hospital');
    expect(classify('Carlos Lying In Clinic')).toBe('birthing');
    expect(classify("Fe's Birthing Home")).toBe('birthing');
    expect(classify('Mercy Maternity Center, Inc.')).toBe('birthing');
    expect(classify('Simbajon Medical Clinic')).toBe('clinic');
  });

  it('falls back to OSM tags, then to clinic (OSM) or health centre (UP WebGIS)', () => {
    expect(classify('Chong Hua', { amenity: 'hospital' })).toBe('hospital');
    expect(classify('Dr. Reyes', { amenity: 'doctors' })).toBe('clinic');
    expect(classify('Zuellig Family Foundation')).toBe('centre');
  });

  it('says public or private only when it knows', () => {
    expect(ownershipOf('station', 'Maputi Barangay Health Station')).toBe('public');
    expect(ownershipOf('hospital', 'Kidapawan City Hospital')).toBe('public');
    expect(ownershipOf('hospital', 'Tuburan District Hospital')).toBe('public');
    expect(ownershipOf('hospital', 'Cebu Doctors Hospital')).toBeUndefined();
    expect(ownershipOf('hospital', 'Makati Medical Center', { operator_type: 'private' })).toBe('private');
    expect(ownershipOf('clinic', 'Anything', { operator_type: 'government' })).toBe('public');
    expect(ownershipOf('centre', 'Mercy Maternity Center, Inc.')).toBe('private');
    expect(ownershipOf('centre', 'House Of Hope')).toBeUndefined(); // a health centre only by default, not by name
  });
});

describe('merging OpenStreetMap and UP WebGIS', () => {
  it('matches the same facility by place and name, not by place alone', () => {
    expect(sameFacility({ name: 'Lapu-Lapu City Hospital', ...east(0) }, { name: 'Lapu-lapu City Hospital', ...east(40) })).toBe(true);
    expect(sameFacility({ name: 'Gaisano Dental Clinic', ...east(0) }, { name: 'Gaisano Medical Clinic', ...east(10) })).toBe(true);
    expect(sameFacility({ name: 'Reyes Dental Clinic', ...east(0) }, { name: 'Santos Eye Clinic', ...east(10) })).toBe(false);
    expect(sameFacility({ name: 'Pusok Health Center', ...east(0) }, { name: 'Pusok Health Center', ...east(900) })).toBe(false);
  });

  it('lists both sources once each, nearest first, keeping OSM details', () => {
    const h = mergeHealth(at,
      [poi('Lapu-Lapu City Hospital', 900, { amenity: 'hospital', healthcare_speciality: 'general;emergency' }), poi('Smile Dental Clinic', 300, { operator_type: 'private' }), poi(undefined, 100)],
      [row('Lapu-lapu City Hospital', 920), row('Pusok Barangay Health Station', 500), row('Far Rural Health Unit', HEALTH_RADIUS_M + 500), row('Mactan Doctors Hospital', 6000)]);
    expect(h.list.map((f) => f.name)).toEqual(['Smile Dental Clinic', 'Pusok Barangay Health Station', 'Lapu-Lapu City Hospital']);
    const hosp = h.list[2];
    expect(hosp).toMatchObject({ kind: 'hospital', ownership: 'public', speciality: 'general, emergency', osmId: 'node/900', sources: ['osm', 'upwebgis'] });
    expect(h.list[0]).toMatchObject({ kind: 'clinic', ownership: 'private' });
    expect(h.counts).toMatchObject({ hospital: 1, clinic: 1, station: 1, centre: 0 });
    expect(h.nearestHospital?.name).toBe('Lapu-Lapu City Hospital');
  });

  it('lists a facility OSM maps twice once, and keeps specialities short', () => {
    const h = mergeHealth(at, [poi('National Kidney and Transplant Institute', 250, { amenity: 'hospital', healthcare_speciality: 'a;b;c;d;e' }), poi('National Kidney and Transplant Institute', 380, { amenity: 'hospital' })], []);
    expect(h.list).toHaveLength(1);
    expect(h.list[0].speciality).toBe('a, b, c, …');
  });

  it('finds the nearest hospital beyond the list radius', () => {
    const h = mergeHealth(at, [], [row('Pusok Barangay Health Station', 500), row('Mactan Doctors Hospital', 6000), row('Far Hospital', 9000)]);
    expect(h.list).toHaveLength(1);
    expect(h.nearestHospital).toMatchObject({ name: 'Mactan Doctors Hospital' });
    expect(Math.round(h.nearestHospital!.distance / 100)).toBe(60);
    expect(mergeHealth(at, [], [row('Too Far Hospital', 12000)]).nearestHospital).toBeUndefined();
  });
});

describe('hosted cells', () => {
  it('uses the same cell grid as the build', () => {
    expect(CELL_DEG).toBe(BUILD_CELL_DEG);
    for (const [lon, lat] of [[121.0244, 14.5547], [123.9494, 10.3103], [125.6, 7.07], [121.0, 14.4]]) expect(cellKey(lon, lat)).toBe(buildCellKey(lon, lat));
  });

  it('reads every cell a search can reach', () => {
    const cells = cellsAround(at, 10_000);
    expect(cells).toContain(cellKey(at.lon, at.lat));
    expect(cells.length).toBeLessThanOrEqual(4);
    expect(cellsAround({ lon: 121.0001, lat: 14.0001 }, 10_000)).toEqual(expect.arrayContaining([cellKey(120.99, 13.99), cellKey(121.01, 14.01)]));
  });

  it('builds cells from critical-facilities records, once each', () => {
    const rec = (type: string, name: string, lon: number, lat: number) => ({ type, name, geometry: { type: 'Point', coordinates: [lon, lat] } });
    const { cells, kept, skipped } = healthCells([
      rec('hospital', 'A Health Center', 123.9, 10.3), rec('hospital', 'A  Health Center', 123.900001, 10.3), rec('school', 'A School', 123.9, 10.3),
      rec('hospital', '', 123.9, 10.3), rec('hospital', 'B Hospital', 121.02, 14.55),
    ]);
    expect(kept).toBe(2);
    expect(skipped).toBe(2);
    expect(cells[cellKey(123.9, 10.3)]).toEqual([['A Health Center', 123.9, 10.3]]);
  });
});
