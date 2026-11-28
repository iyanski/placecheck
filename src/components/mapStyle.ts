import type { Poi } from '../lib/osm';

/** POI groups drawn on the report map, shared by the Google and MapLibre maps. */
export const POI_COLORS: Partial<Record<Poi['group'], string>> = { school: '#0b4fd9', college: '#0b4fd9', health: '#c8102e', rail: '#08286e', bus: '#08286e', ferry: '#08286e' };
