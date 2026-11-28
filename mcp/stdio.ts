// Local stdio server for desktop MCP clients: npm run mcp:stdio (run from the repo root).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { serveDataFrom } from './data';
import { createServer } from './server';

serveDataFrom(process.env.PLACECHECK_DATA_DIR ?? new URL('../public/data', import.meta.url).pathname);
await createServer().connect(new StdioServerTransport());
