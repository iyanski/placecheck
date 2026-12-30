// Site chrome, following CrimeWatch: beta strip, utility bar, masthead with search, primary nav, footer.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, navigate } from '../lib/router';
import { reportUrl, searchUrl } from '../lib/urls';
import { SearchBox } from './SearchBox';
import { Wrap } from './ui';
import { ProjectsMenu } from './ProjectsMenu';
import { ConsentBar } from './ConsentBar';
import { openConsent } from '../lib/consent';
import { currentLocale, LOCALE_INFO, LOCALES, t } from '../i18n';
import { setThemePref, THEME_PREFS, useThemePref, type ThemePref } from '../lib/theme';

const PRIMARY = [
  { href: '/', label: 'Home' },
  { href: '/places/', label: 'Places' },
  { href: '/zonal/', label: 'Zonal values' },
  { href: '/methodology/', label: 'Methodology' },
  { href: '/data/', label: 'Open data' },
];
const UTILITY = [
  { href: '/sources/', label: 'Data sources' },
  { href: '/ai/', label: 'AI assistants' },
  { href: '/accessibility/', label: 'Accessibility' },
  { href: '/privacy/', label: 'Privacy' },
  { href: '/about/', label: 'About' },
];

const isCurrent = (path: string, href: string) => (href === '/' ? path === '/' : path.startsWith(href));

/** Masthead search: any page can start a report. */
export function HeaderSearch({ initial = '' }: { initial?: string }) {
  const [q, setQ] = useState(initial);
  return <SearchBox big={false} value={q} busy={false} onChange={setQ} onSubmit={(t) => t.trim() && navigate(searchUrl(t))} onPick={(p) => navigate(reportUrl(p))} />;
}

/**
 * EN | FIL | CEB. Each links to the same page in that language, keeping the query (an open report)
 * and the scroll position.
 */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const here = currentLocale();
  const target = typeof location === 'undefined' ? '/' : location.pathname + location.search + location.hash;
  return (
    <nav aria-label={t('Language')} className={`flex items-center gap-1.5 font-mono-ed text-[11px] font-semibold uppercase tracking-[0.12em] ${className}`}>
      {LOCALES.map((l, i) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          {i > 0 && <span aria-hidden="true" className="opacity-50">|</span>}
          <Link href={target} locale={l} keepScroll lang={l} hrefLang={l} title={LOCALE_INFO[l].name} aria-current={l === here ? 'true' : undefined}
            className={`px-1 py-0.5 no-underline hover:underline ${l === here ? 'bg-white text-ed-navy-2' : 'text-white'}`}>
            <span aria-hidden="true">{LOCALE_INFO[l].short}</span><span className="sr-only">{LOCALE_INFO[l].name}</span>
          </Link>
        </span>
      ))}
    </nav>
  );
}

const THEME_LABEL: Record<ThemePref, string> = { system: 'Match system', light: 'Light', dark: 'Dark' };
const THEME_ICON: Record<ThemePref, ReactNode> = {
  system: <><rect x="2" y="3" width="12" height="8.5" /><path d="M5.5 14h5M8 11.5V14" /></>,
  light: <><circle cx="8" cy="8" r="3" /><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.4 1.4M11.55 11.55l1.4 1.4M3.05 12.95l1.4-1.4M11.55 4.45l1.4-1.4" /></>,
  dark: <path d="M13.5 9.8A5.8 5.8 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3Z" />,
};

/** Colour theme: match the system (the default), light or dark. */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const pref = useThemePref();
  return (
    <div role="group" aria-label={t('Colour theme')} className={`flex items-center gap-0.5 ${className}`}>
      {THEME_PREFS.map((p) => (
        <button key={p} type="button" onClick={() => setThemePref(p)} aria-pressed={p === pref} title={t(THEME_LABEL[p])}
          className={`grid size-6 cursor-pointer place-items-center border-0 p-0 ${p === pref ? 'bg-white text-ed-navy-2' : 'bg-transparent text-white hover:bg-white/15'}`}>
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">{THEME_ICON[p]}</svg>
          <span className="sr-only">{t(THEME_LABEL[p])}</span>
        </button>
      ))}
    </div>
  );
}

