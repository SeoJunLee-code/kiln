// The page that measures 10,000 bodies on the phone that opens it (scripts/phone.ts, /phone/ on the Kiln site), here with few bodies: served as
// GitHub Pages does, in a folder and with no headers, it isolates itself, measures both scenes by itself, each in its own load, and
// says so in words; the states are the headless ones. What stops a phone (its memory) is said too.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser, url = '', dir = '', wrote = '', stop = (): void => {};
const asked: string[] = [];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'kiln-phone-test-'));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/phone.ts', import.meta.url)), dir, '--bodies', '200', '--ticks', '40'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  wrote = r.stdout;
  if (skip) return;
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    asked.push(`${req.method} ${path}`);
    const file = join(dir, path.replace('/kiln/phone/', '/').replace(/\/$/, '/index.html'));
    if (!path.startsWith('/kiln/phone/') || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain' }).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/kiln/phone/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await launch({ args: GPU_SWITCHES });
});
after(async () => { if (!skip) { await browser.close(); stop(); } rmSync(dir, { recursive: true, force: true }); });

/** Opens the page and waits for its result; `init` runs before the page's own scripts in every load. */
async function result(init?: string): Promise<string> {
  const page = await browser.open(url, { width: 390, height: 844 }, { init });
  try {
    for (let i = 0; i < 1200; i++) {
      // (Between two loads there is no page to ask.)
      const text = await page.eval<string>(`document.title === '다 쟀습니다' ? document.getElementById('out').textContent : ''`).catch(() => '');
      if (text) { assert.equal(await page.eval(`document.documentElement.scrollWidth <= innerWidth`), true, 'nothing wider than a phone'); return text; }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no result in 60 s: ${await page.eval('document.body.innerText').catch((e) => String(e))} ${page.errors().join('\n')}`);
  } finally { await page.close(); }
}

test('phone page: opened once, it measures 2D and 3D by itself and ends where a headless run does', { skip }, async () => {
  asked.length = 0;
  const text = await result(), ends = [...wrote.matchAll(/ends in (\w+)/g)].map((m) => m[1]);
  assert.equal(ends.length, 2);
  for (const h of ends) assert.ok(text.includes(`끝 상태: ${h} (컴퓨터와 같음)`), text);
  // The service worker made it isolated: both had their threads though the host sent no headers.
  const cores = availableParallelism();
  for (const [d, backend, n] of [['2D', 'box2d', cores], ['3D', 'box3d', Math.max(1, cores - 1)]] as const) assert.match(text, new RegExp(`${d}, 강체 200개 \\(${backend}, ${Math.min(4, n)}스레드(까지)?\\)`));
  assert.equal(text.match(/가장 느린 틱: [\d.]+ ms/g)?.length, 2);
  assert.equal(text.match(/몸체 만들기\(1틱째\): [\d.]+ ms/g)?.length, 2);
  assert.ok(!text.includes('주의:'), text);
  // It read its own folder and sent nothing.
  assert.deepEqual(asked.filter((a) => !a.startsWith('GET /kiln/phone/') && a !== 'GET /favicon.ico'), []);
});

test('phone page: a scene the browser ended, and one there is no memory for, are said so', { skip }, async () => {
  const cut = await result(`if (!sessionStorage.getItem('phone')) sessionStorage.setItem('phone', JSON.stringify({ running: 'pile3d', done: { pile2d: '■ 2D: before' } }));`);
  assert.match(cut, /■ 2D: before/);
  assert.match(cut, /3D: 재는 도중에 페이지가 꺼졌습니다\. 메모리가 모자랐거나/);
  const none = await result(`{ const no = () => { throw new RangeError('WebAssembly.Memory(): could not allocate memory'); }; WebAssembly.Memory = function () { no(); }; WebAssembly.instantiate = WebAssembly.instantiateStreaming = async () => no(); }`);
  assert.equal(none.match(/재지 못했습니다\. 메모리가 모자랍니다/g)?.length, 2, none);
});
