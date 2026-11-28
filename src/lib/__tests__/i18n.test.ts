import { describe, expect, it } from 'vitest';
import { catalog, localeOf, stripLocale, translate, withLocale } from '../../i18n';
import buildSeo from '../../../scripts/build-seo.mjs?raw';

// All app source (not tests or the catalogs themselves) plus the prerender script, as text.
const files = import.meta.glob(['../../**/*.{ts,tsx}', '!../../**/__tests__/**', '!../../i18n/**'], { query: '?raw', import: 'default', eager: true });
const SOURCE = [...Object.values(files), buildSeo].join('\n');
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const fil = catalog('fil'), ceb = catalog('ceb');

describe('locale paths', () => {
  it('reads and strips the language prefix', () => {
    expect(localeOf('/fil/places/')).toBe('fil');
    expect(localeOf('/ceb')).toBe('ceb');
    expect(localeOf('/filipino/')).toBe('en');
    expect(stripLocale('/ceb/places/0700000000/')).toBe('/places/0700000000/');
    expect(stripLocale('/fil')).toBe('/');
  });

  it('prefixes internal pages and leaves files, hashes and other sites alone', () => {
    expect(withLocale('/', 'fil')).toBe('/fil/');
    expect(withLocale('/?q=Lahug&lat=10.3', 'ceb')).toBe('/ceb/?q=Lahug&lat=10.3');
    expect(withLocale('/fil/places/', 'en')).toBe('/places/');
    expect(withLocale('/fil/about/#corrections', 'ceb')).toBe('/ceb/about/#corrections');
    expect(withLocale('/data/pop2020/index.json', 'fil')).toBe('/data/pop2020/index.json');
    expect(withLocale('#main', 'fil')).toBe('#main');
    expect(withLocale('https://crimewatch.bettergov.ph/', 'fil')).toBe('https://crimewatch.bettergov.ph/');
  });
});

describe('catalogs', () => {
  it('fills placeholders and falls back to English', () => {
    expect(translate('fil', 'within {d}', { d: '1 km' })).toBe('sa loob ng 1 km');
    expect(translate('ceb', 'Schools nearby')).toBe('Duol nga eskwelahan');
    expect(translate('fil', 'A string nobody translated')).toBe('A string nobody translated');
  });

  it('Filipino and Cebuano cover the same strings', () => {
    expect(Object.keys(ceb).sort()).toEqual(Object.keys(fil).sort());
  });

  it('every key is still used somewhere, so stale strings get noticed', () => {
    const unused = Object.keys(fil).filter((k) => !SOURCE.includes(k) && !SOURCE.includes(JSON.stringify(k).slice(1, -1)));
    expect(unused).toEqual([]);
  });

  it('every t() string in the code is translated', () => {
    const used = [...SOURCE.matchAll(/\btr?\(\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    expect([...new Set(used.filter((k) => !(k in fil)))]).toEqual([]);
  });

  it('translations keep the placeholders of the English', () => {
    for (const [name, cat] of [['fil', fil], ['ceb', ceb]] as const) {
      for (const [k, v] of Object.entries(cat)) {
        // {rank} is an English ordinal ("3rd"); other languages use the plain number {n}.
        const want = holes(k).map((h) => (h === 'rank' ? 'n' : h)).sort();
        expect([name, k, holes(v)]).toEqual([name, k, want]);
      }
    }
  });
});
