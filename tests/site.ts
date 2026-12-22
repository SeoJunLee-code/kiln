// A built folder opened in the browser, as the tests do it: a plain static host for it, and a page
// that says why when the player in it does not start.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import type { Browser, OpenOptions, Page } from '../src/chrome.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
export type Site = { url: string; files: NonNullable<OpenOptions['serve']>; close: () => void };

/** What a URL gives: the file's name, for its type, and its bytes. Undefined, or a throw, is a 404. */
export type SiteAnswer = (url: string) => { path: string; body: string | Buffer } | undefined;

/** A server for `answer`, and the same answers for a page that takes its files over DevTools (`openSite`). */
export async function listen(answer: SiteAnswer, headers: Record<string, string> = {}): Promise<Site> {
  const reply = (url: string): { status: number; headers: Record<string, string>; body: Buffer } => {
    try {
      const got = answer(url);
      if (got) return { status: 200, headers: { 'content-type': TYPES[extname(got.path)] ?? 'application/octet-stream', ...headers }, body: Buffer.from(got.body) };
    } catch { /* no such file */ }
    return { status: 404, headers: {}, body: Buffer.alloc(0) };
  };
  const server = createServer((req, res) => { const a = reply(req.url!); res.writeHead(a.status, a.headers); res.end(a.body); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url: `${origin}/`, files: { prefix: `${origin}/`, answer: (url) => Promise.resolve(reply(url)) }, close: () => { server.close(); server.closeAllConnections(); } };
}

/** The folder `out` at http://127.0.0.1:PORT/site/, cross-origin isolated if asked. */
export async function host(out: string, isolated = false, headers: Record<string, string> = {}): Promise<Site> {
  const site = await listen((url) => {
    const path = decodeURIComponent(new URL(url, 'http://x').pathname).replace(/^\/site\//, '').replace(/\.\./g, '') || 'index.html';
    return { path, body: readFileSync(join(out, path)) };
  }, { ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}), ...headers });
  return { ...site, url: `${site.url}site/` };
}

/** What a page asked for and how each request ended, kept from its first one. */
export class Requests {
  private seen = new Map<string, { url: string; at: number; end?: number; how?: string }>();
  private began = performance.now();
  readonly network = (method: string, p: any): void => {
    const now = Math.round(performance.now() - this.began), r = this.seen.get(p.requestId);
    if (method === 'Network.requestWillBeSent') this.seen.set(p.requestId, { url: p.request.url, at: now });
    else if (r && method === 'Network.responseReceived') r.how = String(p.response.status);
    else if (r && method === 'Network.loadingFinished') r.end = now;
    else if (r && method === 'Network.loadingFailed') { r.end = now; r.how = r.how ? `${r.how}, ${p.errorText}` : p.errorText; }
  };
  /** The ones that failed, have no answer yet, or got anything but 200. */
  bad(): string[] { return [...this.seen.values()].filter((r) => r.end === undefined || r.how !== '200').map((r) => `${r.url} asked at ${r.at}ms ${r.end === undefined ? `no end (${r.how ?? 'no answer'})` : `${r.how} at ${r.end}ms`}`); }
  get count(): number { return this.seen.size; }
}

/** Wait until the player in `page` runs, `wait` seconds at most, and otherwise fail with what the page was waiting for. */
export async function started(page: Page, requests: Requests, wait = 10): Promise<void> {
  const got = await page.eval<{ ok: boolean; [k: string]: unknown }>(`(async () => {
    const began = performance.now(); let frames = 0, on = true; const tick = () => { frames++; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    for (let i = 0; i < ${wait * 50} && !window.kiln; i++) await new Promise((r) => setTimeout(r, 20));
    on = false;
    if (window.kiln) return { ok: true };
    const files = performance.getEntriesByType('resource').map((e) => [e.name.replace(location.origin, ''), Math.round(e.startTime), Math.round(e.responseEnd)]);
    return { ok: false, waited: Math.round(performance.now() - began), frames, readyState: document.readyState, visibility: document.visibilityState, isolated: crossOriginIsolated,
      says: document.getElementById('error')?.textContent ?? 'no #error', files: files.length, last: files.sort((a, b) => a[2] - b[2]).slice(-4) };
  })()`);
  if (got.ok) return;
  const { ok, ...page_ } = got;
  throw new Error(`the player did not start: ${JSON.stringify(page_)}; page errors: ${JSON.stringify(page.errors())}; requests ${requests.count}, not well: ${JSON.stringify(requests.bad())}`);
}

/** The page at `site.url + query` with its player running. `tcp`: its files over the network, not over DevTools. */
export async function openSite(browser: Browser, site: Site, query: string, size: { width: number; height: number }, options: OpenOptions & { tcp?: boolean; wait?: number } = {}): Promise<Page> {
  const requests = new Requests(), { tcp, wait, ...rest } = options;
  // A game's page that loses a file opens itself once more (web/index.html). Here a lost file is to be seen, not mended:
  // the mark that says it has done so is there from the start.
  const init = `try { sessionStorage.setItem('kiln again', '1'); } catch {}\n${rest.init ?? ''}`;
  const page = await browser.open(`${site.url}${query}`, size, { ...rest, init, network: requests.network, ...(tcp ? {} : { serve: site.files }) });
  await started(page, requests, wait);
  return page;
}
