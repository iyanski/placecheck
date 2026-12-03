// Air quality from BwandoWando's "Philippine Cities Air Quality Index Data" on Kaggle: hourly readings
// that the publisher pulls from the OpenWeather Air Pollution API for about 140 points named after
// Philippine cities. One Kaggle dataset per year, one folder per month, each with
//   YYYYMM/YYYYMM_CombinedData.csv   datetime, main.aqi, components.co/no/no2/o3/so2/pm2_5/pm10/nh3, city_name
//   YYYYMM/Cities.csv                city_name, coord.lon, coord.lat
// The readings carry only the city name, so each month's Cities.csv supplies the coordinates.
//
// Several points were geocoded to a same-named place elsewhere (the "Antipolo" point is in Nueva Ecija,
// "Dagupan" in Cagayan), so a point is never trusted by its name: build-data places it in the
// city/municipality its coordinates fall in, and PlaceCheck names it after that place.
//
// Pure functions (no network, no files) so the tests can feed them text.

/** OpenWeather's index, 1-5. */
export const LEVELS = ['Good', 'Fair', 'Moderate', 'Poor', 'Very poor'];
export const POLLUTANTS = ['pm2_5', 'pm10', 'no2', 'o3', 'so2', 'co'];
/** Two coordinates for one name further apart than this are different places. */
export const SAME_PLACE_KM = 5;

export const kaggleSlug = (year) => `philippine-cities-air-quality-index-data-${year}`;

export function km([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Splits one CSV line (quoted strings without embedded quotes or commas, as these files use). */
const cells = (line) => line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());

/** Cities.csv -> Map(name -> [[lon, lat], ...]); a name can be listed more than once. */
export function parseCities(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = cells(lines[0]);
  const [iName, iLon, iLat] = ['city_name', 'coord.lon', 'coord.lat'].map((k) => head.indexOf(k));
  if ([iName, iLon, iLat].includes(-1)) throw new Error(`Cities.csv: unexpected columns ${head.join(', ')}`);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const c = cells(line);
    const lon = Number(c[iLon]), lat = Number(c[iLat]);
    if (!c[iName] || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (!out.has(c[iName])) out.set(c[iName], []);
    out.get(c[iName]).push([lon, lat]);
  }
  return out;
}

/** "2026-10-31 23:51:30+08:00" -> "2026-11-01T00" (Philippine time, rounded to the nearest hour). */
export function hourOf(stamp) {
  const t = Date.parse(stamp.replace(' ', 'T'));
  if (!Number.isFinite(t)) return null;
  const H = 3600e3;
  return new Date(Math.round(t / H) * H + 8 * H).toISOString().slice(0, 13);
}

/** CombinedData.csv -> readings. Rows with no index or no PM2.5 are skipped. */
export function* parseReadings(text) {
  const lines = text.split(/\r?\n/);
  const head = cells(lines[0]);
  const col = (k) => head.indexOf(k);
  const iTime = col('datetime'), iAqi = col('main.aqi'), iName = col('city_name');
  const iPol = POLLUTANTS.map((p) => col(`components.${p}`));
  if ([iTime, iAqi, iName, ...iPol].includes(-1)) throw new Error(`CombinedData.csv: unexpected columns ${head.join(', ')}`);
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = cells(lines[i]);
    const hour = hourOf(c[iTime]);
    const aqi = Math.round(Number(c[iAqi]));
    const values = iPol.map((j) => (c[j] === '' ? NaN : Number(c[j])));
    if (!hour || !(aqi >= 1 && aqi <= 5) || !Number.isFinite(values[0])) continue;
    yield { name: c[iName], hour, aqi, values };
  }
}

/**
 * Where a name's readings were taken in one month's files: the mean of its listed coordinates, or null
 * when the listings are more than SAME_PLACE_KM apart (the readings can't be told apart then).
 */
export function monthCoord(list) {
  if (!list?.length) return null;
  const mean = [list.reduce((s, p) => s + p[0], 0) / list.length, list.reduce((s, p) => s + p[1], 0) / list.length];
  return list.every((p) => km(p, mean) <= SAME_PLACE_KM) ? mean : null;
}

