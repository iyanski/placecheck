// Draws sample share images to og-preview/ (gitignored) without deploying:
//   npm run og:preview [-- /places/0700000000/0702200000/ ...]
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
// @ts-expect-error plain ESM build helper without types
import { OG_FILES, ogShapes } from '../scripts/lib/ogshapes.mjs';
import { homeCard, placeCard, resolvePlace } from './card';
import { parseOgPath } from './handler';
import { loadOg } from './load';
import { renderPng } from './render';

const ROOT = join(import.meta.dirname, '..');
const DIR = join(ROOT, 'node_modules/.tmp/og');
mkdirSync(join(DIR, 'fonts'), { recursive: true });
for (const f of OG_FILES.fonts) cpSync(join(ROOT, f), join(DIR, 'fonts', basename(f)));
cpSync(join(ROOT, OG_FILES.wasm), join(DIR, 'resvg.wasm'));
cpSync(join(ROOT, OG_FILES.logo), join(DIR, 'logo-white.svg'));
cpSync(join(ROOT, 'public/data'), join(DIR, 'data'), { recursive: true });
writeFileSync(join(DIR, 'shapes.json'), JSON.stringify(await ogShapes(join(ROOT, 'data/raw'))));

const { data, assets } = loadOg(DIR);
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['home', '/places/0700000000/', '/places/0700000000/0702200000/', '/places/0700000000/0702200000/0730600000/', '/places/1300000000/1307400000/1381200000/', '/places/0200000000/0200900000/0200905000/'];
const OUT = join(ROOT, 'og-preview');
mkdirSync(OUT, { recursive: true });
for (const page of pages) {
  const which = parseOgPath(page === 'home' ? '/og/home.png' : `/og${page.replace(/\/$/, '')}.png`);
  const chain = which && which !== 'home' ? resolvePlace(data.regions, which) : null;
  if (!which || (which !== 'home' && !chain)) { console.warn(`og:preview: no page ${page}`); continue; }
  const t = Date.now();
  const png = await renderPng(chain ? placeCard(data, chain) : homeCard(data), assets);
  const file = join(OUT, `${page === 'home' ? 'home' : which === 'home' ? 'home' : (which as string[]).join('-')}.png`);
  writeFileSync(file, png);
  console.log(`${file} (${Math.round(png.byteLength / 1024)} KB, ${Date.now() - t} ms)`);
}
