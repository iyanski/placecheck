// Vercel function entry (bundled by scripts/build-vercel.mjs into .vercel/output/functions/og.func).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleOg } from './handler';
import { loadOg } from './load';

const og = loadOg(__dirname);

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleOg(req, res, og);
}
