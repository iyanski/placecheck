// The YAKAP guide's content, shared by the /yakap/ page and the report's YAKAP dialog: what PhilHealth's
// primary care benefit is, what it covers and costs, and how to sign up, step by step, naming the chosen
// clinic when there is one.
//
// Written from PhilHealth Circular 2025-0017 (selection and empanelment), Circular 2026-0007 (clinical
// and pharmaceutical standards), Advisory 2026-0003 (members' rights) and PhilHealth news releases.
// Check them again when PhilHealth issues new YAKAP rules.
import { Fragment, useEffect, useRef, type ComponentType, type ReactNode } from 'react';
import { longDate, telHref, yakapGuideUrl, type YakapClinic, type YakapTown } from '../lib/yakap';
import { withLocale, currentLocale, t } from '../i18n';
import { Note } from './ui';

const SOURCES = {
  selection: 'https://www.philhealth.gov.ph/circulars/2025/PC2025-0017.pdf',
  standards: 'https://www.philhealth.gov.ph/circulars/2026/PC2026-0007.pdf',
  rights: 'https://www.philhealth.gov.ph/advisories/2026/PA2026-0003.pdf',
  news: 'https://www.philhealth.gov.ph/news/up/article/2026/news_6a0ab07d0e298.php',
  services: 'https://www.philhealth.gov.ph/services/',
  list: 'https://www.philhealth.gov.ph/partners/providers/facilities/accredited/YAKAP.pdf',
};
const HELP = { call: '(02) 866-225-88', callHref: 'tel:0286622588', text: '0917-127-5987', textHref: 'sms:09171275987', email: 'yakaptugon@philhealth.gov.ph' };

const Ext = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

/** How each part of the guide is wrapped: a page section with a heading, or a tighter one in the dialog. */
export type GuideSection = ComponentType<{ id: string; title: string; children: ReactNode }>;

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 border-t border-ed-rule py-2.5 max-[520px]:grid-cols-1">
    <dt className="font-mono-ed text-[11px] uppercase tracking-[0.12em] text-ed-ink-3 max-[520px]:mb-0.5">{t(label)}</dt>
    <dd className="m-0 text-ed-ink">{children}</dd>
  </div>
);

/** The chosen clinic: where it is, what it costs, and how to reach it. */
export function ClinicCard({ town, clinic }: { town: YakapTown; clinic: YakapClinic }) {
  const isPublic = clinic.sector === 'government';
  const emails = clinic.email.split(/\s*[;,/ ]\s*/).filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e));
  const link = 'text-ed-navy underline underline-offset-2 hover:text-ed-navy-2 dark:hover:text-ed-ink';
  return (
    <div className="border-t-2 border-ed-line bg-ed-paper-2 px-5 py-4 max-md:px-4">
      <p className="m-0 font-serif-ed text-[22px] font-semibold leading-tight text-ed-ink max-md:text-[19px]">{clinic.name}</p>
      <dl className="m-0 mt-3 text-[16px]">
        <Row label="Address">{[clinic.street.replace(/,\s*$/, ''), town.town].filter(Boolean).join(', ')}</Row>
        <Row label="Type">{isPublic ? t('Public clinic: free') : t('Private clinic: you pay at most ₱900 a year')}</Row>
        <Row label="Phone">
          {clinic.phones.length ? clinic.phones.map((ph) => {
            const href = telHref(ph);
            return <span key={ph} className="mr-4 inline-block whitespace-nowrap tabular-nums">{href ? <a href={href} className={link}>{ph}</a> : ph}</span>;
          }) : <span className="text-ed-ink-3">{t('None listed')}</span>}
        </Row>
        <Row label="Email">
          {emails.length ? emails.map((e) => <a key={e} href={`mailto:${e}`} className={`mr-4 inline-block break-all ${link}`}>{e}</a>)
            : clinic.email ? clinic.email : <span className="text-ed-ink-3">{t('None listed')}</span>}
        </Row>
        <Row label="Accredited">{t('Until {date}', { date: longDate(clinic.accreditedUntil) })}</Row>
      </dl>
      <p className="m-0 mt-3 text-[15px] text-ed-ink-2">{t('Call or email before you go, to check they are taking new patients and to set your first visit.')}</p>
    </div>
  );
}

