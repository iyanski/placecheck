#!/usr/bin/env node
// Vercel build: the static site plus the MCP server, written straight to Vercel's Build Output API
// (.vercel/output), which Vercel deploys as is.
//
//   npm run build:vercel
//
// Why not api/*.ts: Vercel compiles those file by file, and the shared code in src/lib uses
// extensionless ESM imports that Node can't resolve at runtime. Bundling with esbuild sidesteps that,
// and the same bundle can be run and tested locally before deploying.
//
// Output:
//   .vercel/output/static/              dist/ (site, prerendered pages, /data/)
//   .vercel/output/functions/mcp.func/  bundled MCP server + a copy of public/data it reads from disk
//   .vercel/output/functions/og.func/   share images (og:image) for the home page and every place page
//   .vercel/output/config.json          routes: /mcp and /og/* -> functions, then files, then 404.html
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { build } from 'esbuild';
import { OG_FILES, ogShapes } from './lib/ogshapes.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, '.vercel/output');
const FUNC = join(OUT, 'functions/mcp.func');
const skipSite = process.argv.includes('--mcp-only');

// SITE_URL falls back to build-seo's default (the production domain), not the *.vercel.app host.
// build-seo lists /mcp in llms.txt and points og:image at the /og function.
const env = { ...process.env, PLACECHECK_MCP: '1', PLACECHECK_OG: '1' };

if (!skipSite) {
  const r = spawnSync('npm', ['run', 'build'], { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(FUNC, { recursive: true });

if (!skipSite) cpSync(join(ROOT, 'dist'), join(OUT, 'static'), { recursive: true });
else mkdirSync(join(OUT, 'static'), { recursive: true });

await build({
  entryPoints: [join(ROOT, 'mcp/vercel.ts')],
  outfile: join(FUNC, 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  // The shared libraries read import.meta.env (Vite); give them what they expect.
  define: { 'import.meta.env': JSON.stringify({ BASE_URL: '/' }) },
  legalComments: 'linked',
  logLevel: 'warning',
});
// The repo is "type": "module"; mark the CommonJS bundle as such wherever it runs.
writeFileSync(join(FUNC, 'package.json'), '{ "type": "commonjs" }\n');
cpSync(join(ROOT, 'public/data'), join(FUNC, 'data'), { recursive: true });
if (!existsSync(join(FUNC, 'data/places/index.json'))) throw new Error('public/data/places/index.json is missing: run npm run data -- places');

const vcConfig = (memory, streaming = true) => JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'index.js',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  supportsResponseStreaming: streaming,
  maxDuration: 60,
  memory,
}, null, 2);

writeFileSync(join(FUNC, '.vc-config.json'), vcConfig(1024));

// Share images: satori + resvg (WebAssembly), with the fonts, logo, outlines and data next to the bundle.
const OG = join(OUT, 'functions/og.func');
mkdirSync(join(OG, 'fonts'), { recursive: true });
await build({
  entryPoints: [join(ROOT, 'og/vercel.ts')],
  outfile: join(OG, 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  define: { 'import.meta.env': JSON.stringify({ BASE_URL: '/' }) },
  legalComments: 'linked',
  logLevel: 'warning',
});
writeFileSync(join(OG, 'package.json'), '{ "type": "commonjs" }\n');
for (const f of OG_FILES.fonts) cpSync(join(ROOT, f), join(OG, 'fonts', basename(f)));
cpSync(join(ROOT, OG_FILES.wasm), join(OG, 'resvg.wasm'));
cpSync(join(ROOT, OG_FILES.logo), join(OG, 'logo-white.svg'));
mkdirSync(join(OG, 'data/map'), { recursive: true });
mkdirSync(join(OG, 'data/places'), { recursive: true });
for (const f of ['map/places.json', 'map/facilities.json', 'places/index.json']) if (existsSync(join(ROOT, 'public/data', f))) cpSync(join(ROOT, 'public/data', f), join(OG, 'data', f));
writeFileSync(join(OG, 'shapes.json'), JSON.stringify(await ogShapes(join(ROOT, 'data/raw'))));
// Buffered responses, so Vercel's CDN can keep them (the cards are small and never streamed).
writeFileSync(join(OG, '.vc-config.json'), vcConfig(1024, false));

// The home card is the same for every page that isn't a place, so draw it now and serve it as a
// static file: no cold start for the link most people share.
if (!skipSite) {
  const r = spawnSync('npx', ['tsx', 'og/preview.ts', 'home'], { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  mkdirSync(join(OUT, 'static/og'), { recursive: true });
  cpSync(join(ROOT, 'og-preview/home.png'), join(OUT, 'static/og/home.png'));
}

writeFileSync(join(OUT, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '^/data/(.*)$', headers: { 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' }, continue: true },
    { src: '^/mcp/?$', dest: '/mcp' },
    { src: '^/og/(places(?:/\\d{10}){1,3})\\.png$', dest: '/og?p=$1' },
    { handle: 'filesystem' },
    { handle: 'error' },
    { status: 404, src: '^/.*$', dest: '/404.html' },
  ],
}, null, 2));

console.log(`build-vercel: wrote ${OUT}${skipSite ? ' (MCP only)' : ''}`);
