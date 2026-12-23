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
import { fits, gameFiles, linkIn, openLink, shareCommand, shareLink, sharePlayer } from '../src/share.ts';
import { LONGEST, MOST_BYTES, fragment, layout, nameOk, pack, unpack } from '../web/link.ts';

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

test('share: a link opens as a game folder that is the same link again, changed or not', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'kiln-share-test-')), 'game'), l = shareLink(ex('patrol.kiln'));
  const r = await openLink([l.url, '--out', out]);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(readdirSync(out).sort(), ['kiln.json', 'patrol.kiln', 'patrol.ts']);
  assert.equal(shareLink(join(out, 'patrol.kiln')).url, l.url);
  assert.equal((await command('test', { file: join(out, 'patrol.kiln'), inputFile: ex('patrol.input') })).code, 0, 'it runs as a game of this machine');
  // Two scripts, one of which names the other; and the link taken from what `kiln share` printed, kept in a file.
  const two = folder({ 'one.kiln': 'world hz=60\nuse ./rule.ts\nentity a\n  pos 0 0\n', 'rule.ts': "import { by } from './by.ts';\nexport default (k: any): void => { k.system(() => by); };\n", 'by.ts': 'export const by: number = 2;\n' });
  const kept = join(two, 'said.txt'), again = join(two, 'again');
  writeFileSync(kept, shareCommand([join(two, 'one.kiln')]).text);
  assert.equal((await openLink([kept, '--out', again])).code, 0);
  assert.match(readFileSync(join(again, 'rule.ts'), 'utf8'), /from\s*'\.\/by\.ts'/);
  assert.equal(shareLink(join(again, 'one.kiln')).url, linkIn(kept));
  assert.match((await openLink([l.url, '--out', out])).text, /^E K004/, 'a folder with something in it is left alone');
  assert.match((await openLink([l.url])).text, /^E K002/);
  assert.match((await openLink([`${l.url.slice(0, 90)}`, '--out', join(two, 'cut')])).text, /^E K001 .*cut off/);
  assert.ok(!existsSync(join(two, 'cut')));
  assert.equal(linkIn(ex('patrol.kiln')), undefined);
  // A name that is no game was taken for the folder one stands in, all of which was then built.
  assert.match(shareCommand(['no-such-game', '--out', join(two, 'none')]).text, /^E K001/);
  // What a browser packs reads as what `kiln share` packs.
  const g = await unpack(new URL(l.url).hash);
  assert.deepEqual(await unpack(await pack(g)), g);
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
const reports: Record<string, any>[] = [], asked: string[] = [], fails = { path: '', until: 0, ever: false };
// Runs in the frame beside the game, as a script of the link would: plays to tick 60 and tries what it must not reach.
const PROBE = `<script>{
  const tries = {
    cookie: () => document.cookie, storage: () => localStorage.length, session: () => sessionStorage.length,
    parent: () => parent.document.title, top: () => { top.location.href = '/elsewhere'; },
  };
  const failed = [], send = (r) => fetch('report', { method: 'POST', body: JSON.stringify({ query: location.search, origin: self.origin, ...r }) });
  addEventListener('unhandledrejection', (e) => failed.push(String(e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => /elsewhere/.test(e.blockedURI) || failed.push(e.violatedDirective + ' ' + e.blockedURI));
  // The game goes on and its text is changed (?live): a mark of this document, and the state at tick 60 after each change.
  const live = (send) => {
    const mark = String(Math.random()), at60 = () => kiln.world.tick < 60 ? kiln.runTo(60) : (kiln.seek(60), kiln.hash());
    addEventListener('kiln reload', (e) => send({ mark, change: e.detail.error ?? 'ok', hash: at60(), tick: kiln.world.tick }));
    send({ mark, hash: at60() });
  };
  const wait = setInterval(async () => {
    const error = document.getElementById('error').textContent;
    if (error) { clearInterval(wait); return void send({ error }); }
    if (!window.kiln) return;
    clearInterval(wait);
    if (/live/.test(location.search)) return void live(send);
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
    // A connection that fails, and the browser's own second try at it (`fails`: until when).
    if (path === fails.path && Date.now() < (fails.until ||= Date.now() + 250) || path === fails.path && fails.ever) return void req.socket.destroy();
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

const until = async <T>(what: string, f: () => T | undefined | false | Promise<T | undefined | false>, far?: () => Promise<string>): Promise<T> => {
  for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`waited 20 s for ${what}${far ? `: ${await far()}` : ''}`);
};
/** Open a link as a person does, press Play, and take what the frame reports. */
/** How far a page came that shows no game: its own steps (web/share.ts `step`), what it says, and what was asked of the server last. */
const far = (page: Page) => async (): Promise<string> => `${await page.eval<string>(`performance.getEntriesByType('mark').map((m) => m.name.slice(5) + ' ' + Math.round(m.startTime) + ' ms').join(', ') + '; says: ' + document.getElementById('what').textContent.slice(0, 120) + ' / ' + document.getElementById('note').textContent`).catch(String)}; errors: ${page.errors().join(' | ') || 'none'}; asked: ${asked.slice(-40).join(' ')}`;
async function played(url: string, more?: (page: Page) => Promise<void>): Promise<Record<string, any>> {
  reports.length = 0;
  const page = await browser.open(url);
  try {
    await until('the Play button', () => page.eval<boolean>(`!document.getElementById('play').hidden`));
    // A frame that lacks a file of the player says so, and the page puts another in its place: that one's reports count.
    const ran = (): Record<string, any>[] => reports.filter((x) => !/did not arrive/.test(x.error ?? ''));
    // The frame is there with the engine, and has nothing of the link: neither in its address nor told.
    assert.match(await until('the frame', () => page.eval<string>(`document.querySelector('iframe')?.src ?? ''`)), /\/frame\.html[^#]*#[\w.]{0,60}$/);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(ran().length, 0, 'nothing runs before Play');
    await page.eval(`document.getElementById('play').click()`);
    const r = await until(`a report from ${url.slice(0, 60)}`, () => ran()[0], far(page));
    await more?.(page);
    return r;
  } finally { await page.close(); }
}
const headless = async (file: string): Promise<string> => /hash=(\w+)/.exec((await command('run', { file, ticks: 60 })).text)![1];

test('share browser: a link plays to the same state at tick 60 as a headless run', { skip }, async () => {
  // WebGL2 for 3D: Chrome's software adapter loses the device on a WebGPU canvas (tests/browser.test.ts).
  // A script, 2D Box2D or plain, an image, a 3D scene with .obj meshes, one with a glTF model, a template with sounds.
  const games = [ex('patrol.kiln'), ex('garden.kiln'), ex('marbles.kiln'), ex('robot.kiln'), ex('arena3d.kiln'), ex('glow3d.kiln'), fileURLToPath(new URL('../templates/platformer/title.kiln', import.meta.url)), fileURLToPath(new URL('../templates/editor/board.kiln', import.meta.url)),
    // Rigid bodies on each backend.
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

test('share browser: a link of before 2026-12-22 that says its game does without src/round.ts, which it needs, plays', { skip }, async () => {
  const f = join(folder({ 'roll.kiln': readFileSync(ex('roll3d.kiln'), 'utf8').replace('physics=rapier', 'physics=box3d') }), 'roll.kiln'), g = await unpack(new URL(shareLink(f, site).url).hash);
  g.flags.round = false;
  const r = await played(`${site}?paused&renderer=webgl2#${await pack(g)}`);
  assert.deepEqual([r.hash, r.error], [await headless(f), '']);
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