export function Shell({ path, search, children }: { path: string; search: ReactNode; children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [projects, setProjects] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [menu]);
  // Close the menus on navigation.
  useEffect(() => { setMenu(false); setProjects(false); }, [path]);
  return (
    <div className="flex min-h-screen flex-col font-sans-ed">
      <a href="#main" className="skip-link">{t('Skip to main content')}</a>
      <header role="banner" className="relative border-b-2 border-ed-navy-ink bg-ed-paper">
        <div className="bg-ed-navy-2 text-white">
          <Wrap className="flex items-start gap-3 py-2 text-[13px] leading-snug md:items-center max-md:text-[12px]">
            <span className="inline-flex shrink-0 items-center border border-white bg-white px-2 py-[3px] font-mono-ed text-[10px] font-semibold uppercase tracking-[0.14em] text-ed-navy-2 max-sm:hidden">{t('Independent')}</span>
            <p className="m-0 min-w-0 flex-1">
              <span className="max-sm:hidden">{t('PlaceCheck is an independent, open-source civic-tech project built on open data. It is not a government website.')}</span>
              {/* Phones get the short version, so the strip stays two lines with the language switch beside it. */}
              <span className="sm:hidden">{t('Independent project, not a government website.')}</span>
              <Link href="/about/" className="ml-1 inline-block whitespace-nowrap bg-ed-navy-ink px-2 py-0.5 font-semibold text-white no-underline hover:underline">{t('How we work')}</Link>
            </p>
            <div className="flex shrink-0 items-center gap-3 max-sm:flex-col max-sm:items-end max-sm:gap-1.5">
              <LanguageSwitch />
              <ThemeSwitch />
            </div>
          </Wrap>
        </div>
        <Wrap>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-b border-ed-rule py-2.5 text-[12px] text-ed-ink-3 max-md:hidden">
            <span>{t('Open data, every figure sourced')}</span>
            <nav aria-label={t('Utility')} className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
              {UTILITY.map((u, i) => (
                <span key={u.href} className="inline-flex items-center gap-4">
                  {i > 0 && <span aria-hidden="true" className="text-ed-rule-strong">|</span>}
                  <Link href={u.href} aria-current={isCurrent(path, u.href) ? 'page' : undefined} className="text-ed-ink-3 no-underline hover:text-ed-navy">{t(u.label)}</Link>
                </span>
              ))}
            </nav>
          </div>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-8 py-6 max-lg:grid-cols-[auto_auto] max-lg:justify-between max-md:gap-3 max-md:py-3">
            <Link href="/" className="inline-flex items-center no-underline">
              <img src="/logo.svg" width="272" height="60" alt={t('PlaceCheck home')} className="block h-11 w-auto max-md:h-9 dark:hidden" />
              <img src="/logo-white.svg" width="272" height="60" alt={t('PlaceCheck home')} className="hidden h-11 w-auto max-md:h-9 dark:block" />
            </Link>
            <div className="max-w-[300px] border-l border-ed-rule pl-6 font-mono-ed text-[10px] uppercase leading-tight tracking-[0.16em] text-ed-ink-3 max-xl:hidden">
              {t('Area reports for any address in the Philippines, from open data')}
            </div>
            <div className="flex items-center gap-3.5 max-md:gap-2">
              <div className="w-[380px] max-lg:hidden">{search}</div>
              <ProjectsMenu open={projects} setOpen={(o) => { setProjects(o); if (o) setMenu(false); }} />
              <button type="button" aria-expanded={menu} aria-controls="mobile-nav" onClick={() => setMenu((m) => !m)}
                className="hidden h-11 items-center border border-ed-line px-4 text-[14px] font-semibold text-ed-ink hover:bg-ed-navy-tint max-lg:inline-flex">
                {menu ? t('Close') : t('Menu')}
              </button>
            </div>
          </div>
        </Wrap>
        <nav aria-label={t('Primary')} className="border-t border-ed-rule bg-ed-paper max-lg:hidden">
          <Wrap className="flex flex-wrap items-stretch">
            {PRIMARY.map((n) => {
              const cur = isCurrent(path, n.href);
              return (
                <Link key={n.href} href={n.href} aria-current={cur ? 'page' : undefined}
                  className={`inline-flex items-center whitespace-nowrap px-3 py-3 font-sans-ed text-[15px] font-semibold no-underline transition-colors hover:bg-ed-navy-tint hover:text-ed-navy xl:px-5 ${cur ? 'bg-ed-navy-tint text-ed-navy' : 'text-ed-ink-2'}`}>
                  {t(n.label)}
                </Link>
              );
            })}
          </Wrap>
        </nav>
        {menu && (
          <nav id="mobile-nav" aria-label={t('Menu')} className="border-t border-ed-rule bg-ed-paper lg:hidden">
            <Wrap className="flex flex-col gap-1 py-4">
              <div className="mb-3">{search}</div>
              {[...PRIMARY, ...UTILITY].map((n) => (
                <Link key={n.href} href={n.href} onClick={() => setMenu(false)} aria-current={isCurrent(path, n.href) ? 'page' : undefined}
                  className="border-b border-ed-rule py-2.5 font-sans-ed text-[16px] font-semibold text-ed-ink-2 no-underline hover:text-ed-navy">{t(n.label)}</Link>
              ))}
            </Wrap>
          </nav>
        )}
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">{children}</main>

      <footer className="mt-20 bg-ed-navy-ink pb-8 pt-14 text-[15px] text-white/80 max-md:pt-10">
        <Wrap>
          <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr] md:grid-cols-2">
            <div className="lg:pr-6">
              <img src="/logo-white.svg" width="272" height="60" alt="PlaceCheck" className="block h-10 w-auto" />
              <p className="mt-5 max-w-measure leading-relaxed">{t('PlaceCheck is an independent, nonpartisan civic technology project that puts the open data for any Philippine address on one page. It is not a government website; every figure links to the agency that published it, and figures describe areas, not people.')}</p>
              <div className="mt-6 flex flex-wrap gap-2.5">
                {['Open source', 'Open data'].map((b) => (
                  <span key={b} className="border border-white/50 px-2.5 py-1 font-mono-ed text-[10px] uppercase tracking-[0.14em] text-white/75">{t(b)}</span>
                ))}
              </div>
            </div>
            <FooterCol title="Explore" links={[{ href: '/', label: 'Check an address' }, { href: '/places/', label: 'Places directory' }]} />
            <FooterCol title="Data" links={[{ href: '/data/', label: 'Open data and downloads' }, { href: '/sources/', label: 'Data sources' }, { href: '/data/#api', label: 'Static JSON paths' }, { href: '/ai/', label: 'Use with AI assistants' }]} />
            <FooterCol title="Understand" links={[{ href: '/methodology/', label: 'Methodology' }, { href: '/methodology/#tags', label: 'Reading the tags' }, { href: '/methodology/#limits', label: 'Known limitations' }]} />
            <FooterCol title="About" links={[
              { href: '/about/', label: 'About PlaceCheck' }, { href: '/privacy/', label: 'Privacy' }, { href: '/accessibility/', label: 'Accessibility' },
              { href: '/about/#corrections', label: 'Report an error' },
              { href: 'https://github.com/iyanski/placecheck', label: 'GitHub', external: true },
              { href: 'https://crimewatch.bettergov.ph/', label: 'CrimeWatch', external: true },
              { href: 'https://about.bettergov.ph/volunteer/', label: 'Volunteer', external: true },
            ]} extra={<button type="button" onClick={openConsent} className="cursor-pointer border-0 bg-transparent p-0 text-[15px] text-white/80 hover:text-white hover:underline">{t('Cookie settings')}</button>} />
          </div>
          <div className="mt-14 flex flex-wrap items-center justify-between gap-6 border-t border-white/20 pt-7 max-md:mt-10">
            <p className="m-0 font-mono-ed text-[11px] uppercase leading-relaxed tracking-[0.1em] text-white/70 max-md:text-[10px]">
              {t('Code MIT · Derived figures CC BY 4.0 · OSM and NOAH data ODbL · Boundaries CC BY-IGO · Source figures © their publishers')}
            </p>
            <a href="https://bettergov.ph/" target="_blank" rel="noreferrer" className="group inline-flex items-center gap-4 no-underline">
              <span className="font-mono-ed text-[10px] uppercase tracking-[0.14em] text-white/70">{t('A project of')}</span>
              <img src="https://bettergov.ph/logos/png/bettergov-inverse.png" width="600" height="150" alt="BetterGov.PH" className="block h-8 w-auto opacity-90 transition-opacity group-hover:opacity-100" />
            </a>
          </div>
        </Wrap>
      </footer>
      <ConsentBar />
    </div>
  );
}

function FooterCol({ title, links, extra }: { title: string; links: { href: string; label: string; external?: boolean }[]; extra?: ReactNode }) {
  return (
    <div>
      <h2 className="mb-5 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-white">{t(title)}</h2>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {links.map((l) => (
          <li key={l.href}>
            {l.external
              ? <a className="inline-flex items-center gap-1 text-white/80 no-underline hover:text-white hover:underline" href={l.href} target="_blank" rel="noreferrer">{t(l.label)}<span aria-hidden="true" className="text-[12px] opacity-70">↗</span><span className="visually-hidden"> {t('(opens in a new tab)')}</span></a>
              : <Link className="text-white/80 no-underline hover:text-white hover:underline" href={l.href}>{t(l.label)}</Link>}
          </li>
        ))}
        {extra && <li>{extra}</li>}
      </ul>
    </div>
  );
}
