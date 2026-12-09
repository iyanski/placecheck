import type * as maplibregl from 'maplibre-gl';
import type { Poi } from '../lib/osm';
import type { Theme } from '../lib/theme';

/** POI groups drawn on the report map, shared by the Google and MapLibre maps. */
export const POI_COLORS: Partial<Record<Poi['group'], string>> = { school: '#0b4fd9', college: '#0b4fd9', health: '#c8102e', rail: '#08286e', bus: '#08286e', ferry: '#08286e' };

/**
 * The maps' chrome colours (sea, borders, labels, no-data grey) and their dark-theme stand-ins. Map
 * code is written with the light colours; recolor() swaps every one of them in the live style, so
 * the data ramps stay put and nothing else has to know about the theme. Dark values must be unique.
 */
const TO_DARK: Record<string, string> = {
  '#f1f5fa': '#0a111f', // ExploreMap sea
  '#eef3f9': '#0b121f', // ZonalMap sea
  '#d3d9e2': '#2c3a52', // no data
  '#dde3ec': '#1e2a40', // provinces faded behind an open one
  '#5b6577': '#8a95aa', // their labels
  '#0c1b33': '#e8edf5', // ink: labels, hover outlines, street casing
  '#ffffff': '#0d1626', // borders between areas, selection halo
  '#3d4f6e': '#9fb2cc', // borders at street zoom
  '#08286e': '#84adff', // selected / searched area outline
  'rgba(255, 255, 255, 0.92)': 'rgba(13, 22, 38, 0.92)', // label halo
  'rgba(8, 40, 110, 0.14)': 'rgba(0, 0, 0, 0.45)', // land shadow
};
const TO_LIGHT = Object.fromEntries(Object.entries(TO_DARK).map(([l, d]) => [d, l]));

/** A light map colour as the given theme draws it. */
export const mapColor = (c: string, theme: Theme) => (theme === 'dark' ? TO_DARK[c] ?? c : c);

const swap = (v: unknown, table: Record<string, string>): unknown =>
  typeof v === 'string' ? table[v] ?? v : Array.isArray(v) ? v.map((x) => swap(x, table)) : v;

/**
 * Puts a MapLibre map in the given theme: swaps chrome colours in every layer's paint, and dims and
 * inverts the street-map tiles for dark (hue turned back round, so water stays blue). Call it after
 * anything that sets paint properties.
 */
export function recolor(m: maplibregl.Map, theme: Theme) {
  const table = theme === 'dark' ? TO_DARK : TO_LIGHT;
  for (const layer of m.getStyle().layers) {
    if (layer.type === 'raster') {
      const dark = theme === 'dark';
      m.setPaintProperty(layer.id, 'raster-brightness-min', dark ? 0.88 : 0);
      m.setPaintProperty(layer.id, 'raster-brightness-max', dark ? 0.06 : 1);
      m.setPaintProperty(layer.id, 'raster-hue-rotate', dark ? 180 : 0);
      continue;
    }
    for (const [k, v] of Object.entries((layer as { paint?: Record<string, unknown> }).paint ?? {})) {
      const next = swap(v, table);
      if (JSON.stringify(next) !== JSON.stringify(v)) m.setPaintProperty(layer.id, k as keyof maplibregl.AllPaintProperties, next as never);
    }
  }
}
