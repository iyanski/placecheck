// Air quality over the last twelve months, shared by the area report and the city/municipality page.
import { goodOrFair, PM25_GUIDE, type Air } from '../lib/air';
import { AQI_BANDS, type LiveAir } from '../lib/waqi';
import { currentLocale, LOCALE_INFO, t } from '../i18n';
import { tr } from '../i18n/rich';
import { Note, Stat, StatGrid } from './ui';

const LEVELS = ['Good', 'Fair', 'Moderate', 'Poor', 'Very poor'] as const;
const SWATCH = ['bg-aq-1', 'bg-aq-2', 'bg-aq-3', 'bg-aq-4', 'bg-aq-5'];

export const AIR_LEDE = 'How clean the air has been, hour by hour over the last twelve months, from OpenWeather’s air quality model.';

const monthName = (m: string, style: 'long' | 'short' = 'long') =>
  new Intl.DateTimeFormat(LOCALE_INFO[currentLocale()].number, { month: style, year: style === 'short' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(`${m}-15T00:00:00Z`));

const ug = (v: number) => `${v.toFixed(1)} µg/m³`;

/** "December 2025 to November 2026" */
export const airPeriod = (months: string[]) => t('{from} to {to}', { from: monthName(months[0], 'short'), to: monthName(months.at(-1)!, 'short') });

export function AirStats({ air, here }: { air: Air; here: string }) {
  const p = air.point;
  const monthly = air.months.map((m, i) => ({ m, v: p.monthly[i] })).filter((x): x is { m: string; v: number } => x.v != null);
  const clearest = monthly.reduce((a, b) => (b.v < a.v ? b : a), monthly[0]);
  const haziest = monthly.reduce((a, b) => (b.v > a.v ? b : a), monthly[0]);
  const town = p.town ?? t('a nearby area');
  return (
    <>
      <StatGrid>
        <Stat label={t('Good or fair air')} value={`${goodOrFair(p)}%`} hint={t('of hours, {period}', { period: airPeriod(air.months) })} />
        <Stat label={t('Average PM2.5')} value={ug(p.pm2_5)}
          hint={p.pm2_5 <= PM25_GUIDE.denr
            ? t('Within the DENR yearly guideline of {denr}. WHO advises {who}.', PM25_GUIDE)
            : t('Above the DENR yearly guideline of {denr}. WHO advises {who}.', PM25_GUIDE)} />
        {clearest && <Stat label={t('Clearest month')} value={monthName(clearest.m)} hint={t('PM2.5 {v}', { v: ug(clearest.v) })} />}
        {haziest && <Stat label={t('Haziest month')} value={monthName(haziest.m)} hint={t('PM2.5 {v}', { v: ug(haziest.v) })} />}
      </StatGrid>
      <LevelBar levels={p.levels} />
      <Note>
        {air.sameTown
          ? tr('These are modelled figures for a point in {town}, not readings from a ground monitor, so they show the general air of the area rather than this street.', { town: <strong className="font-semibold text-ed-ink">{town}</strong> })
          : tr('{here} has no point of its own in this dataset. These figures are for the nearest one, in {town}, {km} away. They are modelled, not readings from a ground monitor.', { town: <strong className="font-semibold text-ed-ink">{town}</strong> }, { here, km: `${air.km.toFixed(0)} km` })}{' '}
        {t('The model works at a scale of tens of kilometres, so neighbouring towns often show the same figures.')}{' '}
        {t('PM2.5 is the fine dust from traffic, burning and industry that matters most for health.')}
      </Note>
    </>
  );
}

/** Share of hours at each OpenWeather index level, as one bar with a labelled legend (never colour alone). */
function LevelBar({ levels }: { levels: number[] }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('Hours at each air quality level')}</figcaption>
      <div className="flex h-3 w-full overflow-hidden bg-ed-paper-3" aria-hidden="true">
        {levels.map((v, i) => v > 0 && <span key={i} className={SWATCH[i]} style={{ width: `${v}%` }} />)}
      </div>
      <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 font-sans-ed text-[13px] text-ed-ink-2">
        {levels.map((v, i) => (
          <li key={i} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 ${SWATCH[i]}`} />
            {t(LEVELS[i])} <span className="tabular-nums text-ed-ink-3">{v === 0 ? '0' : v < 0.1 ? '<0.1' : v.toFixed(v < 10 ? 1 : 0)}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

const POLLUTANT_NAME: Record<string, string> = { pm25: 'PM2.5', pm10: 'PM10', o3: 'Ozone', no2: 'NO₂', so2: 'SO₂', co: 'CO' };
const LIVE_SWATCH = ['bg-aq-1', 'bg-aq-3', 'bg-aq-4', 'bg-hz-3', 'bg-ed-red-ink', 'bg-aq-6 dark:outline dark:outline-1 dark:outline-ed-rule-strong'];

/** The nearest monitoring station's current reading (WAQI), with the attribution its terms require. */
export function LiveAirNow({ live }: { live: LiveAir }) {
  const when = new Intl.DateTimeFormat(LOCALE_INFO[currentLocale()].number, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }).format(new Date(live.time));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t('Right now')}</p>
      <StatGrid>
        <Stat label={t('Air quality index')} value={<span className="inline-flex items-center gap-3">{live.aqi}<span aria-hidden="true" className={`size-4 ${LIVE_SWATCH[live.band]}`} /></span>} hint={t(AQI_BANDS[live.band].label)} />
        {live.dominant && <Stat label={t('Main pollutant')} value={POLLUTANT_NAME[live.dominant] ?? live.dominant.toUpperCase()} hint={t('US EPA index scale')} />}
        <Stat label={t('Monitoring station')} value={`${live.station.km.toFixed(live.station.km < 10 ? 1 : 0)} km`} hint={live.station.name} />
        <Stat label={t('Updated')} value={when} hint={live.stale ? t('Station has not reported for a while') : t('Philippine time')} />
      </StatGrid>
      <p className="m-0 font-sans-ed text-[12px] leading-snug text-ed-ink-3">
        {t('Live data from the World Air Quality Index Project')}
        {live.attributions.filter((a) => !/waqi\.info|aqicn\.org/.test(a.url)).map((a) => (
          <span key={a.url}> · <a className="text-ed-ink-3 underline hover:text-ed-navy" href={a.url} target="_blank" rel="noreferrer">{a.name}</a></span>
        ))}
        {' · '}<a className="text-ed-ink-3 underline hover:text-ed-navy" href={live.station.url} target="_blank" rel="noreferrer">{t('Station page')}</a>
      </p>
    </div>
  );
}
