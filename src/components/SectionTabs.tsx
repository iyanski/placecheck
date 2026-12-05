import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Wrap } from './ui';
import { t } from '../i18n';

/** Short tab names for section ids; anything else uses its heading. */
const SHORT: Record<string, string> = {
  people: 'People', amenities: 'Schools & amenities', affluence: 'Affluence', housing: 'Housing',
  air: 'Air', postal: 'ZIP codes', barangays: 'Barangays', crime: 'Crime',
};

/**
 * A sticky row of links to the sections below it, highlighting the one in view. Sections load at
 * different times, so the row is built from the page itself and rebuilt as sections appear.
 * Links rather than true tabs: every section stays on the page for reading, printing and search.
 */
export function SectionTabs({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [tabs, setTabs] = useState<{ id: string; label: string }[]>([]);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const read = () => {
      const next = [...root.querySelectorAll<HTMLElement>('section[id]')]
        .filter((s) => s.parentElement?.closest('section[id]') == null)
        .map((s) => ({ id: s.id, label: SHORT[s.id] ? t(SHORT[s.id]) : s.querySelector('h2')?.textContent ?? s.id }));
      setTabs((prev) => (prev.map((t) => t.id + t.label).join() === next.map((t) => t.id + t.label).join() ? prev : next));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const root = body.current;
    if (!root || !tabs.length) return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = tabs.find((t) => seen.get(t.id));
      if (first) setActive(first.id);
    }, { rootMargin: '-72px 0px -55% 0px' });
    for (const t of tabs) { const el = document.getElementById(t.id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, [tabs]);

  // Keep the active tab in view on narrow screens, where the row scrolls sideways.
  const bar = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const a = active && bar.current?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (a && bar.current) bar.current.scrollTo({ left: a.offsetLeft - 16, behavior: 'smooth' });
  }, [active]);

  // Fade the row's right edge while more tabs sit off-screen, so a phone reader knows it scrolls.
  const [more, setMore] = useState(false);
  const edge = () => {
    const b = bar.current;
    if (b) setMore(b.scrollLeft + b.clientWidth < b.scrollWidth - 4);
  };
  useEffect(() => {
    edge();
    addEventListener('resize', edge);
    return () => removeEventListener('resize', edge);
  }, [tabs]);

  return (
    <>
      {tabs.length > 1 && (
        <nav aria-label={t('Sections')} className="sticky top-0 z-20 border-b border-ed-rule bg-ed-paper/95 backdrop-blur-sm">
          <Wrap>
            <ul ref={bar} onScroll={edge} className={`m-0 flex list-none gap-1 overflow-x-auto p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${more ? '[mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)]' : ''}`}>
              {tabs.map((t) => (
                <li key={t.id} data-id={t.id} className="shrink-0">
                  <a href={`#${t.id}`} aria-current={active === t.id ? 'location' : undefined}
                    className={`-mb-px block border-b-[3px] px-3 py-3 text-[14px] font-medium no-underline transition-colors ${active === t.id ? 'border-ed-navy text-ed-navy' : 'border-transparent text-ed-ink-2 hover:border-ed-rule-strong hover:text-ed-ink'}`}>
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </Wrap>
        </nav>
      )}
      <div ref={body}>{children}</div>
    </>
  );
}
