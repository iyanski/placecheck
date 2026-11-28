// Poverty incidence block, shared by the area report and the city/municipality page.
import { LOW_PRECISION_CV, type Poverty } from '../lib/poverty';
import { fmt } from '../lib/format';
import { MonoTh, Note, Stat, StatGrid, TableWrap, WarnFlag } from './ui';

const pct = (v: number | null | undefined) => (v == null ? '–' : `${v.toFixed(1)}%`);

export function PovertyStats({ p, place }: { p: Poverty; place: string }) {
  const [pi, cv, lo, hi] = p.latest.est;
  const first = p.series[0];
  const change = p.series.length > 1 ? pi - first.est[0] : null;
  return (
    <>
      <StatGrid>
        <Stat label={`Poverty incidence ${p.latest.year}`} value={pct(pi)} hint={lo != null && hi != null ? `90% range ${lo.toFixed(1)} to ${hi.toFixed(1)}%` : 'Share of people below the poverty line'}
          extra={cv != null && cv > LOW_PRECISION_CV ? <div className="mt-2"><WarnFlag title={`Coefficient of variation ${cv.toFixed(1)}%`}>Low precision</WarnFlag></div> : undefined} />
        <Stat label={`Change since ${first.year}`} value={change == null ? '–' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(1)} pts`}
          hint={change == null ? 'One year published so far' : `${pct(first.est[0])} in ${first.year}`} />
        <Stat label="Less poor than" value={`${Math.floor(p.lessPoorThan * 100)}%`} hint={`of ${fmt.format(p.peers)} cities and municipalities in ${p.latest.year}`} />
      </StatGrid>
      <TableWrap>
        <table className="w-full max-w-xl border-collapse text-[15px]">
          <caption className="visually-hidden">Poverty incidence in {place} by year</caption>
          <thead className="border-b border-ed-ink"><tr><MonoTh>Year</MonoTh><MonoTh right>Incidence</MonoTh><MonoTh right>90% range</MonoTh><MonoTh right>CV</MonoTh></tr></thead>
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
      {p.hucOnly2018 && <Note>PSA’s 2021 and 2023 releases leave out highly urbanised cities, so 2018 is the latest published figure for {place}.</Note>}
      {p.fromDistricts && <Note>PSA publishes Manila by district. This is the average of the district estimates, weighted by 2020 census population, so it has no CV of its own.</Note>}
    </>
  );
}

export const POVERTY_LEDE = 'Poverty incidence is the share of people whose family income is below the official poverty line. PSA models it for each city and municipality from household surveys and the census; a CV above 20% means the estimate is imprecise.';
