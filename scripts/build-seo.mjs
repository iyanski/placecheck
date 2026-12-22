#!/usr/bin/env node
// Runs after `vite build`. Writes a real HTML file for every page that has a stable URL, so search
// engines, AI answer engines and link previews (Facebook, X, Slack, Viber...), which mostly don't
// run JavaScript, get the right title, description, Open Graph card, JSON-LD and readable content.
// Also writes sitemap.xml, robots.txt, llms.txt and 404.html into dist/.
//
//   npm run build                 (runs this last)
//   SITE_URL=https://example.org node scripts/build-seo.mjs
//
// SITE_URL (or VITE_SITE_URL in .env) is the public origin. Canonical links, og:url, og:image and the
// sitemap need absolute URLs; without it those are left out and a warning is printed.
//
// Place names come live from faeldon/philippines-json-maps (the same files the app reads) and are
// cached in data/raw/places-hierarchy.json, so an offline build still works after the first one.
// Population comes from public/data/pop2020 when it has been built (npm run data).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createServer, loadEnv } from 'vite';
import { hierarchy } from './lib/hierarchy.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const RAW = join(ROOT, 'data/raw');
const POP = join(ROOT, 'public/data/pop2020');

if (!existsSync(join(DIST, 'index.html'))) { console.error('build-seo: dist/index.html not found; run vite build first'); process.exit(1); }

const env = loadEnv('production', ROOT, '');
// The production origin is the default; set SITE_URL to build for another host.
const SITE = (process.env.SITE_URL || env.SITE_URL || env.VITE_SITE_URL || 'https://placecheck.bettergov.ph').replace(/\/+$/, '');
if (!SITE) console.warn('build-seo: SITE_URL is not set, so canonical links, og:url, absolute og:image and sitemap.xml are skipped. Set SITE_URL (or VITE_SITE_URL in .env) to the public origin.');
const abs = (p) => (SITE ? SITE + p : p);
const today = new Date().toISOString().slice(0, 10);

// ---- data ---------------------------------------------------------------------------------------

const byName = (a, b) => a.name.localeCompare(b.name, 'en');

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const census = readJson(join(POP, 'index.json')) ?? {};
if (!Object.keys(census).length) console.warn('build-seo: no census data in public/data/pop2020 (npm run data); population is left out of directory pages');
const cityDoc = (psgc) => readJson(join(POP, `${psgc}.json`));
// ZIP codes per town: [[zip, post office area], ...] (public/data/postal/zip.json).
const postal = readJson(join(ROOT, 'public/data/postal/zip.json'))?.towns ?? {};
const zipsOf = (psgc) => (postal[psgc] ?? []).map(([zip, area]) => ({ zip, area }));
const zipLabel = (zs) => { const s = zs.map((z) => z.zip).sort(); return !s.length ? '' : s.length === 1 ? s[0] : `${s[0]}–${s.at(-1)}`; };
const sum = (xs) => xs.reduce((s, x) => s + (x ?? 0), 0);
const fmt = (n) => n.toLocaleString('en');

// ---- html ---------------------------------------------------------------------------------------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const template = readFileSync(join(DIST, 'index.html'), 'utf8');
if (!/<!-- seo:[\s\S]*?<!-- \/seo -->/.test(template) || !template.includes('<div id="root"></div>')) {
  console.error('build-seo: dist/index.html is missing the <!-- seo --> block or the empty #root'); process.exit(1);
}

// On Vercel (PLACECHECK_OG, set by build-vercel) each place page gets its own share image from the
// /og function; elsewhere every page uses the static public/og.png.
const ogImage = (path) => {
  if (!process.env.PLACECHECK_OG) return '/og.png';
  const codes = path.match(/^\/places\/((?:\d{10}\/){1,3})$/)?.[1];
  return codes ? `/og/places/${codes.replace(/\/$/, '')}.png` : '/og/home.png';
};

function head({ title, description, path, base = path, loc = 'en', locales = [], noindex, jsonld = [] }) {
  const img = abs(ogImage(base));
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}" />`,
    SITE && !noindex && `<link rel="canonical" href="${esc(abs(path))}" />`,
    // The same page in each language, and English as the default for everyone else.
    ...(SITE && !noindex ? locales.map((l) => `<link rel="alternate" hreflang="${l.code}" href="${esc(abs(l.href))}" />`) : []),
    SITE && !noindex && locales.length > 0 && `<link rel="alternate" hreflang="x-default" href="${esc(abs(base))}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="PlaceCheck" />`,
    `<meta property="og:locale" content="${OG_LOCALE[loc] ?? 'en_PH'}" />`,
    ...locales.filter((l) => l.code !== loc).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l.code]}" />`),
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    SITE && `<meta property="og:url" content="${esc(abs(path))}" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(base.startsWith('/places/') && base !== '/places/' ? `${title.split(' · ')[0]}: population, schools and amenities on PlaceCheck` : 'PlaceCheck: What’s it like to live here? Search any address in the Philippines.')}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    ...jsonld.map((d) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...d }).replace(/</g, '\\u003c')}</script>`),
  ].filter(Boolean);
  return tags.join('\n    ');
}

