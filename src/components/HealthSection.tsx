// The report's Hospitals and clinics section: the nearest hospital, counts by kind, and a list of
// what is within HEALTH_RADIUS_M, from OpenStreetMap and UP WebGIS merged (src/lib/health.ts).
import { useState } from 'react';
import { HEALTH_RADIUS_M, HOSPITAL_SEARCH_M, type HealthFacility, type HealthKind, type HealthNearby } from '../lib/health';
import { metres } from '../lib/format';
import { MonoTh, Note, Stat, StatGrid } from './ui';
import { t } from '../i18n';

const KIND_LABEL: Record<HealthKind, string> = {
  hospital: 'Hospital', clinic: 'Clinic', birthing: 'Birthing home', centre: 'Health centre', station: 'Barangay health station',
};
const OWNER_LABEL = { public: 'Public', private: 'Private' } as const;
const SHOW = 10;

const mapLink = (f: HealthFacility) =>
  f.osmId ? `https://www.openstreetmap.org/${f.osmId}` : `https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lon}#map=18/${f.lat}/${f.lon}`;

export function HealthStats({ h }: { h: HealthNearby }) {
  const within = t('within {d}', { d: metres(HEALTH_RADIUS_M) });
  const near = h.nearestHospital;
  return (
    <StatGrid>
      <Stat label={t('Nearest hospital')} value={near ? metres(near.distance) : t('None mapped')}
        hint={near ? near.name : t('within {d}', { d: metres(HOSPITAL_SEARCH_M) })} />
      <Stat label={t('Hospitals')} value={h.counts.hospital} hint={within} />
      <Stat label={t('Clinics and birthing homes')} value={h.counts.clinic + h.counts.birthing} hint={within} />
      <Stat label={t('Health centres')} value={h.counts.centre + h.counts.station} hint={t('including barangay health stations')} />
    </StatGrid>
  );
}

export function HealthTable({ h }: { h: HealthNearby }) {
  const [all, setAll] = useState(false);
  if (!h.list.length) return <p className="m-0 text-[15px] text-ed-ink-3">{t('None mapped within {d}.', { d: metres(HEALTH_RADIUS_M) })}</p>;
  const rows = all ? h.list : h.list.slice(0, SHOW);
  return (
    <div>
      <table className="w-full border-collapse font-sans-ed text-[15px]">
        <caption className="visually-hidden">{t('Hospitals and clinics near this point')}</caption>
        <thead><tr className="border-b border-ed-line"><MonoTh>{t('Name')}</MonoTh><th scope="col" className="py-2 text-left font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 max-md:hidden">{t('Type')}</th><MonoTh right>{t('Distance')}</MonoTh></tr></thead>
        <tbody>
          {rows.map((f) => {
            const about = [f.ownership && t(OWNER_LABEL[f.ownership]), f.speciality].filter(Boolean).join(' · ');
            return (
              <tr key={`${f.name}@${f.lon},${f.lat}`} className="border-b border-ed-rule align-top">
                <th scope="row" className="py-2 pr-4 text-left font-normal text-ed-ink-2">
                  <a className="text-ed-ink-2 underline decoration-ed-rule-strong underline-offset-2 hover:text-ed-navy hover:decoration-ed-navy" href={mapLink(f)} target="_blank" rel="noreferrer">{f.name}</a>
                  {/* On phones the type moves under the name, so the table never scrolls sideways. */}
                  <span className="block text-[13px] text-ed-ink-3 md:hidden">{[t(KIND_LABEL[f.kind]), about].filter(Boolean).join(' · ')}</span>
                  {about && <span className="block text-[13px] text-ed-ink-3 max-md:hidden">{about}</span>}
                </th>
                <td className="py-2 pr-4 text-ed-ink-2 max-md:hidden">{t(KIND_LABEL[f.kind])}</td>
                <td className="w-24 py-2 text-right tabular-nums text-ed-ink">{metres(f.distance)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {h.list.length > SHOW && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all}
          className="mt-3 cursor-pointer border border-ed-line bg-transparent px-3 py-1.5 font-sans-ed text-[14px] font-semibold text-ed-ink hover:bg-ed-navy hover:text-white dark:hover:text-ed-paper">
          {all ? t('Show fewer') : t('Show all {n}', { n: h.list.length })}
        </button>
      )}
    </div>
  );
}

export function HealthNotes() {
  return (
    <>
      <Note>{t('Listings can be out of date, so call ahead before you go. In an emergency, call 911.')}</Note>
      <Note>{t('Not yet: bed counts, emergency rooms, PhilHealth accreditation and opening hours. The DOH’s health facility registry has them, but they aren’t published as open data.')}</Note>
    </>
  );
}