/** The order the guide is read in; on a chosen clinic, the dialog leads with the steps and the cost. */
const GUIDE_ORDER = ['what', 'benefits', 'cost', 'who', 'steps', 'switch', 'help'];
const CLINIC_FIRST_ORDER = ['steps', 'cost', 'benefits', 'who', 'switch', 'help', 'what'];

/** The guide itself, from what YAKAP is to where to complain; the steps name the chosen clinic. */
export function GuideSections({ chosen, Section, order = GUIDE_ORDER }: { chosen?: YakapClinic | null; Section: GuideSection; order?: string[] }) {
  const here = chosen ? <strong>{chosen.name}</strong> : 'the clinic you want';
  const parts: Record<string, ReactNode> = {
    what: (
      <Section id="what" title="What YAKAP is">
        <p>YAKAP (Yaman ng Kalusugan Program) is PhilHealth’s primary care benefit. It replaced Konsulta in 2025. You choose one accredited <strong>YAKAP clinic</strong>, a rural health unit, health centre, hospital or private clinic, and it becomes your regular clinic: your first stop when you are sick, for check-ups, tests, medicines and referrals.</p>
        <p>PhilHealth calls this being <strong>empaneled</strong> with the clinic. You stay with it for at least a year.</p>
      </Section>
    ),
    benefits: (
      <Section id="benefits" title="What you get">
        <ul>
          <li><strong>A yearly health check</strong> (the First Patient Encounter), where the clinic records your health data and spots your health risks.</li>
          <li><strong>Consultations</strong> with a YAKAP doctor when you need them.</li>
          <li><strong>Basic laboratory and diagnostic tests</strong> that your doctor orders.</li>
          <li><strong>Medicines</strong> under PhilHealth GAMOT, with a prescription from your YAKAP doctor, given by a licensed pharmacist. PhilHealth says this covers medicines worth up to ₱20,000 a year.</li>
          <li><strong>Cancer screening</strong> for breast, colorectal, liver and lung cancer, when your health risk calls for it, through your clinic’s referral.</li>
          <li><strong>Referrals</strong> to hospitals and other care, such as TB treatment, maternity care and dental care.</li>
        </ul>
      </Section>
    ),
    cost: (
      <Section id="cost" title="What it costs">
        <ul>
          <li><strong>Public clinics are free.</strong> You should not be asked to pay for YAKAP services.</li>
          <li><strong>Private clinics</strong> may charge a co-payment, but no more than <strong>₱900 per person per year</strong>. Once you have paid ₱900, covered services for the rest of the year are free.</li>
          <li><strong>The ₱20,000 a year is for medicines only.</strong> PhilHealth sets it for GAMOT medicines; check-ups and basic tests don’t use it up.</li>
        </ul>
        {chosen && <p>{chosen.sector === 'government'
          ? <><strong>{chosen.name}</strong> is a public clinic, so it is free.</>
          : <><strong>{chosen.name}</strong> is a private clinic, so it may ask you to pay, up to ₱900 for the year.</>}</p>}
      </Section>
    ),
    who: (
      <Section id="who" title="Who can use it">
        <p>Every PhilHealth member and their qualified dependents. If you are 18 or older you can sign up yourself. For a child, a parent or legal guardian signs up for them.</p>
      </Section>
    ),
    steps: (
      <Section id="steps" title="How to sign up, step by step">
        <ol className="m-0 flex list-decimal flex-col gap-4 pl-6 marker:font-semibold marker:text-ed-ink">
          <li>
            <strong>Have your PhilHealth number (PIN).</strong> It is on your PhilHealth ID or Member Data Record. No PIN yet? Register with PhilHealth first: online through the <Ext href={SOURCES.services}>PhilHealth Member Portal</Ext> or the eGovPH app, at any PhilHealth office, or ask the YAKAP clinic to help you.
          </li>
          <li>
            <strong>Choose {here} as your YAKAP clinic.</strong> Use whichever is easiest:
            <ul className="mt-2">
              <li>the <strong>eGovPH app</strong>, under PhilHealth;</li>
              <li>the <Ext href={SOURCES.services}>PhilHealth Member Portal</Ext>;</li>
              <li>at <strong>the clinic itself</strong>: its staff can register you on the spot;</li>
              <li>at <strong>any PhilHealth office</strong>, using its terminals or by filling in a Primary Care Selection Form;</li>
              <li>by calling PhilHealth at <a href={HELP.callHref}>{HELP.call}</a> and emailing them the Primary Care Selection Form with a government ID.</li>
            </ul>
          </li>
          <li>
            <strong>Prove who you are.</strong> PhilHealth checks your identity with a face check on your phone or the clinic’s computer (the PhilHealth Check Utility), which works if you are registered with PhilSys, the national ID. If not, bring a <strong>valid government-issued ID</strong>. Bring it to every visit.
          </li>
          <li>
            <strong>Wait for your first visit schedule.</strong> The clinic checks every day for people who chose it and will tell you when to come. You can also call them. A clinic can only turn you away if it is already full.
          </li>
          <li>
            <strong>Go to your First Patient Encounter.</strong> The clinic takes your basic health information to find your health risks. This first visit is a check-up, not yet a consultation.
          </li>
          <li>
            <strong>Sign the YAKAP Empanelment Slip</strong> (the Mutual Care Agreement). It makes {chosen ? <strong>{chosen.name}</strong> : 'the clinic'} your clinic for at least a year. You sign a new one each year you stay.
          </li>
          <li>
            <strong>Use it.</strong> Go back to the same clinic whenever you need a consultation, tests, medicines or a referral.
          </li>
        </ol>
      </Section>
    ),
    switch: (
      <Section id="switch" title="Changing clinics">
        <ul>
          <li><strong>Before your first visit</strong>, you can switch at any time at a PhilHealth office. The change is immediate.</li>
          <li><strong>After your first visit</strong>, you can switch only from <strong>October to December</strong>, and the new clinic starts in January.</li>
          <li>You can switch earlier only if your clinic closes, loses its PhilHealth accreditation, or is ordered to stop by the DOH.</li>
          <li>If you chose a clinic but never had your first visit, your choice ends with the year. Choose again in January.</li>
        </ul>
      </Section>
    ),
    help: (
      <Section id="help" title="Problems and help">
        <p>If a public clinic asks you to pay, a private clinic charges more than ₱900 for the year, or your clinic refuses to see you, tell PhilHealth’s Corporate Action Center. It is open 24 hours, every day:</p>
        <ul>
          <li>Call <a href={HELP.callHref}>{HELP.call}</a></li>
          <li>Text <a href={HELP.textHref}>{HELP.text}</a></li>
          <li>Email <a href={`mailto:${HELP.email}`}>{HELP.email}</a></li>
        </ul>
        <p>In an emergency, call 911. YAKAP is for everyday care, not emergencies.</p>
      </Section>
    ),
  };
  return <>{order.map((id) => <Fragment key={id}>{parts[id]}</Fragment>)}</>;
}

