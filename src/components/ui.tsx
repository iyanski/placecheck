import type { ReactNode } from 'react';
import { Link } from '../lib/router';
import type { Loadable } from '../lib/report';
import { t } from '../i18n';

export type Status = 'live' | 'estimate' | 'context' | 'gap';

const STATUS: Record<Status, { label: string; cls: string; title: string }> = {
  live: { label: 'Open data', cls: 'border-ed-line text-ed-ink', title: 'From an open dataset, for this exact point or area' },
  estimate: { label: 'Estimate', cls: 'border-warning-500 text-ed-ink', title: 'Modelled by PlaceCheck from proxy data, not measured' },
  context: { label: 'Wider area', cls: 'border-ed-rule-strong text-ed-ink-2', title: 'Only published for a larger area (city or region), not this neighbourhood' },
  gap: { label: 'Not yet available', cls: 'border-ed-rule-strong bg-ed-paper-2 text-ed-ink-3', title: 'No open source is wired in yet' },
};

/** Bordered mono chip, as CrimeWatch uses for provenance tags. */
export function Chip({ children, className = '', title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 border px-2 py-[3px] font-mono-ed text-[10px] uppercase tracking-[0.14em] whitespace-nowrap ${className}`}>
      {children}
    </span>
  );
}

export const StatusChip = ({ status }: { status: Status }) => (
  <Chip className={STATUS[status].cls} title={t(STATUS[status].title)}>{status === 'estimate' && <WarnIcon />}{t(STATUS[status].label)}</Chip>
);

/** Warning triangle (Lucide "triangle-alert"); warnings always pair colour with an icon and words. */
export const WarnIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" />
  </svg>
);

/** Flag for a caveat on this figure (e.g. low-precision location): warning colour, dark text, icon. */
export const WarnFlag = ({ children, title }: { children: ReactNode; title?: string }) => (
  <Chip className="border-warning-500 bg-ed-paper text-ed-ink" title={title}><WarnIcon />{children}</Chip>
);

/** Standalone link with a trailing arrow and red hover, per the design system's ArrowLink. */
export const ArrowLink = ({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) => (
  <Link href={href} className={`group inline-flex items-center gap-1.5 font-semibold text-ed-navy no-underline hover:text-ed-red ${className}`}>
    {children}<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
  </Link>
);

export type SourceLink = { label: string; href: string };

export function SourceLine({ sources }: { sources: SourceLink[] }) {
  return (
    <p className="m-0 font-sans-ed text-[12px] leading-snug text-ed-ink-3">
      <span className="mr-1.5 font-mono-ed text-[10px] uppercase tracking-[0.14em] text-ed-ink-2">{sources.length > 1 ? t('Sources') : t('Source')}</span>
      {sources.map((s, i) => (
        <span key={s.href}>
          {i > 0 && ' · '}
          <a className="text-ed-ink-3 underline hover:text-ed-navy" href={s.href} target="_blank" rel="noreferrer">{s.label}</a>
        </span>
      ))}
    </p>
  );
}

export function Section(props: { id: string; title: string; status: Status; meta?: ReactNode; lede?: ReactNode; sources: SourceLink[]; children: ReactNode }) {
  return (
    <section id={props.id} aria-labelledby={`${props.id}-h`} className="scroll-mt-20 border-t border-ed-rule pt-8 first:border-t-0 first:pt-0">
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-2 max-md:mb-4">
        <h2 id={`${props.id}-h`} className="font-serif-ed text-[24px] font-semibold leading-tight tracking-[-0.01em] text-ed-ink max-md:text-[20px]">{props.title}</h2>
        <StatusChip status={props.status} />
        {props.meta && <span className="font-sans-ed text-[13px] text-ed-ink-3 md:ml-auto max-md:w-full">{props.meta}</span>}
      </div>
      {props.lede && <p className="mb-6 max-w-measure text-[17px] leading-relaxed text-ed-ink-2">{props.lede}</p>}
      <div className="flex flex-col gap-6">{props.children}</div>
      <div className="mt-6"><SourceLine sources={props.sources} /></div>
    </section>
  );
}

/** CrimeWatch-style figure: heavy top rule, mono label, big display number, small context lines. */
export function Stat({ label, value, hint, extra }: { label: string; value: ReactNode; hint?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="min-w-0 border-t-2 border-ed-line pt-4">
      <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{label}</p>
      <p className="m-0 mt-2 font-serif-ed text-[32px] font-bold leading-none tracking-[-0.02em] text-ed-ink tabular-nums">{value}</p>
      {hint && <p className="m-0 mt-2 font-sans-ed text-[13px] text-ed-ink-3">{hint}</p>}
      {extra}
    </div>
  );
}

export const StatGrid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-x-8 gap-y-8 lg:grid-cols-4 max-[520px]:grid-cols-1">{children}</div>
);

export function Note({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' | 'error' }) {
  if (tone === 'plain')
    // Fine print: quieter than body text, and a run of notes sits close together (pc-note in index.css).
    return <div className="pc-note max-w-measure border-l-2 border-ed-rule pl-3 text-[13px] leading-normal text-ed-ink-3">{children}</div>;
  const warn = tone === 'warn';
  return (
    <div className={`flex max-w-measure gap-3 border-l-4 bg-ed-paper-2 py-3 pl-4 pr-4 text-[15px] leading-relaxed text-ed-ink ${warn ? 'border-warning-500' : 'border-error-600'}`}>
      <WarnIcon className={`mt-1 size-4 ${warn ? 'text-ed-ink' : 'text-error-600'}`} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Loading line: plain Inter text (mono is for labels, never sentences). */
export const Loading = ({ children }: { children?: ReactNode }) => (
  <p role="status" className="m-0 animate-pulse text-[14px] text-ed-ink-3">{children ?? t('Loading…')}</p>
);

export function Async<T>({ value, children, loading }: { value: Loadable<T>; children: (v: T) => ReactNode; loading?: ReactNode }) {
  if (value.state === 'loading') return <Loading>{loading ?? t('Loading')}…</Loading>;
  if (value.state === 'error') return <Note tone="error">{t('Couldn’t load this source: {error}', { error: value.error })}</Note>;
  return <>{children(value.value)}</>;
}

export const MonoTh = ({ children, right }: { children: ReactNode; right?: boolean }) => (
  <th scope="col" className={`py-2 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 ${right ? 'text-right' : 'text-left'}`}>{children}</th>
);

/** Container: max-w-page for directories and tables, narrow (1040px) for reading pages. */
export const Wrap = ({ children, className = '', narrow = false }: { children: ReactNode; className?: string; narrow?: boolean }) => (
  <div className={`mx-auto w-full ${narrow ? 'max-w-page-narrow' : 'max-w-page'} px-[18px] md:px-6 xl:px-8 ${className}`}>{children}</div>
);

/** Ruled data table wrapper that scrolls sideways on phones instead of the page. */
export const TableWrap = ({ children }: { children: ReactNode }) => <div className="max-w-full overflow-x-auto">{children}</div>;

/** Page hero band: paper-2 (default) or the navy home hero. */
export function PageHero({ title, lede, crumbs, children, tone = 'paper', narrow = false }: { title: ReactNode; lede?: ReactNode; crumbs?: ReactNode; children?: ReactNode; tone?: 'paper' | 'navy'; narrow?: boolean }) {
  const navy = tone === 'navy';
  return (
    <section className={`py-16 max-md:py-7 ${navy ? 'bg-ed-navy-2 text-white' : 'border-b border-ed-line bg-ed-paper-2'}`}>
      <Wrap narrow={narrow}>
        {crumbs}
        <h1 className={`font-serif-ed text-[clamp(32px,5vw,56px)] font-bold leading-none tracking-[-0.02em] max-md:text-[28px] ${navy ? 'text-white' : 'text-ed-ink'}`}>{title}</h1>
        {lede && <p className={`mt-4 max-w-measure text-lg leading-relaxed max-md:mt-2.5 max-md:text-[15px] ${navy ? 'text-white/85' : 'text-ed-ink-2'}`}>{lede}</p>}
        {children}
      </Wrap>
    </section>
  );
}
