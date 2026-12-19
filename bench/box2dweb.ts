// A built 2D physics game in the browser, Rapier (physics=rapier, what a 2D game had to name before 2026-12-19) against
// the default since then, Box2D (no backend named): bytes the page fetches, time to start, and the time of a tick.
// Box2D twice: from a plain static host (compat build) and from a cross-origin isolated one (threaded build, as
// kiln desktop serves it). Variants take turns, each load a fresh browser context (nothing cached). docs/BOX2D-DEFAULT-2026-12-19.ko.md.
//
//   node bench/box2dweb.ts [--repeats 5] [--ticks 120] [--out FILE.json]   (2026-12-19: bench/physbench/results/box2dweb-2026-12-19.json)
//
// start = navigation to `window.kiln` (the scene parsed, the backend loaded, the first frame asked for), from
// performance.now() in the page. tick = time of ticks 2..ticks+1 / ticks with nothing pressed (after tick 1 the page waits
// until the workers a big world starts are up, as a game's frames would), on two scenes:
// tests/fixtures/flat/room.kiln (a few bodies) and `crates` (1,000 boxes falling on a floor).
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, cpus, loadavg } from 'node:os';
import { join, extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from '../src/build.ts';
import { launch } from '../src/chrome.ts';

const argv = process.argv.slice(2);
const opt = (k: string, d: string): string => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const REPEATS = +opt('--repeats', '5'), TICKS = +opt('--ticks', '120'), OUT = opt('--out', '');

const room = readFileSync(new URL('../tests/fixtures/flat/room.kiln', import.meta.url), 'utf8').replace(' physics=rapier', '');
let crates = 'world gravity=0,30\nentity floor\n  pos -2 41\n  box 64 1\n  solid\n';
for (let i = 0; i < 1000; i++) crates += `entity c${i}\n  pos ${(i % 50) * 1.2} ${40 - Math.floor(i / 50) * 1.1}\n  box 1 1\n  rigid\n`;
const withRapier = (t: string): string => t.replace(/^world gravity=(\S+)/m, 'world gravity=$1 physics=rapier');

/** Build the two scenes into one folder, with no backend named or with physics=rapier. */
function made(rapier: boolean): string {
  const src = mkdtempSync(join(tmpdir(), 'kiln-b2w-src-')), out = mkdtempSync(join(tmpdir(), 'kiln-b2w-'));
  writeFileSync(join(src, 'room.kiln'), rapier ? withRapier(room) : room);
  writeFileSync(join(src, 'crates.kiln'), rapier ? withRapier(crates) : crates);
  build(join(src, 'room.kiln'), out);
  return out;
}
const files = (dir: string, rel = ''): string[] => readdirSync(join(dir, rel)).flatMap((f) => (statSync(join(dir, rel, f)).isDirectory() ? files(dir, join(rel, f)) : [join(rel, f)]));
function sizes(dir: string): { files: number; bytes: number; gzip: number; backend: number; backendGzip: number } {
  const fs = files(dir).filter((f) => f.startsWith('engine') || f === 'index.html');
  const be = fs.filter((f) => f.startsWith(join('engine', 'backends')));
  const sum = (l: string[], z: boolean): number => l.reduce((a, f) => a + (z ? gzipSync(readFileSync(join(dir, f))).length : statSync(join(dir, f)).size), 0);
  return { files: fs.length, bytes: sum(fs, false), gzip: sum(fs, true), backend: sum(be, false), backendGzip: sum(be, true) };
}

/** Bytes the hosts have sent: one load's share is the difference across it. */
let served = 0;
async function host(dir: string, isolated: boolean): Promise<{ url: string; close(): void }> {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url!, 'http://x').pathname).replace(/\.\./g, '').slice(1) || 'index.html';
    try {
      const body = readFileSync(join(dir, path));
      res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store', ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}) });
      served += body.length;
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/`, close: () => { server.close(); server.closeAllConnections(); } };
}

const browser = await launch({ args: ['--enable-unsafe-swiftshader'] });
const dirs = { rapier: made(true), box2d: made(false) };
const variants = [
  { name: 'rapier', dir: dirs.rapier, isolated: false },
  { name: 'box2d-compat', dir: dirs.box2d, isolated: false },
  { name: 'box2d-isolated', dir: dirs.box2d, isolated: true },
];
const hosts = await Promise.all(variants.map((v) => host(v.dir, v.isolated)));
type Row = { variant: string; scene: string; repeat: number; startMs: number; tickMs: number; fetched: number; hash: string; build: string; ready: number; load1: number };
const rows: Row[] = [];
for (let r = 0; r < REPEATS; r++) for (const scene of ['room.kiln', 'crates.kiln']) for (const [i, v] of variants.entries()) {
  const before = served;
  const page = await browser.open(`${hosts[i].url}?paused&offscreen&scene=${scene}`, { width: 960, height: 600 });
  const got = await page.eval<{ startMs: number; tickMs: number; hash: string; build: string; ready: number }>(`(async () => {
    for (let n = 0; n < 5000 && !window.kiln; n++) await new Promise((ok) => setTimeout(ok, 2));
    if (!window.kiln) return { startMs: -1, tickMs: -1, hash: '', build: '', ready: 0 };
    const startMs = performance.now();
    // One tick makes the world (a big one starts the workers); wait for them as a game's frames would, then time the rest.
    kiln.runTo(1);
    let build = 'rapier', ready = 0;
    if (${JSON.stringify(v.name !== 'rapier')}) {
      const b = await import('./engine/backends/box2d/index.js');
      build = b.BUILD;
      for (let n = 0; n < 250 && b.READY < b.THREADS - 1 && ${JSON.stringify(scene === 'crates.kiln')}; n++) await new Promise((ok) => setTimeout(ok, 20));
      ready = b.READY;
    }
    const t0 = performance.now();
    const hash = kiln.runTo(${TICKS + 1});
    const tickMs = (performance.now() - t0) / ${TICKS};
    return { startMs, tickMs, hash, build, ready };
  })()`);
  const fetched = served - before;
  if (page.errors().length || got.startMs < 0) throw new Error(`${v.name} ${scene}: ${page.errors().join('; ')}`);
  await page.close();
  rows.push({ variant: v.name, scene, repeat: r, ...got, fetched, load1: loadavg()[0] });
  console.error(`${r} ${scene} ${v.name} start ${got.startMs.toFixed(0)} ms, tick ${got.tickMs.toFixed(2)} ms, ${got.build} (workers up ${got.ready}), ${got.hash}`);
}
for (const h of hosts) h.close();
await browser.close();

const median = (xs: number[]): number => { const a = xs.slice().sort((x, y) => x - y); return a[(a.length - 1) >> 1]; };
const report = {
  machine: { cpu: cpus()[0]?.model, cores: cpus().length, node: process.version, date: new Date().toISOString() },
  sizes: { rapier: sizes(dirs.rapier), box2d: sizes(dirs.box2d) },
  summary: variants.flatMap((v) => ['room.kiln', 'crates.kiln'].map((scene) => {
    const rs = rows.filter((x) => x.variant === v.name && x.scene === scene);
    return { variant: v.name, scene, startMs: median(rs.map((x) => x.startMs)), tickMs: median(rs.map((x) => x.tickMs)), fetched: median(rs.map((x) => x.fetched)), hashes: [...new Set(rs.map((x) => x.hash))], build: rs[0]?.build, workersUp: median(rs.map((x) => x.ready)), maxLoad1: Math.max(...rs.map((x) => x.load1)) };
  })),
  rows,
};
console.log(JSON.stringify({ sizes: report.sizes, summary: report.summary }, null, 1));
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1) + '\n');
