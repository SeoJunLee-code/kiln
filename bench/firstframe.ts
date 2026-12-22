// What a player waits for before a built game's first picture, on a line and a processor like a phone's (10 Mbps, 40 ms to
// each answer, a processor four times slower, files sent gzipped): docs/FIRST-FRAME-2026-12-22.ko.md.
//
//   node bench/firstframe.ts DIR [DIR ...] [--runs 5] [--isolated] [--files]
//
// DIR is a folder `kiln build` wrote; a new browser opens it for each run, the folders in turn. "Picture" is the end of the
// first frame that shows the game: for a scene with an eye, the first in 3D. The game stands at tick 0; its first tick is
// timed after that. --files lists what one run fetched and when.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { launch } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';

const argv = process.argv.slice(2), at = argv.indexOf('--runs');
const RUNS = at < 0 ? 5 : Number(argv[at + 1]), isolated = argv.includes('--isolated'), listing = argv.includes('--files');
const dirs = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)).map((d) => resolve(d));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' };
const HOOK = `{ window.first = { wasm: [] }; performance.setResourceTimingBufferSize(500);
  const raf = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => raf((t) => { f(t); const c = document.getElementById('view3d'); if (window.kiln) { first.any ??= performance.now(); if (c && !c.hidden) first.three ??= performance.now(); } });
  for (const k of ['compile', 'instantiate', 'instantiateStreaming']) { const f = WebAssembly[k]; WebAssembly[k] = async (...a) => { const t = performance.now(), r = await f.apply(WebAssembly, a); first.wasm.push([k, t, performance.now()]); return r; }; } }`;

interface Run { picture: number; last: number; tick: number; task: number; sent: number; wasm: [string, number, number][]; files: [string, number, number, number][]; hash: string }

const packed = new Map<string, Buffer>();
const server = createServer((req, res) => {
  const [, n, ...rest] = decodeURIComponent(new URL(req.url!, 'http://x').pathname).split('/'), file = join(dirs[Number(n)] ?? '', rest.join('/') || 'index.html');
  try {
    if (rest.includes('..')) throw new Error('no');
    if (!packed.has(file)) packed.set(file, gzipSync(readFileSync(file), { level: 9 }));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-encoding': 'gzip', ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}) }).end(packed.get(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));

async function run(n: number): Promise<Run> {
  const three = /^\s+eye(\s|$)/m.test(readFileSync(join(dirs[n], 'game', JSON.parse(readFileSync(join(dirs[n], 'config.json'), 'utf8')).scene), 'utf8'));
  const browser = await launch({ args: GPU_SWITCHES });
  try {
    const page = await browser.open('about:blank', { width: 1280, height: 800 });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
    await page.send('Network.enable');
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 1.25e6, uploadThroughput: 1e6 });
    await page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.send('Performance.enable');
    await page.send('Page.navigate', { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/${n}/?paused` });
    let picture: number | undefined;
    for (let i = 0; i < 1200 && picture === undefined; i++) {
      await new Promise((r) => setTimeout(r, 25));
      picture = await page.eval<number | undefined>(`window.first?.${three ? 'three' : 'any'}`).catch(() => undefined);
    }
    if (picture === undefined) throw new Error(`no picture within 30 s: ${page.errors().join('; ')}`);
    const { metrics } = await page.send('Performance.getMetrics') as { metrics: { name: string; value: number }[] };
    const files = await page.eval<Run['files']>(`performance.getEntriesByType('resource').map((r) => [r.name.replace(/^.*?\\/\\d+\\//, ''), r.startTime, r.responseEnd, r.encodedBodySize])`);
    const [tick, hash] = await page.eval<[number, string]>('(() => { const t = performance.now(), h = kiln.runTo(1); return [performance.now() - t, h]; })()');
    return { picture, tick, hash, files, wasm: await page.eval('first.wasm'), last: Math.max(...files.map((f) => f[2])), sent: files.reduce((a, f) => a + f[3], 0), task: 1000 * metrics.find((m) => m.name === 'TaskDuration')!.value };
  } finally { await browser.close(); }
}

const got: Run[][] = dirs.map(() => []);
for (let r = 0; r < RUNS; r++) for (const n of r % 2 ? dirs.keys() : [...dirs.keys()].reverse()) got[n].push(await run(n));
const median = (xs: number[]): number => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
console.log('| game | picture, ms (lowest to highest) | last file, ms | main thread, ms | first tick, ms | gzip KB | hash |\n|---|---|---|---|---|---|---|');
for (const [n, d] of dirs.entries()) {
  const of = (f: (r: Run) => number): string => median(got[n].map(f)).toFixed(0), all = got[n].map((r) => r.picture);
  console.log(`| ${d.split(/[\\/]/).slice(-2).join('/')} | ${of((r) => r.picture)} (${Math.min(...all).toFixed(0)} to ${Math.max(...all).toFixed(0)}) | ${of((r) => r.last)} | ${of((r) => r.task)} | ${of((r) => r.tick)} | ${of((r) => r.sent / 1000)} | ${[...new Set(got[n].map((r) => r.hash))].join(' ')} |`);
}
if (listing) for (const [n, d] of dirs.entries()) {
  console.log(`\n${d}\n  from    to  bytes`);
  for (const [f, a, b, size] of got[n][0].files) console.log(`${a.toFixed(0).padStart(6)}${b.toFixed(0).padStart(6)}${String(size).padStart(7)}  ${f}`);
  for (const [k, a, b] of got[n][0].wasm) console.log(`${a.toFixed(0).padStart(6)}${b.toFixed(0).padStart(6)}         WebAssembly.${k}`);
}
server.close();
