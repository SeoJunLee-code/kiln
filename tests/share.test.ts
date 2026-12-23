// `kiln share`: a whole game in a link's # part. What comes out of a link is a stranger's, so the reader refuses
// anything that is not whole and well formed; and in a real browser the page runs the game to the same state as a
// headless run, in a frame that reaches neither the site's storage nor the page around it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser, Page } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { fits, gameFiles, shareCommand, shareLink, sharePlayer } from '../src/share.ts';
import { LONGEST, MOST_BYTES, fragment, layout, nameOk, unpack } from '../web/link.ts';

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-share-test-'));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  return dir;
};
const text = (s: string): Uint8Array => new TextEncoder().encode(s);
/** A link's # part holding a head and bytes as given, proper or not. */
const forged = (head: unknown, body = ''): string => fragment(deflateSync(Buffer.from(`${JSON.stringify(head)}\n${body}`)));

test('share: a game goes into a link and comes out the same, with what it names and nothing else', async () => {
  const l = shareLink(ex('patrol.kiln'));
  assert.equal(l.why, undefined);
  assert.match(l.url, /^https:\/\/[\w.-]+\/kiln\/play\/#1\.[\w-]+\.k$/);
  const g = await unpack(new URL(l.url).hash);
  assert.deepEqual([...g.files.keys()], ['patrol.js', 'patrol.kiln']);
  assert.equal(g.scene, 'patrol.kiln');
  assert.equal(Buffer.from(g.files.get('patrol.kiln')!).toString(), readFileSync(ex('patrol.kiln'), 'utf8'));
  assert.deepEqual(g.flags, l.packed.flags);
  assert.equal(shareLink(ex('patrol.kiln')).url, l.url, 'the same game is the same link');
  assert.deepEqual(gameFiles(ex('title.kiln')).files.sort(), ['coin.wav', 'door.wav', 'level1.kiln', 'level2.kiln', 'title.kiln', 'tune.wav']);
});

test('share: a link that is cut, changed or made up is refused, in words', async () => {
  const good = new URL(shareLink(ex('maze.kiln')).url).hash;
  await assert.rejects(unpack(''), /no game in this link/);
  await assert.rejects(unpack('#top'), /not a Kiln game link/);
  await assert.rejects(unpack('#2.abc.k'), /newer Kiln/);
  await assert.rejects(unpack(good.slice(0, -40)), /cut off/);
  await assert.rejects(unpack(good.slice(0, 60) + good.slice(61)), /damaged/);
  await assert.rejects(unpack('#1.!!.k'), /damaged/);
  const file = (n: string, bytes = 1): [string, number] => [n, bytes];
  for (const [head, body] of [
    [null], [{}], [{ scene: 'a.kiln', on: [], files: [] }],
    [{ scene: 'a.kiln', on: [], files: [file('../a.kiln')] }, 'x'], [{ scene: 'a.kiln', on: [], files: [file('a.html')] }, 'x'],
    [{ scene: 'a.kiln', on: [], files: [file('a.kiln', 9)] }, 'x'], [{ scene: 'a.kiln', on: [], files: [file('a.kiln')] }, 'xy'],
    [{ scene: 'a.kiln', on: [], files: [file('a.kiln'), file('a.kiln')] }, 'xy'], [{ scene: 'b.kiln', on: [], files: [file('a.kiln')] }, 'x'],
    [{ scene: 'a.kiln', on: [], files: [file('a.kiln', -1)] }], [{ scene: 'a.js', on: [], files: [file('a.js')] }, 'x'],
  ] as [unknown, string?][]) await assert.rejects(unpack(forged(head, body)), /does not hold a proper game/, JSON.stringify(head));
  // 40 MB of zeros is a link of some 50,000 characters: it is refused before it is all in memory.
  await assert.rejects(unpack(fragment(deflateSync(Buffer.alloc(MOST_BYTES * 10)))), /more than a link may hold/);
  for (const n of ['a.kiln', 'textures/wood 1.png', 'm.glb.lod']) assert.ok(nameOk(n), n);
  for (const n of ['/a.kiln', '.env', 'a/../b.png', 'a\\b.png', 'http://x/a.png', 'a.ts', '', 3, null]) assert.ok(!nameOk(n), String(n));
});

test('share: the command prints a link, or for a big game a folder and how to publish it', () => {
  const small = shareCommand([ex('patrol.kiln')]);
  assert.equal(small.code, 0);
  assert.match(small.text, /^https:\/\/\S+\.k$/m);
  assert.match(small.text, /^ok share link chars=\d+ of 32000 files=2 .*Discord 2000/m);
  const out = join(mkdtempSync(join(tmpdir(), 'kiln-share-test-')), 'web');
  const big = shareCommand([ex('boulders3d.kiln'), '--out', out]);
  assert.equal(big.code, 0);
  assert.match(big.text, /GitHub Pages[^]*itch\.io[^]*ok share folder files=\d+/);
  assert.ok(readdirSync(out).includes('index.html'));
  assert.match(shareLink(ex('boulders3d.kiln')).why!, /over 32000/);
  // A folder that is somebody's is left alone; an earlier build is written over.
  const theirs = folder({ 'thesis.txt': 'x' });
  assert.match(shareCommand([ex('maze.kiln'), '--out', theirs]).text, /^E K004/);
  assert.deepEqual(readdirSync(theirs), ['thesis.txt']);
  assert.equal(shareCommand([ex('maze.kiln'), '--out', out]).code, 0);
  assert.equal(shareCommand([ex('maze.kiln'), '--site', 'javascript:alert(1)']).code, 2);
  assert.match(shareLink(join(folder({ 'a.kiln': 'entity a\n  pos 0 0\n  box 1 1\n  sprite image=https://example.com/a.png\n' }), 'a.kiln')).why!, /another site/);
  // A name that is no game was taken for the folder one stands in, all of which was then built.
  const none = join(out, '..', 'none');
  assert.match(shareCommand(['no-such-game', '--out', none]).text, /^E K001/);
  assert.ok(!existsSync(none));
  assert.match(fits(2000), /any chat/);
  assert.doesNotMatch(fits(2001), /any chat/);
});

test('share: most examples fit in a link', () => {
  const rows = readdirSync(ex('')).filter((f) => f.endsWith('.kiln')).map((f) => shareLink(ex(f)));
  const link = rows.filter((l) => !l.why).length, chat = rows.filter((l) => l.length <= 2000).length;
  assert.ok(rows.every((l) => !l.why || l.length > LONGEST), 'length is the only thing that keeps an example out');
  // 2026-12-21: see docs/SHARE.md for the table.
  assert.ok(link / rows.length > 0.9 && chat / rows.length > 0.7, `${link} in a link, ${chat} in any chat, of ${rows.length}`);
});

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser, site: string, player: string, stop: () => void;
const reports: Record<string, any>[] = [], asked: string[] = [];
// Runs in the frame beside the game, as a script of the link would: plays to tick 60 and tries what it must not reach.
const PROBE = `<script>{
  const tries = {
    cookie: () => document.cookie, storage: () => localStorage.length, session: () => sessionStorage.length,
    parent: () => parent.document.title, top: () => { top.location.href = '/elsewhere'; },
  };
  const failed = [], send = (r) => fetch('report', { method: 'POST', body: JSON.stringify({ query: location.search, origin: self.origin, ...r }) });
  addEventListener('unhandledrejection', (e) => failed.push(String(e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => /elsewhere/.test(e.blockedURI) || failed.push(e.violatedDirective + ' ' + e.blockedURI));
  const wait = setInterval(async () => {
    const error = document.getElementById('error').textContent;
    if (error) { clearInterval(wait); return void send({ error }); }
    if (!window.kiln) return;
    clearInterval(wait);
    const seen = failed.slice(), got = {};
    for (const [k, f] of Object.entries(tries)) try { f(); got[k] = 'reached'; } catch (e) { got[k] = e.name; }
    got.out = await fetch('/elsewhere').then(() => 'reached', () => 'refused');
    const im = new Image();
    im.src = new URL('game/hero.svg', location.href).href;
    const image = await im.decode().then(() => im.naturalWidth, () => 0);
    let hash;
    try { hash = kiln.runTo(60); } catch (e) { return void send({ got, error: String(e && e.stack) }); }
    const cut = failed.length, shot = await Promise.race([kiln.shot().catch((e) => ({ renderer: String(e && e.stack) })), new Promise((r) => setTimeout(r, 8000, { renderer: 'no picture in 8 s' }))]);
    const b = document.querySelector('#pad [data-action=right]'), r = b.getBoundingClientRect(), pad = r.width ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b : null;
    send({ got, hash, image, pad, tick: kiln.world.tick, full: document.fullscreenEnabled, renderer: shot.renderer, error: [...seen, ...failed.slice(cut)].join('; ') });
    // Another site, to the browser: localhost is not 127.0.0.1.
    if (/leave/.test(location.search)) location.href = 'http://localhost:' + new URL(location.href).port + '/elsewhere';
  }, 20);
}</script>`;
before(async () => {
  if (skip) return;
  player = mkdtempSync(join(tmpdir(), 'kiln-share-player-'));
  sharePlayer(player);
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.mjs': 'text/javascript' };
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    asked.push(path);
    const head = { 'access-control-allow-origin': '*' };
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (d) => { body += d; }).on('end', () => { reports.push(JSON.parse(body)); res.writeHead(200, head).end(); });
      return;
    }
    const rel = path.replace(/^\/play\//, '') || 'index.html';
    let data: Buffer | undefined;
    if (path.startsWith('/play/')) try { data = readFileSync(join(player, rel)); } catch { /* not there */ }
    if (!data) return void res.writeHead(404, head).end();
    if (rel === 'frame.html') data = Buffer.from(data.toString().replace('</body>', `${PROBE}</body>`));
    res.writeHead(200, { ...head, 'content-type': TYPES[extname(rel)] ?? 'application/octet-stream' }).end(data);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/play/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await launch({ args: GPU_SWITCHES });
});
after(async () => { if (!skip) { await browser.close(); stop(); rmSync(player, { recursive: true, force: true }); } });

