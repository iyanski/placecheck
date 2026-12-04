import type { ReactNode } from 'react';
import { per10k, type Facilities, type FacilityView } from '../lib/facilities';
import { fmt } from '../lib/format';
import { Note } from './ui';
import { t } from '../i18n';
import { tr } from '../i18n/rich';

export const FACILITY_LEDE = 'Schools and everyday amenities, counted per 10,000 residents so places of different sizes compare fairly.';
export const HEALTH_LEDE = 'Hospitals and other health facilities, counted per 10,000 residents so places of different sizes compare fairly.';

const rate = (v: number | null) => (v == null ? '–' : v.toFixed(v < 1 ? 2 : 1));

function Tile({ label, v, pick, extra }: { label: string; v: FacilityView; pick: (f: Facilities) => number; extra?: ReactNode }) {
  const n = pick(v.here);
  return (
    <div className="min-w-0 border-t-2 border-ed-ink pt-4">
      <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{t(label)}</p>
      <p className="m-0 mt-2 font-serif-ed text-[32px] font-bold leading-none tracking-[-0.02em] text-ed-ink tabular-nums">{fmt.format(n)}</p>
      <p className="m-0 mt-2 font-sans-ed text-[13px] text-ed-ink-3">{tr('{rate} per 10,000 people', { rate: <strong className="font-semibold text-ed-ink-2">{rate(per10k(n, v.here.pop))}</strong> })}</p>
      <dl className="m-0 mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-ed-rule pt-2 font-sans-ed text-[13px] text-ed-ink-3">
        {v.compare.map((c) => (
          <div key={c.name} className="contents">
            <dt className="min-w-0 truncate">{c.name === 'Philippines' ? t('Philippines') : c.name}</dt>
            <dd className="m-0 text-right tabular-nums">{rate(per10k(pick(c.f), c.f.pop))}</dd>
          </div>
        ))}
      </dl>
      {extra && <p className="m-0 mt-2 font-sans-ed text-[13px] text-ed-ink-3">{extra}</p>}
    </div>
  );
}

/** Schools and amenities (shops and services) for a place, with per-10,000 rates against its province and the country. */
export function FacilityStats({ v }: { v: FacilityView }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-x-8 gap-y-8 max-md:grid-cols-1">
        <Tile label="Schools" v={v} pick={(f) => f.schools} extra={t('Campuses from kindergarten to university')} />
        <Tile label="Amenities" v={v} pick={(f) => f.amenities} extra={t('Pharmacies, markets, shops, banks, police and fire stations')} />
      </div>
      <Note>{t('These count what is mapped, not everything that exists. Schools and shops come from OpenStreetMap, which is thorough in cities and patchy in rural towns, and city schools are larger, so cities can show fewer per person.')}</Note>
    </>
  );
}

/** Hospitals and every listed health facility for a place, with the same comparisons. */
export function HealthFacilityStats({ v }: { v: FacilityView }) {
  const h = v.here;
  return (
    <>
      <div className="grid grid-cols-2 gap-x-8 gap-y-8 max-md:grid-cols-1">
        <Tile label="Hospitals" v={v} pick={(f) => f.hospitals} extra={t('Named hospitals, medical centres and infirmaries')} />
        <Tile label="Health facilities" v={v} pick={(f) => f.health} extra={t('Hospitals, clinics, rural health units and barangay health stations')} />
      </div>
      {h.hospitals === 0 && <Note>{t('No hospital is listed in {place}, so the nearest one may be in a neighbouring town. Search an address to see the nearest hospital and every clinic and health station close by.', { place: v.name })}</Note>}
      <Note>{t('Health facilities are the UP WebGIS list of hospitals, rural health units and barangay health stations. They count what is listed, not beds or quality.')}</Note>
    </>
  );
}
