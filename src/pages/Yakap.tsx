// The YAKAP guide as a page (/yakap/), for sharing, saving and search engines; the report shows the same
// guide in a dialog (src/components/YakapGuide.tsx). With ?town=<PSGC>&clinic=<name> it starts with that
// clinic's contact details and names it in the steps.
import { useEffect, useState } from 'react';
import { useLocation } from '../lib/router';
import { yakapFor, type YakapClinic, type YakapTown } from '../lib/yakap';
import { ArrowLink, Note } from '../components/ui';
import { ClinicCard, GuideSections, GuideSourcesNote } from '../components/YakapGuide';
import { Page, Part } from './TextPages';
import { t } from '../i18n';

type Picked = { state: 'none' } | { state: 'loading' } | { state: 'ok'; town: YakapTown; clinic: YakapClinic } | { state: 'missing' };

function usePickedClinic(town: string | null, name: string | null): Picked {
  const key = town && name ? `${town}|${name}` : null;
  const [found, setFound] = useState<{ key: string; picked: Picked } | null>(null);
  useEffect(() => {
    if (!town || !name || !key) return;
    let live = true;
    const done = (picked: Picked) => { if (live) setFound({ key, picked }); };
    yakapFor(town, '').then(
      (doc) => {
        const clinic = doc.clinics.find((c) => c.name === name);
        done(clinic ? { state: 'ok', town: doc, clinic } : { state: 'missing' });
      },
      () => done({ state: 'missing' }),
    );
    return () => { live = false; };
  }, [key, town, name]);
  if (!key) return { state: 'none' };
  return found?.key === key ? found.picked : { state: 'loading' };
}

export function YakapGuide() {
  const url = useLocation();
  const picked = usePickedClinic(url.searchParams.get('town'), url.searchParams.get('clinic'));
  return (
    <Page title="PhilHealth YAKAP clinics" lede="What YAKAP is, what it covers, and how to sign up with a clinic, step by step."
      toc={[
        ...(picked.state === 'none' ? [] : [['clinic', 'Your chosen clinic'] as [string, string]]),
        ['what', 'What YAKAP is'], ['benefits', 'What you get'], ['cost', 'What it costs'], ['who', 'Who can use it'],
        ['steps', 'How to sign up, step by step'], ['switch', 'Changing clinics'], ['help', 'Problems and help'],
      ]}>
      {picked.state !== 'none' && (
        <Part id="clinic" title="Your chosen clinic">
          {picked.state === 'loading' && <p className="m-0 animate-pulse text-[15px] text-ed-ink-3">{t('Loading…')}</p>}
          {picked.state === 'missing' && <Note tone="warn">{t('That clinic isn’t in PhilHealth’s current list. It may have left YAKAP. Search your address to see the clinics there now.')}</Note>}
          {picked.state === 'ok' && <ClinicCard town={picked.town} clinic={picked.clinic} />}
        </Part>
      )}
      <GuideSections chosen={picked.state === 'ok' ? picked.clinic : null} Section={Part} />
      <p className="m-0 text-[15px]"><ArrowLink href="/">{t('Find YAKAP clinics near an address')}</ArrowLink></p>
      <GuideSourcesNote />
    </Page>
  );
}
