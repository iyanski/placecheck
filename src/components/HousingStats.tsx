// BSP property prices for the city's area, shared by the area report and the city page.
import type { Housing } from '../lib/housing';
import { Note, Stat, StatGrid } from './ui';

const peso = (v: number) => `₱${(v / 1e6).toFixed(2)}M`;
const change = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;

export function HousingStats({ h, place }: { h: Housing; place: string }) {
  const { area: a, national: ph } = h;
  return (
    <>
      <StatGrid>
        <Stat label={`Median price, ${h.quarter}`} value={peso(a.median.all)} hint={`All housing types. Philippines ${peso(ph.median.all)}`} />
        <Stat label="Median house" value={peso(a.median.house)} hint={`Philippines ${peso(ph.median.house)}`} />
        <Stat label="Median condominium" value={peso(a.median.condo)} hint={`Philippines ${peso(ph.median.condo)}`} />
        <Stat label="Prices from a year ago" value={change(a.yoy)} hint={`${change(a.qoq)} from a quarter ago. Philippines ${change(ph.yoy)} a year`} />
      </StatGrid>
      <Note>
        BSP publishes property prices for five broad areas only. {place} is in <strong className="font-semibold text-ed-ink">{a.name}</strong>
        {a.covers ? <>, which covers {a.covers}</> : null}. The figures describe that whole area, not this neighbourhood, and come from homes bought with bank housing loans, not every sale.
      </Note>
    </>
  );
}

export const HOUSING_LEDE = 'Median prices and price change of homes financed by bank housing loans, from the Bangko Sentral ng Pilipinas Residential Property Price Index.';
