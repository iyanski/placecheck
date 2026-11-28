import type { ReactNode } from 'react';
import { per10k, type Facilities, type FacilityView } from '../lib/facilities';
import { fmt } from '../lib/format';
import { Note } from './ui';

export const FACILITY_LEDE = 'Schools, hospitals and everyday amenities, counted per 10,000 residents so places of different sizes compare fairly.';

const rate = (v: number | null) => (v == null ? '–' : v.toFixed(v < 1 ? 2 : 1));
const plural = (n: number, one: string, many: string) => `${fmt.format(n)} ${n === 1 ? one : many}`;

function amenityMix(f: Facilities) {
  if (!f.amenities) return 'Health facilities, pharmacies, markets, shops, banks, police and fire stations';
  if (!f.services) return `All are health facilities`;
  if (!f.health) return 'Pharmacies, markets, shops, banks, police and fire stations; no health facility listed';
  return `Includes ${plural(f.health, 'health facility', 'health facilities')}; the rest are pharmacies, markets, shops, banks, police and fire stations`;
}

function Tile({ label, v, pick, extra }: { label: string; v: FacilityView; pick: (f: Facilities) => number; extra?: ReactNode }) {
  const n = pick(v.here);
  return (
    <div className="min-w-0 border-t-2 border-ed-ink pt-4">
      <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-3">{label}</p>
      <p className="m-0 mt-2 font-serif-ed text-[32px] font-bold leading-none tracking-[-0.02em] text-ed-ink tabular-nums">{fmt.format(n)}</p>
      <p className="m-0 mt-2 font-sans-ed text-[13px] text-ed-ink-3"><strong className="font-semibold text-ed-ink-2">{rate(per10k(n, v.here.pop))}</strong> per 10,000 people</p>
      <dl className="m-0 mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-ed-rule pt-2 font-sans-ed text-[13px] text-ed-ink-3">
        {v.compare.map((c) => (
          <div key={c.name} className="contents">
            <dt className="min-w-0 truncate">{c.name}</dt>
            <dd className="m-0 text-right tabular-nums">{rate(per10k(pick(c.f), c.f.pop))}</dd>
          </div>
        ))}
      </dl>
      {extra && <p className="m-0 mt-2 font-sans-ed text-[13px] text-ed-ink-3">{extra}</p>}
    </div>
  );
}

/** Schools, amenities and hospitals for a place, with per-10,000 rates against its province and the country. */
export function FacilityStats({ v }: { v: FacilityView }) {
  const h = v.here;
  return (
    <>
      <div className="grid grid-cols-3 gap-x-8 gap-y-8 max-md:grid-cols-1">
        <Tile label="Schools" v={v} pick={(f) => f.schools} extra="Campuses from kindergarten to university" />
        <Tile label="Amenities" v={v} pick={(f) => f.amenities} extra={amenityMix(h)} />
        <Tile label="Hospitals" v={v} pick={(f) => f.hospitals} extra="Named hospitals, medical centres and infirmaries" />
      </div>
      {h.hospitals === 0 && <Note>No hospital is listed in {v.name}. Rural health units and barangay health stations are counted under amenities; the nearest hospital may be in a neighbouring town.</Note>}
      <Note>
        These count what is mapped, not everything that exists. Schools and shops come from OpenStreetMap, which is thorough in cities and patchy in rural towns, and city schools are larger, so cities can show fewer per person.
        Health facilities are the UP WebGIS list of hospitals, rural health units and barangay health stations.
      </Note>
    </>
  );
}