test('share browser: a game changed on the page goes on changed, and its new link is that game', { skip }, async () => {
  const files = {
    'one.kiln': 'world hz=60\nuse ./rule.ts\nentity hero\n  pos 0 0\n  box 1 1\n  vel 1 0\n  shader red.gdshader\n', 'red.gdshader': 'shader_type canvas_item;\nvoid fragment() { COLOR.g = 0.25; }\n',
    'rule.ts': "import { by } from './by.ts';\nexport default (k: any): void => { k.system((w: any) => { w.get(w.ids.get('hero'), 'vel').y = by * w.tick; }); };\n", 'by.ts': 'export const by: number = 100;\n',
  }, dir = folder(files);
  reports.length = 0;
  const page = await browser.open(shareLink(join(dir, 'one.kiln'), site).url.replace('#', '?paused&live#'));
  let changed: string, last: string;
  const type = (file: string, from: string, to: string): Promise<unknown> => page.eval(`(() => { const f = document.getElementById('file'), t = document.getElementById('text'); f.value = ${JSON.stringify(file)}; f.onchange(); if (!t.value.includes(${JSON.stringify(from)})) throw new Error('no such text: ' + t.value); t.value = t.value.replace(${JSON.stringify(from)}, ${JSON.stringify(to)}); t.oninput(); })()`);
  const answer = async (n: number): Promise<Record<string, any>> => until(`answer ${n}`, () => reports[n]);
  const note = (what: RegExp): Promise<string | false> => until(`the page to say ${what}`, async () => { const t = await page.eval<string>(`document.getElementById('note').textContent`); return what.test(t) && t; });
  try {
    await until('the Play button', () => page.eval<boolean>(`!document.getElementById('play').hidden`));
    await page.eval(`document.getElementById('play').click()`);
    const first = await answer(0);
    assert.equal(first.hash, await headless(join(dir, 'one.kiln')));
    // A scene, then a script that another imports.
    await type('one.kiln', 'vel 1 0', 'vel 2 0');
    const scene = await answer(1);
    await note(/Changed/);
    await type('by.js', '100', '300');
    const script = await answer(2);
    await until('the new address', () => page.eval<boolean>(`!document.getElementById('note').textContent.includes('Changing')`));
    // Each in a folder of its own: this process keeps a script it has loaded.
    const with2 = files['one.kiln'].replace('vel 1 0', 'vel 2 0');
    assert.deepEqual([scene.change, scene.hash], ['ok', await headless(join(folder({ ...files, 'one.kiln': with2 }), 'one.kiln'))]);
    assert.deepEqual([script.change, script.hash], ['ok', await headless(join(folder({ ...files, 'one.kiln': with2, 'by.ts': files['by.ts'].replace('100', '300') }), 'one.kiln'))]);
    assert.notEqual(script.hash, scene.hash);
    changed = await page.eval<string>('location.href');
    last = script.hash;
    // Text that does not load, in a scene and in a script: the game before goes on, and the reason is on the page.
    await type('one.kiln', 'box 1 1', 'bax 1 1');
    const bad = await answer(3);
    assert.match(bad.change, /bax/);
    assert.equal(bad.hash, script.hash);
    // (With how to mend it: this is a page where text is changed, not a built game.)
    assert.match(await note(/Not changed/) as string, /'bax' \(hint: did you mean 'box'\?\)/);
    await type('one.kiln', 'bax 1 1', 'box 1 1');
    assert.deepEqual([(await answer(4)).change, reports[4].hash], ['ok', script.hash]);
    // A shader changes the picture and nothing of the game; one that is wrong says its line.
    await type('red.gdshader', '0.25', '0.75');
    assert.deepEqual([(await answer(5)).change, reports[5].hash], ['ok', script.hash]);
    await type('red.gdshader', '0.75', 'nope');
    assert.match((await answer(6)).change, /red\.gdshader: line 2: 'nope' is not known here/);
    await type('red.gdshader', 'nope', '0.25');
    assert.deepEqual([(await answer(7)).change, reports[7].hash], ['ok', script.hash]);
    await type('rule.js', 'export default', 'export default (');
    const broken = await answer(8);
    assert.notEqual(broken.change, 'ok');
    assert.equal(broken.hash, script.hash);
    await note(/Not changed/);
    assert.deepEqual(new Set(reports.map((r) => r.mark)).size, 1, 'the frame was never loaded again');
    assert.equal(await page.eval('location.href').then((h) => (h as string).length), changed.length);
  } finally { await page.close(); }
  // The new link: in another page, and as a folder on this machine.
  const other = await played(changed.replace('&live', ''));
  assert.deepEqual([other.hash, other.error], [last, '']);
  const out = join(dir, 'opened');
  assert.equal((await openLink([changed, '--out', out])).code, 0);
  assert.equal(await headless(join(out, 'one.kiln')), other.hash);
});

