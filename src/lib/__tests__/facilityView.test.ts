import { describe, expect, it } from 'vitest';
import { facilityView, per10k, type FacDoc, type PopDoc } from '../facilities';

const fac: FacDoc = {
  kinds: ['schools', 'health', 'amenities', 'hospitals'],
  totals: [100, 40, 60, 5],
  towns: { '0702201000': [10, 4, 6, 1], '0702202000': [2, 1, 0, 0] },
  provinces: { '0702200000': [12, 5, 6, 1], '0704600000': [8, 2, 2, 0], '1303900000': [50, 10, 30, 3] },
};
const pop: PopDoc = { national: [1_000_000], provinces: { '0702200000': [20_000], '0704600000': [10_000] }, towns: { '0702201000': [10_000] } };

describe('facilityView', () => {
  it('gives a town its counts, amenities as shops and services only (health is separate), and province and national comparisons', () => {
    const v = facilityView(fac, pop, 'municity', '0702201000', 'Town', { psgc: '0702200000', name: 'Prov' })!;
    expect(v.here).toEqual({ schools: 10, hospitals: 1, health: 4, services: 6, amenities: 6, pop: 10_000 });
    expect(v.compare.map((c) => c.name)).toEqual(['Prov', 'Philippines']);
    expect(per10k(v.here.schools, v.here.pop)).toBe(10);
    expect(per10k(v.compare[1].f.schools, v.compare[1].f.pop)).toBe(1);
  });
  it('sums a region from the provinces whose code starts with its own', () => {
    const v = facilityView(fac, pop, 'region', '0700000000', 'Region')!;
    expect(v.here.schools).toBe(20);
    expect(v.here.pop).toBe(30_000);
    expect(v.compare.map((c) => c.name)).toEqual(['Philippines']);
  });
  it('has no rate without population, and nothing for an unknown place', () => {
    expect(facilityView(fac, pop, 'municity', '0702202000', 'Small')!.here.pop).toBeUndefined();
    expect(per10k(3, undefined)).toBeNull();
    expect(facilityView(fac, pop, 'municity', '9999999999', 'None')).toBeUndefined();
  });
});
