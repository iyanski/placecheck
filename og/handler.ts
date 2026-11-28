// /og/places/{region}[/{province}[/{city}]].png (and /og/home.png locally; on Vercel that one is a
// static file drawn at build time) -> a 1200x630 share image.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homeCard, placeCard, resolvePlace, type OgData } from './card';
import { renderPng, type Assets } from './render';

/** The page an image URL stands for: "home" or the PSGC codes of a place. */
export function parseOgPath(url: string): 'home' | string[] | null {
  const u = new URL(url, 'http://x');
  const p = (u.searchParams.get('p') ?? u.pathname.replace(/^\/og\//, '')).replace(/\.png$/, '').replace(/^\/+|\/+$/g, '');
  if (p === 'home' || p === '') return 'home';
  const parts = p.split('/');
  if (parts[0] !== 'places' || parts.length < 2 || parts.length > 4 || !parts.slice(1).every((c) => /^\d{10}$/.test(c))) return null;
  return parts.slice(1);
}

export async function handleOg(req: IncomingMessage, res: ServerResponse, og: { data: OgData; assets: Assets }) {
  const which = parseOgPath(req.url ?? '/');
  const chain = which && which !== 'home' ? resolvePlace(og.data.regions, which) : null;
  if (!which || (which !== 'home' && !chain)) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No such page');
    return;
  }
  try {
    const png = await renderPng(chain ? placeCard(og.data, chain) : homeCard(og.data), og.assets);
    res.writeHead(200, {
      'content-type': 'image/png',
      'content-length': png.byteLength,
      // Figures change a few times a year; social sites cache by URL anyway.
      'cache-control': 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400',
    }).end(Buffer.from(png));
  } catch (e) {
    console.error('og:', e);
    res.writeHead(500, { 'content-type': 'text/plain' }).end('Could not draw the image');
  }
}