const until = async <T>(what: string, f: () => T | undefined | false | Promise<T | undefined | false>): Promise<T> => {
  for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`waited 20 s for ${what}`);
};
/** Open a link as a person does, press Play, and take what the frame reports. */
async function played(url: string, more?: (page: Page) => Promise<void>): Promise<Record<string, any>> {
  reports.length = 0;
  const page = await browser.open(url);
  try {
    await until('the Play button', () => page.eval<boolean>(`!document.getElementById('play').hidden`));
    assert.equal(await page.eval(`document.querySelectorAll('iframe').length`), 0, 'nothing runs before Play');
    await page.eval(`document.getElementById('play').click()`);
    const r = await until(`a report from ${url.slice(0, 60)}`, () => reports[0]);
    await more?.(page);
    return r;
  } finally { await page.close(); }
}
const headless = async (file: string): Promise<string> => /hash=(\w+)/.exec((await command('run', { file, ticks: 60 })).text)![1];

test('share browser: a link plays to the same state at tick 60 as a headless run', { skip }, async () => {
  // WebGL2 for 3D: Chrome's software adapter loses the device on a WebGPU canvas (tests/browser.test.ts).
  // A script, 2D Box2D or plain, an image, a 3D scene with .obj meshes, one with a glTF model, a template with sounds.
  const games = [ex('patrol.kiln'), ex('garden.kiln'), ex('marbles.kiln'), ex('robot.kiln'), ex('arena3d.kiln'), ex('glow3d.kiln'), fileURLToPath(new URL('../templates/platformer/title.kiln', import.meta.url)), fileURLToPath(new URL('../templates/editor/board.kiln', import.meta.url)),
    // Rigid bodies on each backend. roll3d has a turned box and nothing round: its link said the game does without
    // src/round.ts, which the whole engine of the page asks for there, and on Box3D the game stopped as it began.
    ex('roll3d.kiln'), join(folder({ 'roll.3d.kiln': readFileSync(ex('roll3d.kiln'), 'utf8').replace('physics=rapier', 'physics=box3d') }), 'roll.3d.kiln'), fileURLToPath(new URL('../bench/physbench/swap2d/push.kiln', import.meta.url)),
    // Shaders of the game's own, which the page reads as they were written.
    fileURLToPath(new URL('../proof/demos/spriteshaders/sprites.kiln', import.meta.url)), fileURLToPath(new URL('../proof/demos/skyshaders/sky.kiln', import.meta.url))];
  for (const f of games) {
    const l = shareLink(f, site), r = await played(l.url.replace('#', '?paused&renderer=webgl2#'));
    assert.deepEqual([r.tick, r.hash, r.error], [60, await headless(f), ''], f);
    assert.equal(r.renderer, /3d\b|skyshaders/.test(f) ? 'webgl2' : '2d', f);
    if (/garden/.test(f)) assert.ok(r.image > 0, 'an image of the link is an image');
  }
});

