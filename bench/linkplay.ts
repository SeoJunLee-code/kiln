// How long from a press on a `kiln share` link to playing: a new browser with nothing kept, a phone's screen, a
// processor four times slower, and Chrome's own "Fast 4G" and "Slow 4G".
//   node bench/linkplay.ts [--net fast|slow|fast,slow] [--games main|all|NAME,NAME] [--rounds 5] [--page DIR] [--json FILE] [--shots DIR] [--timeline] [--profile]
// Two times, both from the start of the navigation (the press on the link):
//   picture   the first picture of the game itself (of a 3D game: in 3D)
//   played    the first tick whose state is not what it would have been without the player's finger. That tick is found
//             after: the keys the page recorded are run again headless with and without, and the first tick that differs is it.
// The finger: it presses Play in the moment the button can be pressed, and a button of the pad in the moment the game is
// there. So what a person takes to read and to reach is not in the number; what the page makes them wait is.
// The pages are served as GitHub Pages serves them (HTTP/2, gzip, max-age=600, any origin; looked at 2026-12-22), from
// this machine, with the browser's own throttling. That throttling delays each request; it has no DNS, TCP or TLS.
// The sandboxed frame stays in the page's process, so that the two share one line and one processor. The browser slows
// the page's thread only, not its workers nor what draws 3D (here a program on the processor: there is no graphics card).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { launch } from '../src/chrome.ts';
import { loadMods } from '../src/load.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { shareLink, sharePlayer } from '../src/share.ts';
import { LONGEST } from '../web/link.ts';

/** Chrome DevTools' presets (front_end/core/sdk/NetworkManager.ts), in bytes a second and ms. */
export const NETS = {
  fast: { name: 'Fast 4G', downloadThroughput: (9 * 1000 * 1000) / 8 * 0.9, uploadThroughput: (1.5 * 1000 * 1000) / 8 * 0.9, latency: 60 * 2.75 },
  slow: { name: 'Slow 4G', downloadThroughput: (1.6 * 1000 * 1000) / 8 * 0.9, uploadThroughput: (750 * 1000) / 8 * 0.9, latency: 150 * 3.75 },
} as const;
const CPU = 4, SCREEN = { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true };
const PAD = ['right', 'up', 'left', 'down', 'a'];

const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const ROOT = fileURLToPath(new URL('../', import.meta.url)), temp = mkdtempSync(join(tmpdir(), 'kiln-linkplay-'));
const rounds = Number(opt('--rounds') ?? 5), nets = (opt('--net') ?? 'fast,slow').split(',') as (keyof typeof NETS)[];

/** A game beside the examples: one of the repository's with one thing changed, in a folder of its own. */
const made = (name: string, from: string, change: (text: string) => string, more: Record<string, string | Buffer> = {}): string => {
  const dir = join(temp, 'games', name), file = join(dir, `${name}.kiln`);
  cpSync(join(ROOT, dirname(from)), dir, { recursive: true, filter: (f) => !f.includes('godot') && !f.endsWith('gen') });
  writeFileSync(file, change(readFileSync(join(ROOT, from), 'utf8')));
  for (const [f, data] of Object.entries(more)) writeFileSync(join(dir, f), data);
  return file;
};
/** The rapier game of the examples with the longest link, filled up with noise to just under the longest link there may be. */
const longest = (): string => {
  let x = 1;
  const noise = (n: number): Buffer => Buffer.from(Array.from({ length: n }, () => (x = (x * 48271) % 2147483647) & 255));
  const bare = shareLink(made('longest', 'examples/tumble3d.kiln', (t) => t)).length;
  return made('longest', 'examples/tumble3d.kiln', (t) => `${t}\n# with noise.wav, a file of noise\n`, { 'noise.wav': noise(Math.floor((LONGEST - bare - 200) * 0.72)) });
};
const EXAMPLES = readdirSync(join(ROOT, 'examples')).filter((f) => f.endsWith('.kiln')).map((f) => f.slice(0, -5));
// The examples name no game on Box2D or Box3D (2026-12-22): a crate pushed along a floor, and the ball of roll3d.
const OWN: Record<string, () => string> = {
  'box2d-push': () => made('box2d-push', 'bench/physbench/swap2d/push.kiln', (t) => t),
  'box3d-roll': () => made('box3d-roll', 'examples/roll3d.kiln', (t) => t.replace('physics=rapier', 'physics=box3d')),
  longest, level: () => join(ROOT, 'templates/platformer/level.kiln'), race: () => join(ROOT, 'templates/race/race.kiln'), runner: () => join(ROOT, 'templates/runner/run.kiln'),
};
const MAIN = ['maze', 'platformer', 'patrol', 'marbles', 'box2d-push', 'arena3d', 'glow3d', 'box3d-roll', 'tumble3d', 'level', 'longest'];
const asked = opt('--games') ?? 'main', names = asked === 'main' ? MAIN : asked === 'all' ? [...EXAMPLES, ...Object.keys(OWN)] : asked.split(',');

