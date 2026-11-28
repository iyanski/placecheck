// BSP property prices for the city's area, shared by the area report and the city page.
import type { Housing } from '../lib/housing';
import { Note, Stat, StatGrid } from './ui';
import { t } from '../i18n';
import { tr } from '../i18n/rich';

const peso = (v: number) => `₱${(v / 1e6).toFixed(2)}M`;
const change = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;

export function HousingStats({ h, place }: { h: Housing; place: string }) {
  const { area: a, national: ph } = h;
  return (
    <>
      <StatGrid>
        <Stat label={t('Median price, {q}', { q: h.quarter })} value={peso(a.median.all)} hint={t('All housing types. Philippines {v}', { v: peso(ph.median.all) })} />
        <Stat label={t('Median house')} value={peso(a.median.house)} hint={t('Philippines {v}', { v: peso(ph.median.house) })} />
        <Stat label={t('Median condominium')} value={peso(a.median.condo)} hint={t('Philippines {v}', { v: peso(ph.median.condo) })} />
        <Stat label={t('Prices from a year ago')} value={change(a.yoy)} hint={t('{q} from a quarter ago. Philippines {y} a year', { q: change(a.qoq), y: change(ph.yoy) })} />
      </StatGrid>
      <Note>
        {t('BSP publishes property prices for five broad areas only.')}{' '}
        {a.covers
          ? tr('{place} is in {area}, which covers {covers}.', { area: <strong className="font-semibold text-ed-ink">{a.name}</strong> }, { place, covers: a.covers })
          : tr('{place} is in {area}.', { area: <strong className="font-semibold text-ed-ink">{a.name}</strong> }, { place })}{' '}
        {t('The figures describe that whole area, not this neighbourhood, and come from homes bought with bank housing loans, not every sale.')}
      </Note>
    </>
  );
}

export const HOUSING_LEDE = 'Median prices and price change of homes financed by bank housing loans, from the Bangko Sentral ng Pilipinas Residential Property Price Index.';