test('share browser: the frame has no origin, no storage, no way to the page or the network', { skip }, async () => {
  const r = await played(shareLink(ex('maze.kiln'), site).url.replace('#', '?leave#'), async (page) => {
    await new Promise((done) => setTimeout(done, 700)); // time to leave in, were it let
    assert.equal(await page.eval(`document.querySelector('iframe').getAttribute('sandbox')`), 'allow-scripts allow-pointer-lock');
    assert.equal(await page.eval('location.pathname'), '/play/', 'the page itself stayed');
  });
  assert.equal(r.origin, 'null');
  assert.equal(r.full, false, 'the game cannot cover the bar above it');
  assert.deepEqual(r.got, { cookie: 'SecurityError', storage: 'SecurityError', session: 'SecurityError', parent: 'SecurityError', top: 'SecurityError', out: 'refused' });
  assert.ok(!asked.includes('/elsewhere'));
});

test('share browser: the frame\'s own address runs nothing outside the sandbox', { skip }, async () => {
  reports.length = 0;
  const page = await browser.open(shareLink(ex('maze.kiln'), site).url.replace('/play/#', '/play/frame.html#'));
  try {
    await until('the page with the Play button', () => page.eval<boolean>(`location.pathname === '/play/' && !!document.getElementById('play') && !document.getElementById('play').hidden`).catch(() => false));
    assert.equal(reports.length, 0);
  } finally { await page.close(); }
});

