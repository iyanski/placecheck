// Streamable HTTP endpoint, stateless: every POST gets a fresh server and transport, so it runs on
// serverless functions with no session store. JSON responses rather than SSE streams, since no tool
// streams progress.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer, VERSION } from './server';

const MAX_BODY = 256 * 1024;

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id',
  'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
  'access-control-max-age': '86400',
};

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { ...CORS, 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

async function readBody(req: IncomingMessage): Promise<unknown> {
  // Some hosts (Vercel with helpers) have already parsed it.
  const pre = (req as IncomingMessage & { body?: unknown }).body;
  if (pre !== undefined) return typeof pre === 'string' || Buffer.isBuffer(pre) ? JSON.parse(String(pre)) : pre;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
  if (req.method === 'GET') {
    // No server-initiated stream in stateless mode. A plain browser visit gets a short description.
    if (String(req.headers.accept ?? '').includes('text/event-stream')) return send(res, 405, rpcError(-32000, 'Method not allowed: this server is stateless, POST JSON-RPC requests.'), { allow: 'POST, OPTIONS' });
    return send(res, 200, { name: 'placecheck', version: VERSION, transport: 'streamable-http', endpoint: 'POST this URL with MCP JSON-RPC', docs: 'https://placecheck.bettergov.ph/ai/', source: 'https://github.com/iyanski/placecheck#mcp-server' });
  }
  if (req.method !== 'POST') return send(res, 405, rpcError(-32000, 'Method not allowed'), { allow: 'GET, POST, OPTIONS' });

  let body: unknown;
  try {
    body = await readBody(req);
  } catch (e) {
    const status = (e as { status?: number }).status ?? 400;
    return send(res, status, rpcError(-32700, status === 413 ? 'Request body too large' : 'Parse error'));
  }

  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { void transport.close(); void server.close(); });
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    console.error('mcp: request failed', (e as Error).message);
    if (!res.headersSent) send(res, 500, rpcError(-32603, 'Internal error'));
  }
}