test('share browser: a script of a link sends no request to another site, whichever way it asks', { skip }, async () => {
  // A connection may still be opened, without a word on it (docs/SHARE.md): by an iframe, and by WebRTC, which does send.
  const got: string[] = [], out = createServer((req, res) => { got.push(req.url!); res.writeHead(200, { 'access-control-allow-origin': '*' }).end('1'); });
  await new Promise<void>((r) => out.listen(0, '127.0.0.1', r));
  const x = `http://127.0.0.1:${(out.address() as AddressInfo).port}`;
  const make = (tag: string, set: string): string => `(() => { const e = document.createElement('${tag}'); ${set}; document.body.append(e); return e; })()`;
  const tries = [
    `fetch('${x}/fetch').catch(() => {})`, `navigator.sendBeacon('${x}/beacon', 'x')`, `new WebSocket('${x.replace('http', 'ws')}/socket')`, `new Image().src = '${x}/image'`, `import('${x}/import').catch(() => {})`,
    make('script', `e.src = '${x}/script'`), make('style', `e.textContent = '@import url(${x}/css); @font-face { font-family: q; src: url(${x}/font) } body { font-family: q; background: url(${x}/ground) }'`),
    make('video', `e.src = '${x}/video'`), make('iframe', `e.src = '${x}/iframe'`), make('iframe', `e.srcdoc = '<img src=${x}/inner>'`),
    ...['prefetch', 'preload', 'preconnect'].map((r) => make('link', `e.rel = '${r}'; e.as = 'image'; e.href = '${x}/${r}'`)), make('form', `e.action = '${x}/form'`) + '.submit()',
    make('script', `e.type = 'speculationrules'; e.textContent = '{"prefetch":[{"source":"list","urls":["${x}/rules"]}]}'`), `new Worker(URL.createObjectURL(new Blob(["fetch('${x}/worker'); importScripts('${x}/worked')"])))`,
    `open('${x}/open')`, ...['_top', '_blank', '_self'].map((t) => make('a', `e.target = '${t}'; e.href = '${x}/a${t}'`) + '.click()'), make('meta', `e.httpEquiv = 'refresh'; e.content = '0;url=${x}/meta'`), `location.href = '${x}/self'`,
  ];
  const dir = folder({ 'a.kiln': 'world hz=60\nuse ./a.ts\nentity a\n  pos 0 0\n  box 1 1\n', 'a.ts': `export default (k: any): void => { k.system((w: any) => { if (w.tick === 59) for (const f of [${tries.map((t) => `() => ${t}`).join(',\n')}]) try { f(); } catch { /* refused */ } }); };\n` });
  try {
    const r = await played(shareLink(join(dir, 'a.kiln'), site).url.replace('#', '?paused#'), async (page) => {
      await new Promise((done) => setTimeout(done, 1000));
      assert.equal(await page.eval('location.pathname'), '/play/');
    });
    assert.equal(r.tick, 60);
    assert.deepEqual(got, []);
  } finally { out.closeAllConnections(); out.close(); }
});