/** The state at each tick of a run with this input. */
const hashes = async (file: string, input: string, ticks: number): Promise<string[]> => {
  const text = readFileSync(file, 'utf8'), out: string[] = [], mods = await loadMods(text, file);
  await loadBackend(physicsOf(text), file);
  run(text, { input: `${input}\n`, ticks, file, mods, onTick: (h) => out.push(h) });
  return out;
};
const parts = (a: string[], b: string[]): number => a.findIndex((h, i) => h !== b[i]);

// The page's side. In the frame: the time and the tick of every frame, from the first picture on. Told to the page above.
const INIT = (three: boolean): string => `(() => {
  const abs = () => performance.timeOrigin + performance.now();
  if (window === top) {
    let ready, first, dump;
    window.bench = { ready: new Promise((r) => { ready = r; }), first: new Promise((r) => { first = r; }), dump: () => new Promise((r) => { dump = r; document.querySelector('iframe').contentWindow.postMessage('bench dump', '*'); }) };
    addEventListener('message', (e) => { if (e.data?.bench === 'first') { const f = document.querySelector('iframe').getBoundingClientRect(); first({ ...e.data, at: e.data.at - performance.timeOrigin, x: f.x, y: f.y }); } if (e.data?.bench === 'dump') dump({ ...e.data, origin: performance.timeOrigin }); });
    const look = () => { const b = document.getElementById('play'), r = b?.getBoundingClientRect(); if (b && !b.hidden && !b.disabled && r.width) ready({ at: performance.now(), x: r.x + r.width / 2, y: r.y + r.height / 2 }); else requestAnimationFrame(look); };
    look();
  } else {
    const seen = [];
    let told = false;
    const frame = () => {
      const k = window.kiln;
      if (k && (!${three} || !document.getElementById('view3d').hidden)) {
        seen.push([abs(), k.world.tick]);
        if (!told) { told = true; const pad = {}; for (const b of document.querySelectorAll('#pad button')) { const r = b.getBoundingClientRect(); pad[b.dataset.action] = [r.x + r.width / 2, r.y + r.height / 2, r.width]; } parent.postMessage({ bench: 'first', at: abs(), pad }, '*'); }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    addEventListener('message', (e) => { if (e.data === 'bench dump') parent.postMessage({ bench: 'dump', seen, log: window.kiln.inputLog(), error: document.getElementById('error').textContent, files: performance.getEntriesByType('resource').map((r) => [r.name.replace(/^.*\\/play\\//, '').slice(0, 60), performance.timeOrigin + r.startTime, performance.timeOrigin + r.responseEnd, r.transferSize]) }, '*'); });
  }
})()`;