/** Collects monthly files. Call add() once per month folder, then summarise(). */
export function createAccumulator() {
  const names = new Map(); // name -> { coords: Map(fileMonth -> [lon, lat]), hours: Set, months: Map(month -> bucket) }
  const problems = [];
  const bucket = () => ({ n: 0, aqi: [0, 0, 0, 0, 0], sum: POLLUTANTS.map(() => 0), cnt: POLLUTANTS.map(() => 0) });
  return {
    problems,
    names,
    /** fileMonth "YYYY-MM"; citiesText and combinedText are that folder's two files. */
    add(fileMonth, citiesText, combinedText) {
      const cities = parseCities(citiesText);
      const coordOf = new Map();
      for (const [name, list] of cities) {
        const c = monthCoord(list);
        if (c) coordOf.set(name, c);
        else problems.push(`${fileMonth} ${name}: listed at places more than ${SAME_PLACE_KM} km apart; month skipped`);
      }
      let rows = 0, unlisted = 0;
      for (const r of parseReadings(combinedText)) {
        const at = coordOf.get(r.name);
        if (!at) { if (!cities.has(r.name)) unlisted++; continue; }
        let e = names.get(r.name);
        if (!e) names.set(r.name, (e = { coords: new Map(), hours: new Set(), months: new Map() }));
        e.coords.set(fileMonth, at);
        if (e.hours.has(r.hour)) continue; // the same hour in two files
        e.hours.add(r.hour);
        const month = r.hour.slice(0, 7);
        let b = e.months.get(month);
        if (!b) e.months.set(month, (b = bucket()));
        b.n++;
        b.aqi[r.aqi - 1]++;
        r.values.forEach((v, i) => { if (Number.isFinite(v)) { b.sum[i] += v; b.cnt[i]++; } });
        rows++;
      }
      if (unlisted) problems.push(`${fileMonth}: ${unlisted} readings for names not in Cities.csv; skipped`);
      return rows;
    },
  };
}

const r1 = (v) => Math.round(v * 10) / 10;

/** "2025-12" .. "2026-11" for the twelve months ending with `last`. */
export function monthsEnding(last, n = 12) {
  let [y, m] = last.split('-').map(Number);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

const hoursIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate() * 24; };

/**
 * One summary per point over `months`. A name's coordinate is the one in its latest month; months it
 * was listed elsewhere are dropped. Points with readings for under `minCoverage` of the hours are left
 * out. locate([lon, lat]) -> PSGC or null; townName(psgc) -> name.
 */
export function summarise(acc, months, { locate, townName, minCoverage = 0.5 }) {
  const problems = [];
  const window = new Set(months);
  const possible = months.reduce((s, m) => s + hoursIn(m), 0);
  const points = [];
  for (const [name, e] of [...acc.names].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const fileMonths = [...e.coords.keys()].sort();
    const at = e.coords.get(fileMonths.at(-1));
    const moved = fileMonths.filter((m) => km(e.coords.get(m), at) > SAME_PLACE_KM);
    if (moved.length) problems.push(`${name}: listed elsewhere in ${moved.join(', ')}; those months dropped`);
    // Readings are bucketed by their own hour; a month's file holds that month (plus a reading or two
    // either side), so a moved file month drops the calendar month of the same name.
    const keep = months.filter((m) => !moved.includes(m));
    const buckets = keep.map((m) => e.months.get(m)).filter(Boolean);
    const n = buckets.reduce((s, b) => s + b.n, 0);
    if (n < possible * minCoverage) {
      if (fileMonths.some((m) => window.has(m))) problems.push(`${name}: readings for ${Math.round((n / possible) * 100)}% of hours; left out`);
      continue;
    }
    const aqi = [0, 1, 2, 3, 4].map((i) => buckets.reduce((s, b) => s + b.aqi[i], 0));
    const mean = (i) => { const c = buckets.reduce((s, b) => s + b.cnt[i], 0); return c ? r1(buckets.reduce((s, b) => s + b.sum[i], 0) / c) : null; };
    const found = locateNear(locate, at);
    const psgc = found?.psgc ?? null;
    points.push({
      label: name,
      lon: Math.round(at[0] * 1e4) / 1e4,
      lat: Math.round(at[1] * 1e4) / 1e4,
      psgc,
      town: psgc ? townName(psgc) : null,
      ...(found?.approximate && { approximate: true }),
      hours: n,
      coverage: Math.round((n / possible) * 100) / 100,
      levels: aqi.map((c) => r1((c / n) * 100)),
      ...Object.fromEntries(POLLUTANTS.map((p, i) => [p, mean(i)])),
      monthly: months.map((m) => { const b = keep.includes(m) && e.months.get(m); return b && b.cnt[0] ? r1(b.sum[0] / b.cnt[0]) : null; }),
    });
    if (!psgc) problems.push(`${name}: ${at[1]}, ${at[0]} is outside every city/municipality boundary`);
  }
  return { points, problems, possibleHours: possible };
}

/** Lowercased, without "City of", "City" and accents, for comparing a point's label with its town. */
export const plainName = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\(.*?\)/g, '').replace(/\bcity of\b|\bcity\b/g, '').replace(/[^a-z]+/g, ' ').trim();

/** True when the label names a different place from the town its coordinates fall in. */
export function mislabelled(label, town) {
  if (!town) return true;
  const a = plainName(label), b = plainName(town);
  return !(a === b || a.includes(b) || b.includes(a));
}

/**
 * locate(), retried in widening rings up to about 5 km out, for points the simplified boundaries leave
 * just offshore (Cavite City, Tacloban). Returns { psgc, approximate } or null.
 */
export function locateNear(locate, [lon, lat]) {
  const hit = locate([lon, lat]);
  if (hit) return { psgc: hit, approximate: false };
  for (let r = 0.01; r <= 0.05; r += 0.01) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI;
      const near = locate([lon + r * Math.cos(a), lat + r * Math.sin(a)]);
      if (near) return { psgc: near, approximate: true };
    }
  }
  return null;
}
