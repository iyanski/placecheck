// "Other projects": links PlaceCheck to the rest of BetterGov, like the menu on transparency.bettergov.ph.
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { PROJECT_GROUPS } from '../lib/projects';
import { Wrap } from './ui';

/** The button and its panel. The panel spans the nearest positioned ancestor (the site header). */
export function ProjectsMenu({ open, setOpen }: { open: boolean; setOpen: (open: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Close on Escape (returning focus to the button), or when a click or focus lands elsewhere.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onOutside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('focusin', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
    };
  }, [open, setOpen]);

  return (
    <div ref={root}>
      <button ref={button} type="button" aria-expanded={open} aria-controls="projects-menu" onClick={() => setOpen(!open)}
        className="inline-flex h-11 cursor-pointer items-center gap-3 whitespace-nowrap border-2 border-ed-navy-ink bg-ed-navy-2 px-3 text-[13px] font-semibold text-white hover:bg-ed-navy-ink max-sm:gap-1.5 max-sm:px-2">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="max-sm:hidden">
          <path d="M10 22V7a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 0 0-1-1H2" /><rect x="14" y="2" width="8" height="8" rx="1" />
        </svg>
        <span className="font-mono-ed text-[11px] font-medium uppercase tracking-[0.12em] max-sm:hidden">{t('Other projects')}</span>
        <span className="sm:hidden">{t('Projects')}</span>
        <span className="flex items-center gap-2 sm:bg-ed-navy-ink sm:px-2.5 sm:py-1.5">
          <span className="max-sm:hidden">BetterGov.ph</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" className={open ? 'rotate-180' : undefined}><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>
      {open && (
        <nav id="projects-menu" aria-label={t('Other BetterGov projects')} className="absolute inset-x-0 top-full z-30 border-y-2 border-ed-navy-ink bg-ed-paper shadow-[0_8px_24px_rgba(12,27,51,0.12)]">
          <Wrap className="grid gap-6 py-6 sm:grid-cols-2 lg:grid-cols-5">
            {PROJECT_GROUPS.map((g, i) => (
              <section key={g.title} className={i === 0 ? 'sm:col-span-2' : undefined}>
                <h2 className="m-0 mb-2 border-b border-ed-rule pb-3 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink">{t(g.title)}</h2>
                <ul className={`m-0 list-none p-0 ${i === 0 ? 'gap-6 sm:columns-2' : ''}`}>
                  {g.links.map(([name, href]) => (
                    <li key={href} className="break-inside-avoid">
                      <a href={href} target="_blank" rel="noopener" onClick={() => setOpen(false)}
                        className="flex items-center justify-between gap-1 px-2 py-2.5 text-[14px] font-medium text-ed-ink no-underline hover:bg-ed-navy-tint hover:text-ed-navy">
                        {name}<span aria-hidden="true" className="text-[12px] text-ed-navy">↗</span><span className="visually-hidden"> {t('(opens in a new tab)')}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </Wrap>
        </nav>
      )}
    </div>
  );
}
