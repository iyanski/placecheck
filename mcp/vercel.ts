// Vercel function entry (bundled by scripts/build-vercel.mjs into .vercel/output/functions/mcp.func).
// The hosted JSON is copied next to the bundle, so the function reads it from disk.
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { serveDataFrom } from './data';
import { handleMcp } from './http';

serveDataFrom(join(__dirname, 'data'));

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleMcp(req, res);
}
