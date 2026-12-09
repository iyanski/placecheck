// Search field with Google Places suggestions (ARIA 1.2 combobox). Without a Google key, or if
// Google fails, it is a plain field and submit goes to Nominatim. A four-digit ZIP code suggests the
// towns it belongs to instead, from PlaceCheck's own ZIP list, with or without Google.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Place } from '../lib/geocode';
import { googleEnabled, resolve, suggest, type Suggestion } from '../lib/google';
import { placesForZip, parseZip, type ZipPlace } from '../lib/postal';
import { navigate } from '../lib/router';
import { placesUrl } from '../lib/urls';
import { t } from '../i18n';

type Props = {
  big: boolean;
  /** navy: white field on the blue hero */
  tone?: 'paper' | 'navy';
  value: string;
  busy: boolean;
  onChange: (v: string) => void;
  onSubmit: (text: string) => void;
  onPick: (p: Place) => void;
};

const MIN_CHARS = 3;
const DEBOUNCE_MS = 250;

export function SearchBox({ big, tone = 'paper', value, busy, onChange, onSubmit, onPick }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [items, setItems] = useState<Suggestion[]>([]);
  const [zipHits, setZips] = useState<ZipPlace[]>([]);
  const zips = parseZip(value) ? zipHits : []; // stale once the text stops being a ZIP
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picking, setPicking] = useState(false);
  const typed = useRef(false); // only suggest after the user types, not when the URL sets the value
  const seq = useRef(0);

  useEffect(() => {
    if (!typed.current) return;
    const t = value.trim();
    const zip = parseZip(t);
    if (zip) {
      const n = ++seq.current;
      placesForZip(zip).then(
        (z) => { if (n === seq.current) { setItems([]); setZips(z); setActive(-1); setOpen(true); } },
        (e: unknown) => { if (n === seq.current) { setZips([]); console.warn('ZIP code list unavailable:', e); } },
      );
      return;
    }
    if (!googleEnabled || t.length < MIN_CHARS) return;
    const n = ++seq.current;
    const h = setTimeout(() => {
      suggest(t).then(
        (s) => { if (n === seq.current) { setItems(s); setActive(-1); setOpen(true); } },
        (e: unknown) => { if (n === seq.current) { setItems([]); console.warn('Google suggestions unavailable, using Nominatim on submit:', e); } },
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(h);
  }, [value]);

  const close = () => { setOpen(false); setActive(-1); };

  const pick = async (s: Suggestion) => {
    close();
    typed.current = false;
    onChange(s.text);
    setPicking(true);
    try { onPick(await resolve(s)); }
    catch (e) { console.warn('Google place lookup failed, searching the text instead:', e); onSubmit(s.text); }
    finally { setPicking(false); }
  };

  const pickZip = (z: ZipPlace) => {
    close();
    typed.current = false;
    navigate(placesUrl(z.region.psgc, z.province.psgc, z.psgc));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (open && active >= 0 && zips[active]) return void pickZip(zips[active]);
    if (open && active >= 0 && items[active]) return void pick(items[active]);
    close();
    typed.current = false;
    onSubmit(value);
  };

  const count = zips.length || items.length;
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || !count) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % count); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i <= 0 ? count - 1 : i - 1)); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  const showList = open && count > 0;
  const h = big ? 'h-14 text-lg' : 'h-11 text-[15px]';
  const navy = tone === 'navy';

  return (
    <form onSubmit={submit} role="search" className={`flex w-full ${big ? 'max-w-3xl flex-col gap-2 sm:flex-row' : 'max-w-xl gap-0'}`}>
      <label htmlFor={id} className="visually-hidden">{t('Address, barangay or coordinates')}</label>
      <div className={`relative min-w-0 ${big ? 'w-full sm:flex-1' : 'flex-1'}`}>
        <input
          id={id} value={value} autoComplete="off" spellCheck={false}
          role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${id}-o${active}` : undefined}
          onChange={(e) => { typed.current = true; if (e.target.value.trim().length < MIN_CHARS) { seq.current++; setItems([]); setZips([]); } onChange(e.target.value); }}
          onKeyDown={onKey}
          onFocus={() => count && setOpen(true)}
          onBlur={() => setTimeout(close, 120)}
          placeholder={big ? t('Try: {place}', { place: 'Session Road, Baguio' }) : t('Try: {place}', { place: 'Poblacion, Davao City' })}
          className={`w-full border ${navy ? 'border-white focus:outline-white' : 'border-ed-line focus:outline-ed-navy'} bg-ed-paper px-4 font-sans-ed text-ed-ink placeholder:italic placeholder:text-ed-ink-3 focus:outline-2 ${h}`}
        />
        <div hidden={!showList} className="absolute inset-x-0 top-full z-30 border border-t-0 border-ed-line bg-ed-paper shadow-[0_8px_24px_rgba(12,27,51,0.12)]">
          <ul id={listId} role="listbox" aria-label={t('Suggested places')} className="m-0 list-none p-0">
            {zips.map((z, i) => (
              <li
                key={z.psgc} id={`${id}-o${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pickZip(z); }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer border-b border-ed-rule px-4 py-2.5 text-left ${i === active ? 'bg-ed-paper-2' : ''}`}
              >
                <span className="block font-sans-ed text-[15px] font-medium text-ed-ink">{z.name}{z.area && <span className="font-normal text-ed-ink-2">: {z.area}</span>}</span>
                <span className="block font-sans-ed text-[13px] text-ed-ink-3">{t('ZIP {zip}', { zip: z.zip })} · {z.province.name}</span>
              </li>
            ))}
            {!zips.length && items.map((s, i) => (
              <li
                key={s.id} id={`${id}-o${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pick(s); }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer border-b border-ed-rule px-4 py-2.5 text-left ${i === active ? 'bg-ed-paper-2' : ''}`}
              >
                <span className="block font-sans-ed text-[15px] font-medium text-ed-ink">{s.main}</span>
                {s.secondary && <span className="block font-sans-ed text-[13px] text-ed-ink-3">{s.secondary}</span>}
              </li>
            ))}
          </ul>
          {/* Required attribution for Places results shown without a Google map. */}
          {!zips.length && <p className="m-0 px-4 py-1.5 text-right font-sans-ed text-[11px] text-ed-ink-3" translate="no">Google Maps</p>}
        </div>
      </div>
      <button type="submit" disabled={busy || picking}
        className={`shrink-0 px-6 font-sans-ed font-semibold disabled:opacity-60 ${navy ? 'border border-white bg-ed-navy-ink text-white hover:bg-ed-ink dark:hover:bg-ed-paper' : 'bg-ed-navy text-white hover:bg-ed-navy-2 dark:text-ed-paper dark:hover:text-white'} ${h}`}>
        {busy || picking ? t('Searching…') : big ? t('Check this place') : t('Check')}
      </button>
    </form>
  );
}