test('share browser: scripts that import scripts, and a scene that loads the next', { skip }, async () => {
  const dir = folder({
    'kiln.json': '{"start":"one.kiln"}',
    'one.kiln': 'world hz=60\nuse ./rule.ts\nentity a\n  pos 0 0\n  box 1 1\n  vel 1 0\n  timer 0.1 next load:two.kiln\n',
    'two.kiln': 'world hz=60\nuse ./rule.ts\nentity b\n  pos 3 0\n  box 1 1\n  vel 1 0\n',
    'rule.ts': "import { by } from './by.ts';\nexport default (k: any): void => { k.system((w: any) => { for (const id of w.query('vel')) w.get(id, 'vel').y = by; }); };\n",
    'by.ts': 'export const by: number = 65536;\n',
  });
  const l = shareLink(join(dir, 'one.kiln'), site);
  assert.deepEqual([...l.packed.files.keys()], ['by.js', 'one.kiln', 'rule.js', 'two.kiln']);
  await played(l.url, async () => {
    const r = await until('the second scene', () => reports.find((x) => /scene=two\.kiln/.test(x.query)));
    assert.deepEqual([r.hash, r.error], [await headless(join(dir, 'two.kiln')), '']);
  });
});

test('share browser: a bad link says so and offers nothing to play', { skip }, async () => {
  const page = await browser.open(`${site}#1.abc`);
  try {
    assert.match(await until('the message', () => page.eval<string>(`document.getElementById('what').textContent`)), /cut off/);
    assert.equal(await page.eval(`document.getElementById('play').hidden`), true);
  } finally { await page.close(); }
});

test('share browser: the buttons on the screen are over the score of a 3D game, not under it', { skip }, async () => {
  const r = await played(shareLink(ex('roll3d.kiln'), site).url.replace('#', '?paused&pad&renderer=webgl2#'));
  assert.equal(r.pad, true);
});
