// Reads what the share images need from a folder laid out like the function bundle:
//   data/ (public/data), shapes.json (scripts/lib/ogshapes.mjs), fonts/*.woff, logo-white.svg, resvg.wasm
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { OgData } from './card';
import type { Assets } from './render';

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

export function loadOg(dir: string): { data: OgData; assets: Assets } {
  const fac = join(dir, 'data/map/facilities.json');
  const data: OgData = {
    regions: json(join(dir, 'data/places/index.json')).regions,
    pop: json(join(dir, 'data/map/places.json')),
    fac: existsSync(fac) ? json(fac) : null,
    shapes: json(join(dir, 'shapes.json')),
    logo: readFileSync(join(dir, 'logo-white.svg'), 'utf8'),
  };
  const font = (file: string, name: string, weight: 400 | 500 | 700, style: 'normal' | 'italic' = 'normal') => ({ name, data: readFileSync(join(dir, 'fonts', file)), weight, style });
  const assets: Assets = {
    wasm: readFileSync(join(dir, 'resvg.wasm')),
    fonts: [
      font('figtree-latin-700-normal.woff', 'Figtree', 700),
      font('inter-latin-400-normal.woff', 'Inter', 400),
      font('inter-latin-400-italic.woff', 'Inter', 400, 'italic'),
      font('jetbrains-mono-latin-500-normal.woff', 'JetBrains Mono', 500),
    ],
  };
  return { data, assets };
}
