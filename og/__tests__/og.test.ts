import { describe, expect, it } from 'vitest';
import { homeCard, placeCard, resolvePlace, type OgData } from '../card';
import { parseOgPath } from '../handler';

const data: OgData = {
  regions: [{ psgc: '0700000000', name: 'Region VII (Central Visayas)', kind: 'Region', children: [
    { psgc: '0702200000', name: 'Cebu', kind: 'Province', children: [{ psgc: '0730600000', name: 'City of Cebu', kind: 'City' }] },
  ] }],
  pop: { national: [100_000], provinces: { '0702200000': [50_000] }, towns: { '0730600000': [20_000] } },
  fac: { kinds: ['schools', 'health', 'amenities', 'hospitals'], totals: [100, 10, 20, 1], towns: { '0730600000': [8, 2, 3, 1] }, provinces: { '0702200000': [30, 4, 6, 1] } },
  shapes: { width: 100, height: 200, provinces: [{ psgc: '0702200000', region: '0700000000', d: 'M0,0L10,0L10,10Z' }] },
  logo: '<svg viewBox="0 0 272 60"><path d="M0 0H10V10Z" fill="#fff"/></svg>',
};
const text = (el: unknown): string => {
  if (typeof el === 'string') return el;
  if (Array.isArray(el)) return el.map(text).join(' ');
  if (el && typeof el === 'object' && 'props' in el) return text((el as { props: { children?: unknown } }).props.children);
  return '';
};

describe('share images', () => {
  it('maps image URLs to pages, rejecting anything else', () => {
    expect(parseOgPath('/og/home.png')).toBe('home');
    expect(parseOgPath('/og?p=places/0700000000/0702200000')).toEqual(['0700000000', '0702200000']);
    expect(parseOgPath('/og/places/0700000000/0702200000/0730600000.png')).toEqual(['0700000000', '0702200000', '0730600000']);
    expect(parseOgPath('/og/places/../../etc.png')).toBeNull();
    expect(parseOgPath('/og/other.png')).toBeNull();
  });
  it('resolves only real chains', () => {
    expect(resolvePlace(data.regions, ['0700000000', '0702200000'])?.map((e) => e.name)).toEqual(['Region VII (Central Visayas)', 'Cebu']);
    expect(resolvePlace(data.regions, ['0700000000', '0799900000'])).toBeNull();
  });
  it('puts the place, its parent and its positive figures on the card', () => {
    const t = text(placeCard(data, resolvePlace(data.regions, ['0700000000', '0702200000', '0730600000'])!));
    expect(t).toContain('City of Cebu');
    expect(t).toContain('City in Cebu');
    expect(t).toContain('20,000');
    expect(t).toContain('4.0 per 10,000'); // 8 schools for 20,000 people
    expect(text(homeCard(data))).toContain('Check this place');
  });
});
