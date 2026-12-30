// Page metadata: title, description, canonical, Open Graph and Twitter cards.
//
// The same table drives two things: useMeta() keeps <head> right as the app navigates, and
// scripts/build-seo.mjs writes a real HTML file per route at build time, so crawlers, AI answer
// engines and link previews (which mostly don't run JavaScript) see the same metadata and content.
import { useEffect } from 'react';
import { t } from '../i18n';

export const SITE_NAME = 'PlaceCheck';
export const SITE_TAGLINE = 'Area reports for any address in the Philippines';
export const DEFAULT_DESCRIPTION =
  'Schools, transport, shops and health care nearby, plus population, poverty, flood and landslide risk and crime context, for any address in the Philippines. Every figure names its open-data source.';

export type Meta = { title: string; description: string; noindex?: boolean };

/** Fixed pages. Titles here are the page's own name; useMeta adds " · PlaceCheck". */
export const PAGE_META: Record<string, Meta> = {
  '/': { title: 'PlaceCheck · Area reports for any address in the Philippines', description: DEFAULT_DESCRIPTION },
  '/zonal/': { title: 'Zonal values map', description: 'BIR zonal values for land across the Philippines on one map, from provinces down to barangays and streets, shaded green to red by the average value per square metre. Every figure links to its BIR schedule.' },
  '/places/': { title: 'Places directory', description: 'Every region, province, city, municipality and barangay in the Philippines, by PSGC code, with 2020 census population. Pick a barangay for its area report.' },
  '/methodology/': { title: 'Methodology', description: 'How PlaceCheck turns an address into an area report: hazard lookups, census joins, nearby places, the noise estimate, and the limits of each.' },
  '/sources/': { title: 'Data sources', description: 'Every dataset behind PlaceCheck (Project NOAH, PSA census, PSGC, OpenStreetMap, CrimeWatch), who publishes it and the level it is published at.' },
  '/data/': { title: 'Open data', description: 'Download the 2020 census by barangay and PSA poverty incidence for every Philippine city and municipality as static JSON. No key, no rate limit.' },
  '/ai/': { title: 'Use with AI assistants', description: 'Connect Claude, ChatGPT or any MCP client to PlaceCheck and ask about schools, transport, flood risk, poverty and crime for any Philippine address. Free, no key.' },
  '/yakap/': { title: 'PhilHealth YAKAP clinics', description: 'What PhilHealth’s YAKAP primary care benefit covers, what it costs, and how to sign up with an accredited YAKAP clinic, step by step.' },
  '/about/': { title: 'About PlaceCheck', description: 'PlaceCheck is an independent, open-source civic-tech project that puts the open data for any Philippine address on one page.' },
  '/privacy/': { title: 'Privacy', description: 'PlaceCheck has no accounts, and counts visits with Google Analytics only if you agree. What leaves your browser when you look up an address, and who receives it.' },
  '/accessibility/': { title: 'Accessibility', description: 'PlaceCheck aims to meet WCAG 2.2 level AA. What we test, known issues, and how to report a problem.' },
};

export const fullTitle = (s: string) => (s.includes(SITE_NAME) ? s : `${s} · ${SITE_NAME}`);

function setMeta(attr: 'name' | 'property', key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.append(el); }
  el.content = value;
}

/** A fixed page's title and description in the current language. */
export const pageMeta = (path: string): Meta => {
  const m = PAGE_META[path];
  return { ...m, title: t(m.title), description: t(m.description) };
};

/** Keeps <head> in step with the current page after client-side navigation. */
export function useMeta(meta: Meta | null) {
  const title = meta && fullTitle(meta.title), description = meta?.description, noindex = meta?.noindex;
  useEffect(() => {
    if (!title || !description) return;
    const url = location.origin + location.pathname + location.search;
    document.title = title;
    setMeta('name', 'description', description);
    setMeta('name', 'robots', noindex ? 'noindex, follow' : 'index, follow');
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:url', url);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    let canon = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canon) { canon = document.createElement('link'); canon.rel = 'canonical'; document.head.append(canon); }
    canon.href = url;
  }, [title, description, noindex]);
}

/** Region, province or city directory page. `within` is the parent area's name, if any. */
export const placeMeta = (name: string, within?: string): Meta => ({
  title: within ? `${name}, ${within}` : name,
  description: t('{place}: schools, transport and amenities in an area report for every barangay, with 2020 census population, poverty incidence, flood and landslide hazard and regional crime context.', { place: within ? `${name}, ${within}` : name }),
});

/** Area report for a point. */
export const reportMeta = (label: string): Meta => ({
  title: t('{place} area report', { place: label.split(',')[0] }),
  description: t('Schools, transport and amenities near {place}, with population, flood, landslide and storm surge hazard, from open data.', { place: /philippines/i.test(label) ? label : `${label}, Philippines` }),
});
