// /zonal/: BIR zonal values on a map, from provinces down to barangays and streets.
import { lazy, Suspense } from 'react';
import { pageMeta, useMeta } from '../lib/seo';
import { t } from '../i18n';

const ZonalMap = lazy(() => import('../components/ZonalMap'));

export function ZonalRoute() {
  useMeta(pageMeta('/zonal/'));
  return (
    <>
      <h1 className="sr-only">{t('Zonal values map')}</h1>
      <section aria-label={t('Map of BIR zonal values')} className="relative h-[calc(100svh-150px)] min-h-[620px] border-b border-ed-line max-md:h-auto max-md:min-h-0">
        <Suspense fallback={<div className="h-full animate-pulse bg-ed-paper-2 max-md:h-[64svh]" />}>
          <ZonalMap />
        </Suspense>
      </section>
    </>
  );
}
