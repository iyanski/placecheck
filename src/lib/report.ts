// Assembles an area report. Each part loads independently so the page fills in progressively
// and one slow or failing source never blocks the rest.
import { locate, type AreaChain } from './boundaries';
import { hazardsAt, type HazardResult } from './hazards';
import { poisAround, type Poi } from './osm';
import { regionalCrime, populationFor, type Metric, type PopRow } from './crimewatch';
import type { LngLat } from './geo';
import { barangayCensus, type BgyCensus } from './census';
import { povertyFor, type Poverty } from './poverty';
import { housingFor, type Housing } from './housing';
import { airFor, type Air } from './air';
import { liveAirAt, type LiveAir } from './waqi';
import { healthNear, type HealthNearby } from './health';
import { zonalFor, type ZonalHere } from './zonal';
import { yakapFor, type YakapTown } from './yakap';

export type Loadable<T> = { state: 'loading' } | { state: 'ok'; value: T } | { state: 'error'; error: string };

export type ReportParts = {
  areas: Loadable<AreaChain | null>;
  hazards: Loadable<HazardResult[]>;
  pois: Loadable<Poi[]>;
  health: Loadable<HealthNearby>;
  crime: Loadable<Metric[]>;
  population: Loadable<PopRow | undefined>;
  census: Loadable<BgyCensus | undefined>;
  poverty: Loadable<Poverty | undefined>;
  housing: Loadable<Housing | undefined>;
  zonal: Loadable<ZonalHere | undefined>;
  yakap: Loadable<YakapTown | undefined>;
  air: Loadable<Air | undefined>;
  liveAir: Loadable<LiveAir | undefined>;
};

export const emptyReport = (): ReportParts => ({
  areas: { state: 'loading' }, hazards: { state: 'loading' }, pois: { state: 'loading' }, health: { state: 'loading' },
  crime: { state: 'loading' }, population: { state: 'loading' }, census: { state: 'loading' }, poverty: { state: 'loading' }, housing: { state: 'loading' }, zonal: { state: 'loading' }, yakap: { state: 'loading' }, air: { state: 'loading' }, liveAir: { state: 'loading' },
});

const settle = <T>(p: Promise<T>, set: (l: Loadable<T>) => void) =>
  p.then((value) => set({ state: 'ok', value }), (e: unknown) => set({ state: 'error', error: e instanceof Error ? e.message : String(e) }));

export function loadReport(p: LngLat, onUpdate: (patch: Partial<ReportParts>) => void): void {
  settle(hazardsAt(p), (hazards) => onUpdate({ hazards }));
  settle(poisAround(p), (pois) => onUpdate({ pois }));
  settle(healthNear(p), (health) => onUpdate({ health }));
  settle(liveAirAt(p), (liveAir) => onUpdate({ liveAir }));
  const areas = locate(p);
  settle(areas, (a) => onUpdate({ areas: a }));
  const chain = areas.then((c) => {
    if (!c) throw new Error('This point is outside Philippine boundaries');
    return c;
  });
  settle(chain.then((c) => regionalCrime(c.region.psgc)), (crime) => onUpdate({ crime }));
  settle(chain.then((c) => populationFor(c)), (population) => onUpdate({ population }));
  settle(chain.then((c) => barangayCensus(c)), (census) => onUpdate({ census }));
  settle(chain.then((c) => (c.municity ? povertyFor(c.municity.psgc) : undefined)), (poverty) => onUpdate({ poverty }));
  settle(chain.then((c) => (c.municity ? housingFor(c.municity.psgc) : undefined)), (housing) => onUpdate({ housing }));
  settle(chain.then((c) => (c.municity ? zonalFor(c.municity.psgc, c.barangay?.psgc) : undefined)), (zonal) => onUpdate({ zonal }));
  settle(chain.then((c) => (c.municity ? yakapFor(c.municity.psgc, c.municity.name) : undefined)), (yakap) => onUpdate({ yakap }));
  // Needs the town only to prefer a point inside it, so a boundary failure still gets the nearest point.
  settle(areas.catch(() => null).then((c) => airFor(p, c?.municity?.psgc)), (air) => onUpdate({ air }));
}

const PARTS = Object.keys(emptyReport()) as (keyof ReportParts)[];

/** The whole report once every part has settled (servers and tests; the page uses loadReport). */
export function reportFor(p: LngLat): Promise<ReportParts> {
  return new Promise((resolve) => {
    const parts = emptyReport();
    loadReport(p, (patch) => {
      Object.assign(parts, patch);
      if (PARTS.every((k) => parts[k].state !== 'loading')) resolve(parts);
    });
  });
}
