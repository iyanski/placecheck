// The places directory landing: headline counts, a "jump to a place" box, then the regions as
// cards grouped by island group (Luzon, Visayas, Mindanao). Shared by the app and the prerender.
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Link } from '../lib/router';
import { fmt } from '../lib/format';
import { placesUrl } from '../lib/urls';
import { findPlaces, GROUPS, millions, type DirectorySummary, type RegionCard, type TownHit } from '../lib/regions';
import { BOUNDARY_SRC, CENSUS_SRC } from '../lib/sources';
import { SourceLine, Wrap } from './ui';
import { t } from '../i18n';

export function DirectoryHero({ totals, children }: { totals: DirectorySummary['totals']; children?: ReactNode }) {
  const stats: [string, string | undefined][] = [
    [t('Regions'), fmt.format(totals.regions)], [t('Provinces'), fmt.format(totals.provinces)], [t('Cities'), fmt.format(totals.cities)],
    [t('Municipalities'), fmt.format(totals.municipalities)], [t('People, 2020'), totals.population != null ? millions(totals.population) : undefined],
  ];
  return (
    <section className="border-b border-ed-line bg-ed-navy-2 py-14 text-white max-md:py-8">
      <Wrap>
        <p className="m-0 mb-3 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-white/70">{t('Places directory')}</p>
        <h1 className="m-0 font-serif-ed text-[clamp(32px,5vw,56px)] font-bold leading-none tracking-[-0.02em] max-md:text-[28px]">
          {t('{r} regions, {p} provinces', { r: totals.regions, p: totals.provinces })}
        </h1>
        <p className="m-0 mt-4 max-w-measure text-lg leading-relaxed text-white/85 max-md:mt-2.5 max-md:text-[15px]">
          {t('Every region, province, city and municipality in the Philippines, with 2020 census figures. Pick a region to drill down, or jump straight to a town.')}
        </p>
        {children}
        <dl className="m-0 mt-10 grid grid-cols-5 gap-x-6 gap-y-5 max-md:mt-7 max-md:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-y-3">
          {stats.filter(([, v]) => v != null).map(([label, v]) => (
            <div key={label} className="flex flex-col-reverse border-t border-white/30 pt-3">
              <dt className="mt-2 font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-white/70">{label}</dt>
              <dd className="m-0 font-serif-ed text-[32px] font-bold leading-none tracking-[-0.02em] tabular-nums max-md:text-[26px] max-sm:text-[22px]">{v}</dd>
            </div>
          ))}
        </dl>
      </Wrap>
    </section>
  );
}

