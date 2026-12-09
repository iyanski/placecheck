// Report map on Google Maps, used whenever Google Places supplies the search: Google's terms don't
// allow Places results on a non-Google map. Same overlays as the MapLibre map (boundary, the point,
// nearby schools / health / transport), drawn with the Data layer so no map ID is needed.
import { useEffect, useRef, useState } from 'react';
import { importGoogle, onGoogleAuthFailure } from '../lib/google';
import type { LngLat } from '../lib/geo';
import type { Poi } from '../lib/osm';
import { POI_COLORS } from './mapStyle';
import { useTheme } from '../lib/theme';

/* eslint-disable @typescript-eslint/no-explicit-any -- google.maps is untyped here (no @types dependency) */
type MapsLib = { Map: new (el: HTMLElement, opts: Record<string, unknown>) => any };

export default function GoogleMapView({ center, boundary, pois, onFail }: { center: LngLat; boundary?: GeoJSON.Geometry; pois: Poi[]; onFail: (e: Error) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<any>(null);
  const theme = useTheme();
  const fail = useRef(onFail);
  fail.current = onFail;

  useEffect(() => onGoogleAuthFailure(() => fail.current(new Error('Google rejected the Maps API key'))), []);

  useEffect(() => {
    let live = true;
    importGoogle<MapsLib>('maps').then(({ Map }) => {
      if (!live || !el.current) return;
      const m = new Map(el.current, {
        center: { lat: center.lat, lng: center.lon }, zoom: 15,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: true, clickableIcons: false,
        gestureHandling: 'cooperative',
        colorScheme: theme === 'dark' ? 'DARK' : 'LIGHT', // fixed at creation, so a theme change rebuilds the map
      });
      m.data.setStyle((f: any) => {
        const kind = f.getProperty('kind');
        if (kind === 'boundary') return { fillColor: '#0b4fd9', fillOpacity: 0.08, strokeColor: '#08286e', strokeWeight: 2, clickable: false };
        const g = (window as any).google.maps;
        if (kind === 'point') return { icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: '#c8102e', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2.5 }, title: 'Searched location', zIndex: 10 };
        return { icon: { path: g.SymbolPath.CIRCLE, scale: 5, fillColor: f.getProperty('color'), fillOpacity: 1, strokeColor: '#fff', strokeWeight: 1.5 }, title: f.getProperty('name') };
      });
      setMap(m);
      if (import.meta.env.DEV) (window as any).__pcGMap = m;
    }, (e: Error) => live && fail.current(e));
    return () => { live = false; setMap(null); };
  }, [center.lat, center.lon, theme]);

  useEffect(() => {
    if (!map) return;
    map.data.forEach((f: any) => map.data.remove(f));
    map.data.addGeoJson({
      type: 'FeatureCollection',
      features: [
        ...(boundary ? [{ type: 'Feature', geometry: boundary, properties: { kind: 'boundary' } }] : []),
        ...pois.filter((p) => POI_COLORS[p.group]).map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { kind: 'poi', color: POI_COLORS[p.group], name: p.name ?? '' } })),
        { type: 'Feature', geometry: { type: 'Point', coordinates: [center.lon, center.lat] }, properties: { kind: 'point' } },
      ],
    });
  }, [map, boundary, pois, center.lat, center.lon]);

  return <div ref={el} className="h-full w-full" role="img" aria-label="Map of the searched location" />;
}
