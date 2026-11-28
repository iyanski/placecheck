// Serves the site's hosted JSON (public/data) from disk. The shared libraries ask for "/data/...", the
// same URLs the browser uses; on the server those resolve against a data folder instead of an origin.
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { HttpError, setLocalReader } from '../src/lib/http';
import { DATA_BASE } from '../src/lib/census';

export function serveDataFrom(dir: string) {
  const root = resolve(dir);
  setLocalReader(async (url) => {
    const path = decodeURIComponent(url.split('?')[0]);
    if (!path.startsWith(`${DATA_BASE}/`)) throw new HttpError(404, path);
    const file = resolve(root, path.slice(DATA_BASE.length + 1));
    if (!file.startsWith(root + sep)) throw new HttpError(404, path); // no ../ out of the data folder
    try {
      return await readFile(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, path);
      throw e;
    }
  });
}
