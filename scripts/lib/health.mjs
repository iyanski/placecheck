// Health facilities from BetterGov's critical-facilities set (UP WebGIS), split into small square
// cells so a report reads only the few cells around its point instead of the whole 9 MB source.
// Pure functions; build-data.mjs does the file work. The app reads the cells in src/lib/health.ts,
// which uses the same cellKey.

/** Cell size in degrees, about 22 km. A 10 km search around any point touches at most 2 x 2 cells. */
export const CELL_DEG = 0.2;

export const cellKey = (lon, lat) => `${Math.floor(lon / CELL_DEG)}_${Math.floor(lat / CELL_DEG)}`;

/**
 * critical-facilities records -> { cells: { key: [[name, lon, lat], ...] }, kept, skipped }.
 * Keeps health facilities (type "hospital" in the source, which covers every health facility) with
 * a name and a point, once each: the source lists some facilities twice.
 */
export function healthCells(records) {
  const cells = {};
  const seen = new Set();
  let kept = 0, skipped = 0;
  for (const r of records) {
    if (r?.type !== 'hospital') continue;
    const [lon, lat] = r.geometry?.type === 'Point' ? r.geometry.coordinates : [];
    const name = String(r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name || !Number.isFinite(lon) || !Number.isFinite(lat)) { skipped++; continue; }
    const x = Math.round(lon * 1e5) / 1e5, y = Math.round(lat * 1e5) / 1e5;
    const key = `${name.toLowerCase()}@${x},${y}`;
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    (cells[cellKey(x, y)] ??= []).push([name, x, y]);
    kept++;
  }
  for (const rows of Object.values(cells)) rows.sort((a, b) => a[0].localeCompare(b[0]));
  return { cells, kept, skipped };
}
