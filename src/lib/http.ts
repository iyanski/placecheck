// Fetch helpers with an in-memory cache keyed by URL. Shared data (boundary files, CrimeWatch tables)
// is fetched once per session no matter how many reports are opened.
const cache = new Map<string, Promise<unknown>>();

export class HttpError extends Error {
  status: number;
  url: string;
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

export async function getText(url: string, init?: RequestInit, timeoutMs = 30000): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    if (!r.ok) throw new HttpError(r.status, url);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

export function cachedJson<T>(url: string): Promise<T> {
  return cached(url, async () => JSON.parse(await getText(url)) as T);
}

export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    cache.set(key, p);
    p.catch(() => cache.delete(key)); // don't cache failures
  }
  return p;
}
