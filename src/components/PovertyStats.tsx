// Poverty incidence block, shared by the area report and the city/municipality page.
import { LOW_PRECISION_CV, type Poverty } from '../lib/poverty';
import { fmt } from '../lib/format';
import { MonoTh, Note, Stat, StatGrid, TableWrap, WarnFlag } from './ui';
import { t } from '../i18n';

const pct = (v: number | null | undefined) => (v == null ? '–' : `${v.toFixed(1)}%`);

export function PovertyStats({ p, place }: { p: Poverty; place: string }) {
  const [pi, cv, lo, hi] = p.latest.est;
  const first = p.series[0];
  const change = p.series.length > 1 ? pi - first.est[0] : null;
  return (
    <>
      <StatGrid>
        <Stat label={t('Poverty incidence {year}', { year: p.latest.year })} value={pct(pi)} hint={lo != null && hi != null ? t('90% range {lo} to {hi}%', { lo: lo.toFixed(1), hi: hi.toFixed(1) }) : t('Share of people below the poverty line')}
          extra={cv != null && cv > LOW_PRECISION_CV ? <div className="mt-2"><WarnFlag title={t('Coefficient of variation {cv}%', { cv: cv.toFixed(1) })}>{t('Low precision')}</WarnFlag></div> : undefined} />
        <Stat label={t('Change since {year}', { year: first.year })} value={change == null ? '–' : t('{v} pts', { v: `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(1)}` })}
          hint={change == null ? t('One year published so far') : t('{v} in {year}', { v: pct(first.est[0]), year: first.year })} />
        <Stat label={t('Less poor than')} value={`${Math.floor(p.lessPoorThan * 100)}%`} hint={t('of {n} cities and municipalities in {year}', { n: fmt.format(p.peers), year: p.latest.year })} />
      </StatGrid>
      <TableWrap>
        <table className="w-full max-w-xl border-collapse text-[15px]">
          <caption className="visually-hidden">{t('Poverty incidence in {place} by year', { place })}</caption>
          <thead className="border-b border-ed-line"><tr><MonoTh>{t('Year')}</MonoTh><MonoTh right>{t('Incidence')}</MonoTh><MonoTh right>{t('90% range')}</MonoTh><MonoTh right>CV</MonoTh></tr></thead>
          <tbody>
            {[...p.series].reverse().map(({ year, est: [v, c, l, h] }) => (
              <tr key={year} className="border-b border-ed-rule">
                <td className="py-2 tabular-nums">{year}</td>
                <td className="py-2 text-right font-semibold tabular-nums">{pct(v)}</td>
                <td className="py-2 text-right tabular-nums text-ed-ink-2">{l != null && h != null ? `${l.toFixed(1)}–${h.toFixed(1)}` : '–'}</td>
                <td className="py-2 text-right tabular-nums text-ed-ink-2">{c != null ? `${c.toFixed(1)}%` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {p.hucOnly2018 && <Note>{t('PSA’s 2021 and 2023 releases leave out highly urbanised cities, so 2018 is the latest published figure for {place}.', { place })}</Note>}
      {p.fromDistricts && <Note>{t('PSA publishes Manila by district. This is the average of the district estimates, weighted by 2020 census population, so it has no CV of its own.')}</Note>}
    </>
  );
}

export const POVERTY_LEDE = 'Poverty incidence is the share of people whose family income is below the official poverty line. PSA models it for each city and municipality from household surveys and the census; a CV above 20% means the estimate is imprecise.';