export interface Row { game: string; kind: string; link: number; net: string; ready: number[]; picture: number[]; played: number[] }
const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Where the page's own thread was until the first picture: the functions with the most time of their own. */
function busiest(profile: { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[]; samples: number[]; timeDeltas: number[] }): void {
  const ms = new Map<string, number>(), names = new Map(profile.nodes.map((n) => [n.id, `${n.callFrame.functionName || '(top)'} ${n.callFrame.url.replace(/^.*\/play\//, '')}:${n.callFrame.lineNumber + 1}`]));
  profile.samples.forEach((id, i) => ms.set(names.get(id)!, (ms.get(names.get(id)!) ?? 0) + profile.timeDeltas[i] / 1000));
  for (const [n, t] of [...ms].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${String(Math.round(t)).padStart(6)} ms  ${n}`);
}

async function main(): Promise<void> {
  const page = opt('--page') ? resolve(opt('--page')!) : join(temp, 'page');
  if (!opt('--page')) sharePlayer(page);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', join(temp, 'key.pem'), '-out', join(temp, 'cert.pem')], { stdio: 'ignore' });
  const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json' }, zipped = new Map<string, Buffer>();
  const server = createSecureServer({ key: readFileSync(join(temp, 'key.pem')), cert: readFileSync(join(temp, 'cert.pem')), allowHTTP1: true }, (req, res) => {
    const rel = new URL(req.url!, 'https://x').pathname.replace(/^\/play\//, '') || 'index.html', file = join(page, rel);
    if (!existsSync(file) || rel.includes('..')) { res.writeHead(404); res.end(); return; }
    if (!zipped.has(rel)) zipped.set(rel, gzipSync(readFileSync(file), { level: 9 }));
    res.writeHead(200, { 'content-type': TYPES[extname(rel)] ?? 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': 'max-age=600', 'access-control-allow-origin': '*', vary: 'Accept-Encoding' });
    res.end(zipped.get(rel));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const site = `https://localhost:${(server.address() as AddressInfo).port}/play/`, rows: Row[] = [], left: string[] = [];
  if (opt('--shots')) mkdirSync(opt('--shots')!, { recursive: true });
  try {
    for (const name of names) {
      const file = OWN[name]?.() ?? join(ROOT, `examples/${name}.kiln`), link = shareLink(file, site);
      if (link.why) { left.push(`${name}: ${link.why}`); continue; }
      const text = readFileSync(file, 'utf8'), three = /^\s+eye(\s|$)/m.test(text), physics = physicsOf(text);
      // Which button of the pad this game answers soonest when it is pressed a third of a second in.
      const idle = await hashes(file, '', 200), answers: [string, number][] = [];
      for (const k of PAD) { const at = parts(await hashes(file, `20 ${k} down`, 60), idle); if (at >= 0) answers.push([k, at]); }
      if (!answers.length) { left.push(`${name}: no button of the pad changes it in its first second`); continue; }
      const key = answers.sort((a, b) => a[1] - b[1])[0][0];
      for (const net of nets) try {
        const row: Row = { game: name, kind: `${three ? '3D' : '2D'}${physics && ` ${physics}`}`, link: link.length, net, ready: [], picture: [], played: [] };
        for (let r = 0; r < rounds; r++) {
          process.stderr.write(`\r${name} ${net} ${r + 1}/${rounds}        `);
          const browser = await launch({ timeout: 120000, args: ['--ignore-certificate-errors', '--enable-unsafe-swiftshader', '--disable-background-networking', '--disable-features=LocalNetworkAccessChecks,IsolateSandboxedIframes,MacAppCodeSignClone', ...process.getuid?.() === 0 ? ['--no-sandbox'] : []] });
          try {
            const p = await browser.open('about:blank', null, { init: INIT(three) });
            await p.send('Emulation.setDeviceMetricsOverride', SCREEN);
            await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await p.send('Emulation.setCPUThrottlingRate', { rate: CPU });
            await p.send('Network.enable');
            await p.send('Network.emulateNetworkConditions', { offline: false, ...NETS[net], name: undefined });
            const touch = (x: number, y: number): Promise<unknown> => p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }), up = (): Promise<unknown> => p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            const profile = args.includes('--profile') && r === 0;
            if (profile) { await p.send('Profiler.enable'); await p.send('Profiler.setSamplingInterval', { interval: 500 }); await p.send('Profiler.start'); }
            await p.send('Page.navigate', { url: link.url });
            const ready = await p.eval<{ at: number; x: number; y: number }>('bench.ready');
            if (r === 0 && opt('--shots')) writeFileSync(join(opt('--shots')!, `${name}-${net}-page.png`), await p.screenshot());
            await touch(ready.x, ready.y);
            await up();
            const first = await p.eval<{ at: number; x: number; y: number; pad: Record<string, number[]> } | null>('Promise.race([bench.first, new Promise((ok) => setTimeout(ok, 20000, null))])');
            if (!first) { writeFileSync(join(tmpdir(), 'linkplay-stuck.png'), await p.screenshot()); throw new Error(`${name} ${net}: no first picture in 20 s (${join(tmpdir(), 'linkplay-stuck.png')}); the page said: ${p.errors().join(' | ') || 'nothing'}`); }
            if (profile) busiest((await p.send('Profiler.stop')).profile);
            const [x, y, w] = first.pad[key];
            if (!w) throw new Error(`${name}: the pad is not on the screen`);
            await touch(first.x + x, first.y + y);
            await new Promise((ok) => setTimeout(ok, three ? 1500 : 700));
            await up();
            if (r === 0 && opt('--shots')) writeFileSync(join(opt('--shots')!, `${name}-${net}-game.png`), await p.screenshot());
            const d = await p.eval<{ seen: [number, number][]; log: string; origin: number; error: string; files: [string, number, number, number][] }>('bench.dump()');
            if (d.error) throw new Error(`${name}: ${d.error}`);
            const last = d.seen.at(-1)![1], tick = parts(await hashes(file, d.log, last), await hashes(file, '', last));
            if (tick < 0) throw new Error(`${name}: pressing ${key} changed nothing through tick ${last} (${d.log.replace(/\n/g, '; ')})`);
            row.ready.push(ready.at);
            row.picture.push(first.at);
            row.played.push(d.seen.find(([, t]) => t >= tick)![0] - d.origin);
            if (args.includes('--timeline') && r === 0) {
              console.log(`${name} ${NETS[net].name}: Play ${Math.round(ready.at)}, picture ${Math.round(first.at)}, played ${Math.round(row.played[0])} (tick ${tick})`);
              for (const [n, a, b, bytes] of d.files) console.log(`  ${String(Math.round(a - d.origin)).padStart(6)} ${String(Math.round(b - d.origin)).padStart(6)} ${String(bytes).padStart(8)}  ${n}`);
            }
          } finally { await browser.close(); }
        }
        rows.push(row);
      } catch (e) { left.push((e as Error).message); }
    }
  } finally { server.close(); }
  process.stderr.write('\r'.padEnd(50) + '\r');
  const two = (v: number[]): string => `${Math.round(middle(v))} / ${Math.round(Math.max(...v))}`;
  console.log(`From the press on a link, ms, middle / slowest of ${rounds} new browsers. ${process.platform}, ${availableParallelism()} cores, processor x${CPU} slower, ${SCREEN.width}x${SCREEN.height}.\n`);
  console.log('| game | | link | net | Play can be pressed | first picture | played |\n|---|---|---:|---|---:|---:|---:|');
  for (const r of rows) console.log(`| ${r.game} | ${r.kind} | ${r.link} | ${NETS[r.net as keyof typeof NETS].name} | ${two(r.ready)} | ${two(r.picture)} | ${two(r.played)} |`);
  for (const net of nets) {
    const worst = rows.filter((r) => r.net === net).sort((a, b) => middle(b.played) - middle(a.played))[0];
    if (worst) console.log(`\n${NETS[net].name}: the slowest game is ${worst.game}, played after ${Math.round(middle(worst.played))} ms`);
  }
  for (const l of left) console.log(`not measured: ${l}`);
  if (opt('--json')) writeFileSync(opt('--json')!, JSON.stringify(rows));
}
try { await main(); } finally { rmSync(temp, { recursive: true, force: true }); }
process.exit(0);