test('share browser: a file of the player that did not arrive is asked for again, and the page says so when it stays away', { skip }, async () => {
  // Windows now and then refuses a connection to this very machine, and a phone loses one: with frame.html gone the page
  // stood there after Play and said nothing (CI, 2026-12-22, 20 s).
  const url = shareLink(ex('patrol.kiln'), site).url.replace('#', '?paused#'), want = await headless(ex('patrol.kiln'));
  try {
    for (const path of ['frame.html', 'engine/web/player.js', 'engine/src/scene.js', 'engine/src/rules.js']) {
      Object.assign(fails, { path: `/play/${path}`, until: 0 });
      const r = await played(url);
      assert.ok(fails.until, `${path} was refused`);
      assert.deepEqual([r.hash, r.error], [want, ''], path);
    }
    Object.assign(fails, { path: '/play/frame.html', ever: true });
    const page = await browser.open(url);
    try {
      assert.match(await until('the page to say so', async () => { const t = await page.eval<string>(`document.getElementById('what').textContent`); return /did not arrive|오지 않아/.test(t) && t; }, far(page)), /./);
      assert.equal(await page.eval(`document.querySelectorAll('iframe').length`), 0);
    } finally { await page.close(); }
  } finally { Object.assign(fails, { path: '', ever: false }); }
});
