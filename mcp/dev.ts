// Local Streamable HTTP server: npm run mcp:dev, then point an MCP client at http://localhost:8787/mcp
import { createServer } from 'node:http';
import { serveDataFrom } from './data';
import { handleMcp } from './http';

serveDataFrom(process.env.PLACECHECK_DATA_DIR ?? 'public/data');
const port = Number(process.env.PORT ?? 8787);

createServer((req, res) => {
  if (new URL(req.url ?? '/', 'http://x').pathname.replace(/\/+$/, '') === '/mcp') return void handleMcp(req, res);
  res.writeHead(404, { 'content-type': 'text/plain' }).end('PlaceCheck MCP is at /mcp\n');
}).listen(port, () => console.log(`PlaceCheck MCP on http://localhost:${port}/mcp`));
