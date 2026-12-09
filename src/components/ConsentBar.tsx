// A small bar at the foot of the screen asking once whether visits may be counted. It never covers
// the page or blocks it, Decline is as easy as Accept, and the footer's "Cookie settings" reopens it.
import { useEffect, useState } from 'react';
import { Link } from '../lib/router';
import { CONSENT_OPEN, setConsent, storedConsent, type Consent } from '../lib/consent';
import { t } from '../i18n';

export function ConsentBar() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (storedConsent() == null) setOpen(true);
    const reopen = () => setOpen(true);
    addEventListener(CONSENT_OPEN, reopen);
    return () => removeEventListener(CONSENT_OPEN, reopen);
  }, []);
  if (!open) return null;
  const choose = (c: Consent) => { setConsent(c); setOpen(false); };
  return (
    <section aria-label={t('Cookie consent')} className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(16px,env(safe-area-inset-bottom))] max-md:px-2 max-md:pb-[max(8px,env(safe-area-inset-bottom))] pointer-events-none">
      <div className="pointer-events-auto mx-auto flex max-w-[760px] items-center gap-x-5 gap-y-3 border border-ed-line bg-ed-paper px-4 py-3 text-ed-ink shadow-[0_6px_24px_rgb(12_27_51/0.18)] max-sm:flex-col max-sm:items-stretch max-sm:px-3.5">
        <p className="m-0 flex-1 text-[14px] leading-snug text-ed-ink-2">
          {t('May we count your visit with Google Analytics? It helps us see which pages are useful. The addresses you look up are never sent.')} <Link href="/privacy/#analytics" className="text-ed-navy underline underline-offset-2">{t('Privacy')}</Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => choose('denied')} className="flex-1 cursor-pointer border border-ed-line bg-ed-paper px-4 py-2 text-[14px] font-semibold text-ed-ink hover:bg-ed-paper-2">{t('Decline')}</button>
          <button type="button" onClick={() => choose('granted')} className="flex-1 cursor-pointer border border-ed-navy-ink bg-ed-navy-ink px-4 py-2 text-[14px] font-semibold text-white hover:bg-ed-navy-2">{t('Accept')}</button>
        </div>
      </div>
    </section>
  );
}