const pages = []; // { path, html, noindex }
let LOC = 'en'; // the language being written; set per pass below
let OG_LOCALE = {};
let ALL = [];   // every language code
let localize = (p) => p;
/** path is the English path ("/places/"); the page is written at its address in the current language. */
function emit(base, meta, body, { file } = {}) {
  const path = localize(base);
  const locales = ALL.map((code) => ({ code, href: localizeTo(base, code) }));
  const html = template
    .replace('<html lang="en">', `<html lang="${LOC}">`)
    .replace(/<!-- seo:[\s\S]*?<!-- \/seo -->/, head({ ...meta, path, base, loc: LOC, locales }))
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`);
  const out = file ? join(DIST, file) : join(DIST, path, 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  if (!meta.noindex && !file) pages.push(path);
}

let localizeTo = (p) => p;
const IN_KIND = { City: 'City in {place}.', Municipality: 'Municipality in {place}.', 'Sub-municipality': 'Sub-municipality in {place}.' };
const crumbsLd = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, ...(SITE && { item: abs(localize(c.href)) }) })),
});

// ---- render -------------------------------------------------------------------------------------

// The app's modules read location and window at render; give them a static stand-in per page.
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
const setUrl = (path) => { globalThis.location = new URL(path, SITE || 'https://placecheck.invalid'); };
setUrl('/');

const vite = await createServer({ root: ROOT, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
let failed = false;
try {
  const R = await vite.ssrLoadModule('/src/prerender.tsx');
  const { pageMeta, fullTitle, placeMeta, DEFAULT_DESCRIPTION, t } = R;
  ALL = [...R.LOCALES];
  OG_LOCALE = Object.fromEntries(ALL.map((l) => [l, R.LOCALE_INFO[l].og]));
  localizeTo = (p, l) => R.withLocale(p, l);
  // Data first, once; then every page is written in each language.
  const regions = await hierarchy(RAW, 'build-seo');
  const readMap = (f) => { try { return JSON.parse(readFileSync(join(ROOT, 'public/data/map', f), 'utf8')); } catch { return null; } };
  const facDoc = readMap('facilities.json'), popDoc = readMap('places.json');
  if (!facDoc || !popDoc) console.warn('build-seo: no map/facilities.json or map/places.json; place pages go without schools and amenities');
  if (!regions.length) console.warn('build-seo: directory pages are not prerendered');

  for (const loc of ALL) {
  LOC = loc;
  localize = (p) => R.withLocale(p, loc);
  // Components read the language from location, so set it before each render or translation.
  const at = (base) => setUrl(localize(base));
  const meta = (p) => { at(p); const m = pageMeta(p); return { title: fullTitle(m.title), description: m.description }; };
  const app = (path) => { at(path); return R.renderApp(); };

  // Home, with the site-level structured data.
  emit('/', { ...meta('/'), jsonld: [{
    '@type': 'WebSite', name: 'PlaceCheck', description: t(DEFAULT_DESCRIPTION), inLanguage: loc === 'en' ? 'en-PH' : loc, ...(SITE && { url: abs(localize('/')) }),
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: abs(`${localize('/')}?q={search_term_string}`) }, 'query-input': 'required name=search_term_string' },
  }] }, app('/'));

  // Text pages, rendered by the app itself.
  for (const p of ['/methodology/', '/sources/', '/ai/', '/yakap/', '/about/', '/privacy/', '/accessibility/']) emit(p, meta(p), app(p));
  emit('/data/', { ...meta('/data/'), jsonld: [{
    '@type': 'Dataset',
    name: 'Philippines 2020 census population by barangay (JSON)',
    description: 'Population, sex and broad age groups for every barangay in the Philippines from the PSA 2020 Census of Population and Housing, recoded to current PSGC codes and published as one JSON file per city or municipality.',
    license: 'https://creativecommons.org/licenses/by/4.0/',
    creator: { '@type': 'Organization', name: 'Philippine Statistics Authority' },
    isBasedOn: 'https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020',
    spatialCoverage: { '@type': 'Place', name: 'Philippines' },
    temporalCoverage: '2020',
    ...(SITE && { url: abs('/data/'), distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: abs('/data/pop2020/index.json') }] }),
  }] }, app('/data/'));

  // Directory.
  const facOf = (level, psgc, name, prov) => (facDoc && popDoc ? R.facilityView(facDoc, popDoc, level, psgc, name, prov) : undefined);
  const P = '/places/';
  const placesCrumb = { name: t('Places'), href: P };
  const totalOf = (m) => census[m.psgc]?.total;
  const munis = regions.flatMap((r) => r.children.flatMap((p) => p.children));
  emit(P, { ...meta(P), jsonld: [crumbsLd([placesCrumb])] }, regions.length ? (at(P), R.renderDirectory(regions, popDoc ?? undefined)) : app(P));

  for (const r of regions) {
    const rPath = `${P}${r.psgc}/`;
    const rMunis = r.children.flatMap((p) => p.children);
    const rPop = sum(rMunis.map(totalOf));
    at(rPath);
    const m = placeMeta(r.name);
    emit(rPath, { title: fullTitle(m.title), description: m.description, jsonld: [
      crumbsLd([placesCrumb, { name: r.name, href: rPath }]),
      { '@type': 'AdministrativeArea', name: r.name, identifier: `PSGC ${r.psgc}`, containedInPlace: { '@type': 'Country', name: 'Philippines' } },
    ] }, R.renderPlace({
      path: rPath, title: r.name, crumbs: [placesCrumb],
      lede: rPop
        ? t('{place} has {p} provinces and districts and {m} cities and municipalities, home to {pop} people in the 2020 census.', { place: r.name, p: r.children.length, m: fmt(rMunis.length), pop: fmt(rPop) })
        : t('{place} has {p} provinces and districts and {m} cities and municipalities.', { place: r.name, p: r.children.length, m: fmt(rMunis.length) }),
      facilities: facOf('region', r.psgc, r.name),
      listTitle: t('Provinces and districts'), rows: r.children.map((p) => ({ name: p.name, kind: p.kind, href: `${rPath}${p.psgc}/`, population: sum(p.children.map(totalOf)) || undefined })),
    }));

    for (const p of r.children) {
      const pPath = `${rPath}${p.psgc}/`;
      const pPop = sum(p.children.map(totalOf));
      at(pPath);
      const pm = placeMeta(p.name, r.name);
      emit(pPath, { title: fullTitle(pm.title), description: pm.description, jsonld: [
        crumbsLd([placesCrumb, { name: r.name, href: rPath }, { name: p.name, href: pPath }]),
        { '@type': 'AdministrativeArea', name: p.name, identifier: `PSGC ${p.psgc}`, containedInPlace: { '@type': 'AdministrativeArea', name: r.name } },
      ] }, R.renderPlace({
        path: pPath, title: p.name, crumbs: [placesCrumb, { name: r.name, href: rPath }],
        lede: pPop
          ? t('{place}: {n} cities and municipalities with {pop} people in the 2020 census.', { place: `${p.name}, ${r.name}`, n: p.children.length, pop: fmt(pPop) })
          : t('{place}: {n} cities and municipalities.', { place: `${p.name}, ${r.name}`, n: p.children.length }),
        facilities: facOf('province', p.psgc, p.name),
        listTitle: t('Cities and municipalities'),
        rows: p.children.map((c) => ({ name: c.name, kind: c.kind, href: `${pPath}${c.psgc}/`, zip: zipLabel(zipsOf(c.psgc)) || undefined, population: totalOf(c), barangays: census[c.psgc]?.barangays })),
      }));

      for (const c of p.children) {
        const cPath = `${pPath}${c.psgc}/`;
        const doc = cityDoc(c.psgc);
        const bgys = doc ? Object.values(doc.barangays).sort(byName) : [];
        at(cPath);
        const cm = placeMeta(c.name, p.name);
        const zips = zipsOf(c.psgc);
        const zipLine = !zips.length ? '' : zips.length === 1
          ? ` ${t('Its ZIP code is {zip}.', { zip: zips[0].zip })}`
          : ` ${t('It has {n} ZIP codes, {range}.', { n: zips.length, range: zipLabel(zips) })}`;
        const facts = !doc ? ''
          : doc.totals.medianAge != null
            ? ` ${t('In the 2020 census it had {pop} people in {n} barangays, with a median age of {age}.', { pop: fmt(doc.totals.total), n: bgys.length, age: doc.totals.medianAge })}`
            : ` ${t('In the 2020 census it had {pop} people in {n} barangays.', { pop: fmt(doc.totals.total), n: bgys.length })}`;
        emit(cPath, { title: fullTitle(cm.title), description: cm.description, jsonld: [
          crumbsLd([placesCrumb, { name: r.name, href: rPath }, { name: p.name, href: pPath }, { name: c.name, href: cPath }]),
          { '@type': 'AdministrativeArea', name: c.name, identifier: `PSGC ${c.psgc}`, containedInPlace: { '@type': 'AdministrativeArea', name: p.name },
            ...(zips.length && { address: { '@type': 'PostalAddress', addressLocality: c.name, addressRegion: p.name, addressCountry: 'PH', postalCode: zips.find((z) => !z.area)?.zip ?? zips[0].zip } }),
            ...(doc && { additionalProperty: { '@type': 'PropertyValue', name: 'Population (2020 census)', value: doc.totals.total } }) },
        ] }, R.renderPlace({
          path: cPath, title: c.name, crumbs: [placesCrumb, { name: r.name, href: rPath }, { name: p.name, href: pPath }],
          lede: `${IN_KIND[c.kind] ? t(IN_KIND[c.kind], { place: `${p.name}, ${r.name}` }) : `${p.name}, ${r.name}.`}${facts}${zipLine} ${t('Open the page for an area report on any barangay: schools, transport and amenities nearby, and flood and landslide hazard.')}`,
          facilities: facOf('municity', c.psgc, c.name, { psgc: p.psgc, name: p.name }),
          zips: zips.length > 1 ? zips : undefined,
          listTitle: t('Barangays'), rows: bgys.map((b) => ({ name: b.name, population: b.total })),
        }));
      }
    }
  }
  } // each language

  // 404: served by most static hosts for unknown paths; the app still boots and routes from there.
  LOC = 'en'; localize = (p) => p;
  setUrl('/404/');
  emit('/404/', { title: fullTitle('Page not found'), description: DEFAULT_DESCRIPTION, noindex: true }, R.renderApp(), { file: '404.html' });
} catch (e) {
  failed = true;
  console.error(`build-seo: ${e.stack ?? e.message}`);
} finally {
  await vite.close();
}
if (failed) process.exit(1);

// ---- sitemap, robots, llms.txt ------------------------------------------------------------------

if (SITE) {
  const urls = pages.map((p) => `  <url><loc>${esc(abs(p))}</loc><lastmod>${today}</lastmod></url>`).join('\n');
  writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
}

// Search and AI crawlers are welcome: the point is for this data to be found and cited.
writeFileSync(join(DIST, 'robots.txt'), [
  'User-agent: *',
  'Allow: /',
  '',
  ...(SITE ? [`Sitemap: ${abs('/sitemap.xml')}`] : []),
  '',
].join('\n'));

writeFileSync(join(DIST, 'llms.txt'), `# PlaceCheck

> Area reports for any address in the Philippines, from open data: nearby schools, transport and amenities (OpenStreetMap), barangay population from the 2020 census and city poverty estimates (PSA), home prices (BSP), flood, landslide and storm surge hazard (Project NOAH), and regional crime context (PNP via CrimeWatch). Every figure names its source and the level it is published at.

PlaceCheck is an independent, open-source civic-tech project. It is not a government website. Figures describe areas, not people. Crime data is only published down to the region, so PlaceCheck does not estimate it for smaller areas.

## Pages

- [Places directory](${abs('/places/')}): every region, province, city and municipality by PSGC code, with 2020 census population. URLs nest as /places/{region}/{province}/{city}/ using 10-digit PSGC codes.
- [Area report](${abs('/?q=Poblacion%2C%20Davao%20City')}): any address or coordinates, e.g. ${abs('/?lat=10.3157&lon=123.8854')}
- [Methodology](${abs('/methodology/')}): how each figure is made and its limits
- [Data sources](${abs('/sources/')}): every dataset, its publisher and coverage
- [Use with AI assistants](${abs('/ai/')}): connect an MCP client to PlaceCheck
- [PhilHealth YAKAP clinics](${abs('/yakap/')}): what YAKAP covers and how to sign up with a clinic, step by step
- [About](${abs('/about/')})

## Open data

- [Open data](${abs('/data/')}): downloads and paths, CC BY 4.0 (credit the PSA as source and PlaceCheck for the conversion)
- ${abs('/data/pop2020/index.json')}: population, median age and barangay count per city and municipality, keyed by PSGC
- ${abs('/data/pop2020/{municityPsgc}.json')}: every barangay in one city or municipality, with sex and age groups
- ${abs('/data/manifest.json')}: provenance for each hosted file (source URL, retrieval time, SHA-256)
${process.env.PLACECHECK_MCP ? `
## MCP server

- ${abs('/mcp')} ([how to connect](${abs('/ai/')})): Model Context Protocol server (Streamable HTTP, no sign-in) with tools to geocode an address, get an area report for a point, search places by name, and profile any region, province, city, municipality or barangay by PSGC code
` : ''}`);

console.log(`build-seo: ${pages.length} pages prerendered in ${ALL.length} languages${SITE ? `, sitemap.xml with ${pages.length} URLs` : ''}; robots.txt, llms.txt and 404.html written`);
