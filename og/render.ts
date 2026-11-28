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
  // 1200x630, the size Facebook, X and LinkedIn ask for: about half the bytes and time of 2x.
  return new Resvg(svg, { fitTo: { mode: 'width', value: OG_W } }).render().asPng();
}
