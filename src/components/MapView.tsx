import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
// MapLibre 6 resolves its worker relative to its own module, which breaks under Vite's dep
// pre-bundling. Bundle the worker ourselves and hand MapLibre the URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

maplibregl.setWorkerUrl(workerUrl);
import type { LngLat } from '../lib/geo';
import type { Poi } from '../lib/osm';
import { POI_COLORS as COLORS, recolor } from './mapStyle';
import { useTheme } from '../lib/theme';

// GUESS: OSM's public raster tiles are fine at low traffic under their usage policy; switch to
// BetterGov's ph-osm-pmtiles (vector) or a hosted tile service before launch.
const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};


export default function MapView({ center, boundary, pois }: { center: LngLat; boundary?: GeoJSON.Geometry; pois: Poi[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const theme = useTheme();

  useEffect(() => {
    const m = new maplibregl.Map({ container: el.current!, style: STYLE, center: [center.lon, center.lat], zoom: 15, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    new maplibregl.Marker({ color: '#c8102e' }).setLngLat([center.lon, center.lat]).addTo(m);
    m.on('load', () => {
      m.addSource('boundary', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#0b4fd9', 'fill-opacity': 0.08 } });
      m.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#08286e', 'line-width': 2 } });
      m.addSource('pois', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'pois', type: 'circle', source: 'pois', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
      setReady(true);
    });
    map.current = m;
    if (import.meta.env.DEV) (window as unknown as { __pcMap: maplibregl.Map }).__pcMap = m;
    return () => { setReady(false); m.remove(); };
  }, [center.lat, center.lon]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    {
      (m.getSource('boundary') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: boundary ? [{ type: 'Feature', geometry: boundary, properties: {} }] : [] });
      (m.getSource('pois') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: pois.filter((p) => COLORS[p.group]).map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { color: COLORS[p.group], name: p.name ?? '' } })),
      });
    }
  }, [ready, boundary, pois]);

  useEffect(() => {
    if (map.current && ready) recolor(map.current, theme);
  }, [ready, theme]);

  return <div ref={el} className="h-full w-full" role="img" aria-label="Map of the searched location" />;
}
