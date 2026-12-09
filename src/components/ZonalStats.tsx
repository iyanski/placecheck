// BIR zonal values for a barangay, or a whole town, shared by the area report and the city page. Reads
// the town's summary file (zonal/summary/<PSGC>.json), not the full schedule the map loads.
import { GROUP_LABEL, isStale, php, shownGroups, zonalMapUrl, type Stats, type Summary, type TownSummary, type ZonalHere } from '../lib/zonal';
import { ArrowLink, Note, Stat, StatGrid } from './ui';
import { fmt } from '../lib/format';
import { t } from '../i18n';
import { tr } from '../i18n/rich';

export const ZONAL_LEDE = 'The value per square metre the Bureau of Internal Revenue sets for land, street by street, as the floor for taxes on sales and transfers. They are not market prices and usually sit below them, but BIR publishes them for nearly every barangay. Figures are medians of the schedule’s entries.';

const range = (s: Stats) => (s[2] === s[3] ? php(s[2]) : `${php(s[2])}–${php(s[3])}`);

/** Department Orders in force, each linked to the BIR file it comes from. */
function Schedules({ town }: { town: TownSummary }) {
  return (
    <>
      {t('Schedule in force')}:{' '}
      {town.src.map((x, i) => (
        <span key={x.url + x.do}>
          {i > 0 && '; '}
          <a className="text-ed-ink-2 underline hover:text-ed-navy" href={x.url} target="_blank" rel="noreferrer">{x.do ? `${x.do}, ${x.rdo}` : x.rdo}</a>
        </span>
      ))}.
    </>
  );
}

/** Medians per land class: the barangay's against its town's, or the town's alone. */
function Figures({ here, town, place }: { here: Summary; town?: Summary; place: string }) {
  return (
    <StatGrid>
      {shownGroups(here).map((g) => {
        const s = here[g]!, c = town?.[g];
        return (
          <Stat key={g} label={t('{what}, median per m²', { what: t(GROUP_LABEL[g]) })} value={php(s[1])}
            hint={c ? t('Range {range}. {place} {v}', { range: range(s), place, v: php(c[1]) }) : t('Range {range}, {n} entries', { range: range(s), n: fmt.format(s[4]) })} />
        );
      })}
    </StatGrid>
  );
}

function StaleWarning({ town }: { town: TownSummary }) {
  if (!isStale(town.y)) return null;
  return <Note tone="warn">{t('The newest schedule in force here dates from {y}, so it likely trails today’s land prices by more than most. BIR is meant to revise each town’s schedule every three years.', { y: town.y! })}</Note>;
}

/** Area report: the barangay the point is in, against its town. */
export function ZonalHereStats({ z, place, barangay }: { z: ZonalHere; place: string; barangay?: string }) {
  const { town } = z;
  const b = z.barangay;
  const total = town.s.all?.[4] ?? town.e; // land entries, as the figures count them (no condominium units)
  if (!shownGroups(town.s).length) return <Note>{t('BIR’s schedule for {place} lists no land values.', { place })}</Note>;
  return (
    <>
      <Figures here={b?.s ?? town.s} town={b ? town.s : undefined} place={place} />
      <StaleWarning town={town} />
      <Note>
        {b
          ? t('From the {n} entries BIR lists for {barangay}, out of {total} for {place}.', { n: fmt.format(b.s.all?.[4] ?? 0), barangay: b.name, total: fmt.format(total), place })
          : barangay
            ? t('BIR’s schedule for {place} lists nothing under {barangay}, so these are the figures for the whole city or municipality ({total} entries).', { place, barangay, total: fmt.format(total) })
            : t('Figures for the whole city or municipality ({total} entries).', { total: fmt.format(total) })}{' '}
        <Schedules town={town} />
      </Note>
      <p className="m-0"><ArrowLink href={zonalMapUrl(b?.psgc ?? town.code)}>{t('Every entry on the zonal values map')}</ArrowLink></p>
    </>
  );
}

/** City page: the town's figures, and its dearest and cheapest barangays for homes. */
export function ZonalTownStats({ town }: { town: TownSummary }) {
  if (!shownGroups(town.s).length) return <Note>{t('BIR’s schedule for {place} lists no land values.', { place: town.name })}</Note>;
  const ranked = Object.values(town.b).filter((b) => b.s.res).sort((x, y) => y.s.res![1] - x.s.res![1]);
  return (
    <>
      <Figures here={town.s} place={town.name} />
      <StaleWarning town={town} />
      <Note>
        {ranked.length > 1 && (
          <>
            {tr('Highest residential median: {top} ({topV}). Lowest: {low} ({lowV}).', { top: <strong className="font-semibold text-ed-ink">{ranked[0].n}</strong> },
              { topV: php(ranked[0].s.res![1]), low: ranked.at(-1)!.n, lowV: php(ranked.at(-1)!.s.res![1]) })}{' '}
          </>
        )}
        {town.u > 0 && <>{t('{n} of {total} entries are tied to a barangay; the rest sit under zone names that cover several or none.', { n: fmt.format(town.e - town.u), total: fmt.format(town.e) })}{' '}</>}
        <Schedules town={town} />
      </Note>
      <p className="m-0"><ArrowLink href={zonalMapUrl(town.code)}>{t('Every entry on the zonal values map')}</ArrowLink></p>
    </>
  );
}