/** Where the guide comes from. */
export const GuideSourcesNote = () => (
  <Note>
    This guide sums up PhilHealth’s rules in plain words; PhilHealth’s own documents are what count. From <Ext href={SOURCES.selection}>PhilHealth Circular 2025-0017</Ext> (choosing a clinic),{' '}
    <Ext href={SOURCES.standards}>Circular 2026-0007</Ext> (services and medicines), <Ext href={SOURCES.rights}>Advisory 2026-0003</Ext> (your rights and costs),{' '}
    a <Ext href={SOURCES.news}>PhilHealth news release</Ext> (May 2026) and PhilHealth’s <Ext href={SOURCES.list}>list of accredited YAKAP clinics</Ext>. Checked December 22, 2026.
  </Note>
);

const PROSE = 'flex flex-col gap-2.5 text-[15px] leading-relaxed text-ed-ink-2 [&_a]:text-ed-navy [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-ed-navy-2 dark:[&_a:hover]:text-ed-ink [&_li]:ml-5 [&_ul]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1 [&_strong]:font-semibold [&_strong]:text-ed-ink [&_p]:m-0';

/** A guide part in the dialog: a smaller heading than the page's, same content. */
const DialogSection: GuideSection = ({ id, title, children }) => (
  <section aria-labelledby={`yakap-d-${id}`} className="border-t border-ed-rule pt-5 first:border-t-0 first:pt-0">
    <h3 id={`yakap-d-${id}`} className="m-0 mb-2.5 font-serif-ed text-[19px] font-semibold leading-tight text-ed-ink">{t(title)}</h3>
    <div className={PROSE}>{children}</div>
  </section>
);

