// Small geometry helpers. Kept dependency-free so they are cheap to unit test.

export type LngLat = { lon: number; lat: number };
type Ring = number[][]; // [[x, y], ...]

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Even-odd ray casting over every ring, so holes are handled without knowing ring roles. */
export function pointInRings(x: number, y: number, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Rings of a GeoJSON Polygon or MultiPolygon, flattened. */
export function ringsOf(geom: GeoJSON.Geometry | null): Ring[] {
  if (!geom) return [];
  if (geom.type === 'Polygon') return geom.coordinates;
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
  return [];
}

export function pointInGeometry(p: LngLat, geom: GeoJSON.Geometry | null): boolean {
  return pointInRings(p.lon, p.lat, ringsOf(geom));
}

/** Approximate distance in metres from a point to the nearest segment of a polygon boundary or polyline (equirectangular, fine at city scale). */
export function distanceToGeometry(p: LngLat, geom: GeoJSON.Geometry | null): number {
  const kx = Math.cos(rad(p.lat)) * 111320;
  const ky = 110540;
  let best = Infinity;
  for (const ring of ringsOf(geom)) {
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - p.lon) * kx, ay = (ring[i - 1][1] - p.lat) * ky;
      const bx = (ring[i][0] - p.lon) * kx, by = (ring[i][1] - p.lat) * ky;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Web Mercator tile containing a point, plus the point's position inside that tile in [0, extent). */
export function tileFor(p: LngLat, z: number, extent = 4096) {
  const n = 2 ** z;
  const fx = ((p.lon + 180) / 360) * n;
  const latR = rad(p.lat);
  const fy = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { z, x, y, px: (fx - x) * extent, py: (fy - y) * extent };
}

/**
 * A point guaranteed inside a (multi)polygon, for linking a barangay to its report. Centroids of
 * crescent or multi-island shapes can fall outside, so scan a few horizontal lines and take the
 * middle of the widest inside span (even-odd across all rings, so holes are respected).
 */
export function interiorPoint(geom: GeoJSON.Geometry): LngLat | null {
  const rings = ringsOf(geom);
  if (!rings.length) return null;
  let minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const [, y] of r) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  let best: { x: number; y: number; w: number } | null = null;
  for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const y = minY + (maxY - minY) * f;
    const xs: number[] = [];
    for (const r of rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if (yi > y !== yj > y) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
      }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      if (!best || w > best.w) best = { x: (xs[k] + xs[k + 1]) / 2, y, w };
    }
  }
  return best && { lon: best.x, lat: best.y };
}