/** Type-ahead over every province, city and municipality. Works once the place index loads. */
export function PlaceFinder({ index }: { index: TownHit[] | null }) {
  const [q, setQ] = useState('');
  const id = useId();
  const hits = useMemo(() => (index ? findPlaces(index, q) : []), [index, q]);
  const open = q.trim().length >= 2;
  return (
    <div className="relative mt-7 max-w-[560px] max-md:mt-5">
      <label htmlFor={id} className="sr-only">{t('Find a province, city or municipality')}</label>
      <div className="flex items-center gap-2 border border-white bg-ed-paper px-3.5 text-ed-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-ed-ink-3" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="7" cy="7" r="5" /><path d="m11 11 4 4" /></svg>
        <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" style={{ outline: 'none' }}
          placeholder={t('Find a province, city or municipality')} aria-controls={`${id}-list`} aria-expanded={open}
          className="min-w-0 flex-1 border-0 bg-transparent py-3 text-[16px] text-ed-ink placeholder:text-ed-ink-3" />
      </div>
      {open && (
        <ul id={`${id}-list`} role="list" className="absolute inset-x-0 top-full z-30 m-0 max-h-[360px] list-none overflow-y-auto border border-t-0 border-ed-line bg-ed-paper p-0 text-ed-ink shadow-[0_8px_24px_rgb(12_27_51/0.18)]">
          {!index && <li className="px-4 py-3 text-[14px] text-ed-ink-3">{t('Loading places…')}</li>}
          {index && hits.length === 0 && <li className="px-4 py-3 text-[14px] text-ed-ink-3">{t('No province, city or municipality matches “{q}”.', { q: q.trim() })}</li>}
          {hits.map((h) => (
            <li key={h.href} className="border-b border-ed-rule last:border-b-0">
              <Link href={h.href} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-ed-ink no-underline hover:bg-ed-navy-tint">
                <span className="min-w-0"><span className="block font-medium text-ed-navy">{h.name}</span><span className="block text-[13px] text-ed-ink-3">{h.where}</span></span>
                <span className="shrink-0 font-mono-ed text-[10px] uppercase tracking-[0.14em] text-ed-ink-3">{t(h.kind)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Card({ r }: { r: RegionCard }) {
  const towns = r.cities + r.municipalities;
  const shown = r.includes.slice(0, 5);
  return (
    <li className="flex">
      <Link href={placesUrl(r.psgc)} className="group flex w-full flex-col border border-ed-rule bg-ed-paper p-5 text-ed-ink no-underline transition-colors hover:border-ed-navy hover:shadow-[0_2px_12px_rgb(12_27_51/0.08)] max-md:p-4">
        <span className="self-start bg-ed-navy-2 px-1.5 py-[3px] font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-white">{r.code}</span>
        <h3 className="m-0 mt-3 font-serif-ed text-[20px] font-semibold leading-tight tracking-[-0.01em] text-ed-navy-ink group-hover:text-ed-navy dark:text-ed-ink dark:group-hover:text-ed-navy group-hover:underline group-hover:underline-offset-2 max-md:text-[18px]">{r.short}</h3>
        {r.short !== r.name.replace(/^Region [IVX]+(?:-[AB])? \((.*)\)$/, '$1') && <p className="m-0 mt-0.5 text-[13px] text-ed-ink-3">{r.name}</p>}
        <p className="m-0 mb-4 mt-3 text-[14px] leading-relaxed text-ed-ink-2">
          {shown.join(', ')}{r.includes.length > shown.length ? t(' and {n} more', { n: r.includes.length - shown.length }) : ''}
        </p>
        <dl className="m-0 mt-auto grid grid-cols-3 gap-3 border-t border-ed-rule pt-3">
          <Fig label={t('People')} value={r.population != null ? millions(r.population) : '–'} />
          <Fig label={r.provinces ? t('Provinces') : t('Districts')} value={String(r.provinces || r.districts)} />
          <Fig label={t('Cities & towns')} value={fmt.format(towns)} title={t('{c} cities, {m} municipalities', { c: r.cities, m: r.municipalities })} />
        </dl>
      </Link>
    </li>
  );
}

const Fig = ({ label, value, title }: { label: string; value: string; title?: string }) => (
  <div title={title}>
    <dt className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{label}</dt>
    <dd className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-ed-ink">{value}</dd>
  </div>
);

export function RegionGroups({ summary }: { summary: DirectorySummary }) {
  return (
    <div className="flex flex-col gap-14 max-md:gap-10">
      {GROUPS.map((g) => {
        const rs = summary.regions.filter((r) => r.group === g.id);
        const pop = rs.reduce((s, r) => s + (r.population ?? 0), 0);
        return (
          <section key={g.id} id={g.id} aria-labelledby={`${g.id}-h`} className="scroll-mt-20 border-t-2 border-ed-navy-2 pt-6">
            <div className="flex flex-wrap items-end gap-x-5 gap-y-1">
              <h2 id={`${g.id}-h`} className="m-0 font-serif-ed text-[40px] font-bold leading-none tracking-[-0.02em] text-ed-navy-ink dark:text-ed-ink max-md:text-[30px]">{t(g.name)}</h2>
              <p className="m-0 pb-1 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">
                {t('{n} regions', { n: rs.length })}{pop ? ` · ${t('{n} people', { n: millions(pop) })}` : ''}
              </p>
            </div>
            <p className="m-0 mt-3 max-w-measure text-[16px] leading-relaxed text-ed-ink-2">{t(g.lede)}</p>
            <ul className="m-0 mt-6 grid list-none grid-cols-3 gap-4 p-0 max-lg:grid-cols-2 max-sm:grid-cols-1 max-md:mt-4 max-md:gap-3">
              {rs.map((r) => <Card key={r.psgc} r={r} />)}
            </ul>
          </section>
        );
      })}
      <SourceLine sources={[BOUNDARY_SRC, CENSUS_SRC]} />
    </div>
  );
}

/** Jump links to the three island groups, under the hero. */
export const GroupNav = () => (
  <nav aria-label={t('Island groups')} className="mt-6 flex flex-wrap gap-2">
    {GROUPS.map((g) => (
      <a key={g.id} href={`#${g.id}`} className="border border-white/50 px-3 py-1 text-[14px] text-white no-underline hover:border-white hover:bg-white/10">{t(g.name)}</a>
    ))}
  </nav>
);
