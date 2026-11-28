// Element tree -> PNG: satori lays out and draws SVG, resvg (WebAssembly) rasterises it.
import satori from 'satori';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { OG_H, OG_W } from './card';

export type Assets = { fonts: { name: string; data: ArrayBuffer | Buffer; weight: 400 | 500 | 700; style: 'normal' | 'italic' }[]; wasm: ArrayBuffer | Buffer };

let ready: Promise<void> | null = null;

export async function renderPng(el: unknown, a: Assets): Promise<Uint8Array> {
  ready ??= initWasm(a.wasm);
  await ready;
  const svg = await satori(el as Parameters<typeof satori>[0], { width: OG_W, height: OG_H, fonts: a.fonts });
  // Drawn at twice the size so text and the logo stay sharp on high-density screens.
  return new Resvg(svg, { fitTo: { mode: 'width', value: OG_W * 2 } }).render().asPng();
}
