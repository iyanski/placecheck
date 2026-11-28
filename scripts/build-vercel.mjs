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
//   .vercel/output/config.json          routes: /mcp -> function, then files, then 404.html
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, '.vercel/output');
const FUNC = join(OUT, 'functions/mcp.func');
const skipSite = process.argv.includes('--mcp-only');

// Canonical links and the sitemap need the public origin. On Vercel, default to the production domain.
const env = { ...process.env, PLACECHECK_MCP: '1' }; // build-seo lists /mcp in llms.txt
if (!env.SITE_URL && env.VERCEL_PROJECT_PRODUCTION_URL) env.SITE_URL = `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;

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

writeFileSync(join(FUNC, '.vc-config.json'), JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'index.js',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 60,
  memory: 1024,
}, null, 2));

writeFileSync(join(OUT, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '^/data/(.*)$', headers: { 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' }, continue: true },
    { src: '^/mcp/?$', dest: '/mcp' },
    { handle: 'filesystem' },
    { handle: 'error' },
    { status: 404, src: '^/.*$', dest: '/404.html' },
  ],
}, null, 2));

console.log(`build-vercel: wrote ${OUT}${skipSite ? ' (MCP only)' : ''}`);