/**
 * The guide over the report, opened from its YAKAP list: on a clinic, its contact card first. A native
 * modal <dialog> (focus trap, Esc, focus returned to the link); a sheet from the bottom on phones.
 */
export function YakapDialog({ open, town, clinic, onClose }: { open: boolean; town: YakapTown; clinic: YakapClinic | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
    if (open) d.querySelector('[data-scroll]')?.scrollTo(0, 0);
  }, [open, clinic]);
  const title = clinic ? t('Sign up with this YAKAP clinic') : t('What YAKAP is and how to sign up');
  return (
    <dialog ref={ref} aria-labelledby="yakap-d-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto max-h-[min(860px,calc(100svh-48px))] w-[min(720px,calc(100%-32px))] max-w-none border border-ed-line bg-ed-paper p-0 text-ed-ink backdrop:bg-ed-ink/55 open:flex open:flex-col dark:backdrop:bg-black/70 max-md:mb-0 max-md:max-h-[88svh] max-md:w-full">
      <div className="flex items-start justify-between gap-4 border-b border-ed-line px-6 py-4 max-md:px-4">
        <div className="min-w-0">
          <p className="m-0 font-mono-ed text-[11px] uppercase tracking-[0.14em] text-ed-ink-3">PhilHealth YAKAP</p>
          <h2 id="yakap-d-title" className="m-0 mt-1 font-serif-ed text-[22px] font-semibold leading-tight text-ed-ink max-md:text-[19px]">{title}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label={t('Close')}
          className="grid size-10 shrink-0 cursor-pointer place-items-center border border-ed-line bg-transparent text-ed-ink hover:bg-ed-paper-2 max-md:size-9">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 3 10 10M13 3 3 13" /></svg>
        </button>
      </div>
      <div data-scroll className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 py-5 max-md:px-4 max-md:pb-[max(20px,env(safe-area-inset-bottom))]">
        {clinic && <ClinicCard town={town} clinic={clinic} />}
        {currentLocale() !== 'en' && <Note>{t('The rest of this page is in English for now. Translations are welcome on GitHub.')}</Note>}
        <GuideSections chosen={clinic} Section={DialogSection} order={clinic ? CLINIC_FIRST_ORDER : GUIDE_ORDER} />
        <GuideSourcesNote />
        <p className="m-0 text-[14px]">
          <a href={withLocale(yakapGuideUrl(town.psgc, clinic?.name), currentLocale())} target="_blank" rel="noreferrer" className="font-semibold text-ed-navy underline-offset-2 hover:underline">{t('Open as a page to save or share')} ↗</a>
        </p>
      </div>
    </dialog>
  );
}
