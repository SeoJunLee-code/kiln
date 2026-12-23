// A built page asks at once for all that its start scene needs (src/build.ts `ahead`), and for nothing else: each game is
// built with and without that script, and what the server was asked for by the page without it is held against the list.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { sharePlayer } from '../src/share.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const temp = mkdtempSync(join(tmpdir(), 'kiln-ahead-'));
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { await browser?.close(); rmSync(temp, { recursive: true, force: true, maxRetries: 5 }); });

/** Open a built folder at tick 0: the files the server was asked for, those the page listed ahead, and the state at tick 60. */
async function opened(dir: string, isolated: boolean, query = ''): Promise<{ files: string[]; listed: string[]; hash: string; errors: string[] }> {
  const files = new Set<string>();
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url!, 'http://x').pathname).slice(1) || 'index.html';
    try {
      const data = readFileSync(join(dir, path));
      files.add(path);
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}) }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const page = await browser.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/?paused&offscreen${query}`, { width: 640, height: 400 });
  try {
    for (let i = 0; i < 400 && !await page.eval<boolean>('!!window.kiln').catch(() => false); i++) await new Promise((r) => setTimeout(r, 50));
    const hash = await page.eval<string>('(async () => { const h = kiln.runTo(60); await kiln.shot(); return h; })()');
    const listed = await page.eval<string[]>(`[...document.querySelectorAll('link[rel=modulepreload], link[rel=preload]')].map((l) => l.href.slice(location.origin.length + 1))`);
    return { files: [...files], listed, hash, errors: page.errors() };
  } finally { await page.close(); server.closeAllConnections(); server.close(); }
}

const roll = readFileSync(root('examples/roll3d.kiln'), 'utf8').replace('physics=rapier', 'physics=box3d');
const GAMES: { name: string; files: Record<string, string>; isolated?: boolean; wasm?: string }[] = [
  { name: '2D, a script', files: { 'a.kiln': readFileSync(root('examples/patrol.kiln'), 'utf8'), 'patrol.ts': readFileSync(root('examples/patrol.ts'), 'utf8') } },
  { name: '3D on Box3D', files: { 'a.kiln': roll }, wasm: 'kbox3d' },
  { name: '2D on Box2D', files: { 'a.kiln': readFileSync(root('bench/physbench/swap2d/push.kiln'), 'utf8') }, wasm: 'kbox2d-compat' },
  { name: '2D on Box2D, an isolated page', files: { 'a.kiln': readFileSync(root('bench/physbench/swap2d/push.kiln'), 'utf8') }, isolated: true, wasm: 'kbox2d.wasm' },
];
for (const [i, g] of GAMES.entries()) test(`ahead: ${g.name}: the page lists what it needs, and nothing it does not`, { skip }, async () => {
  const src = join(temp, `src${i}`);
  mkdirSync(src);
  for (const [f, text] of Object.entries(g.files)) writeFileSync(join(src, f), text);
  build(join(src, 'a.kiln'), join(temp, `with${i}`));
  build(join(src, 'a.kiln'), join(temp, `without${i}`), { ahead: false });
  const quick = await opened(join(temp, `with${i}`), !!g.isolated), plain = await opened(join(temp, `without${i}`), !!g.isolated);
  assert.deepEqual([quick.errors, plain.errors, plain.listed], [[], [], []]);
  assert.equal(quick.hash, plain.hash);
  assert.deepEqual(quick.listed.filter((f) => !plain.files.includes(f)), [], 'asked for and not needed');
  assert.deepEqual(plain.files.filter((f) => f !== 'index.html' && !quick.listed.includes(f)), [], 'needed and not asked for');
  if (g.wasm) assert.ok(quick.listed.some((f) => f.includes(g.wasm!)), quick.listed.join(' '));
});

test('ahead: a page opened on another scene asks for no scene ahead, and the page of links only engine files', { skip }, async () => {
  const src = join(temp, 'two'), out = join(temp, 'two-out');
  mkdirSync(src);
  for (const f of ['a.kiln', 'b.kiln']) cpSync(root('examples/maze.kiln'), join(src, f));
  build(join(src, 'a.kiln'), out);
  const other = await opened(out, false, '&scene=b.kiln');
  assert.ok(!other.files.includes('game/a.kiln') && other.files.includes('game/b.kiln') && !other.listed.some((f) => /^game\/|\.json$/.test(f)), other.files.join(' '));
  assert.deepEqual(other.errors, []);
  sharePlayer(join(temp, 'share'));
  // The empty game it is built from is not a link's: what is asked for early there is the engine (src/share.ts), before a game is known.
  const [page, frame] = ['index.html', 'frame.html'].map((f) => readFileSync(join(temp, 'share', f), 'utf8')), lists = [...frame.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(!page.includes('modulepreload'));
  assert.ok(lists.length > 10 && lists.every((f) => /^engine\/(web|src)\/\w+\.js$/.test(f)), lists.join(' '));
  assert.ok(!frame.includes('none.kiln'));
});
