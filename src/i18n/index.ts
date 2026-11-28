// Languages: English (the source), Filipino and Cebuano. English pages live at the root; the others
// under /fil/ and /ceb/, so each language has its own address for search engines and sharing.
//
// Strings are keyed by their English text (gettext style): t('Schools nearby') returns the Filipino
// or Cebuano version when the catalog has one, and the English otherwise, so an untranslated string
// never shows up blank. Place names, agency names and figures are never translated.
import { ceb } from './ceb';
import { fil } from './fil';

export const LOCALES = ['en', 'fil', 'ceb'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_INFO: Record<Locale, { short: string; name: string; og: string; number: string }> = {
  en: { short: 'EN', name: 'English', og: 'en_PH', number: 'en-PH' },
  fil: { short: 'FIL', name: 'Filipino', og: 'fil_PH', number: 'fil-PH' },
  ceb: { short: 'CEB', name: 'Cebuano', og: 'ceb_PH', number: 'en-PH' },
};

const CATALOGS: Record<Locale, Record<string, string>> = { en: {}, fil, ceb };
const PREFIX = /^\/(fil|ceb)(?=\/|$)/;

export const isLocale = (s: string): s is Locale => (LOCALES as readonly string[]).includes(s);

/** "/fil/places/" -> "fil"; anything without a prefix is English. */
export const localeOf = (pathname: string): Locale => (PREFIX.exec(pathname)?.[1] as Locale | undefined) ?? 'en';

/** "/fil/places/" -> "/places/"; "/ceb" -> "/". */
export const stripLocale = (pathname: string) => pathname.replace(PREFIX, '') || '/';

/**
 * An internal page link in the given language. External links, hash links and files (anything whose
 * last path segment has a dot, such as /data/pop2020/index.json or /logo.svg) are left alone.
 */
export function withLocale(href: string, locale: Locale): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut);
  const rest = cut < 0 ? '' : href.slice(cut);
  if (/\.[a-z0-9]+$/i.test(path.split('/').pop() ?? '')) return href;
  const base = stripLocale(path);
  return (locale === 'en' ? base : `/${locale}${base}`) + rest;
}

/** The language of the page being shown (or prerendered: build-seo sets a location per page). */
export const currentLocale = (): Locale => (typeof location === 'undefined' ? 'en' : localeOf(location.pathname));

export type Vars = Record<string, string | number>;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

export const translate = (locale: Locale, s: string, vars?: Vars) => fill(CATALOGS[locale][s] ?? s, vars);

/** Translate an English UI string into the current page's language. */
export const t = (s: string, vars?: Vars) => translate(currentLocale(), s, vars);

/** Every key in a catalog, for the tests. */
export const catalog = (locale: Locale) => CATALOGS[locale];
