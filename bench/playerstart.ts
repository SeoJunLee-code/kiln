// Opens the player many times, as tests/browser.test.ts and tests/screen.test.ts do, to catch the
// rare Windows CI start that never gets `window.kiln` ("the player did not start"). Every
// openPlayer call adds a line of its times to --out (KILN_PLAYER_TIMES, src/look.ts startLine);
// this adds an info line first, a line per failure (bench:"error", with the full message and its
// player-start: lines) and a summary line last. bench/playerstart-report.ts reads the files.
//
//   node bench/playerstart.ts [--opens 400] [--mode shared-close|shared-keep|own] [--burn K]
//                             [--minutes M] [--out file.jsonl]
//
// shared-close: one browser, each page closed when done (look closePage, as screen.test.ts);
// shared-keep: one browser, pages left open (as browser.test.ts), a new browser every 90 opens
// so the tabs stay as many as one test file leaves; own: a browser per open. --burn starts K
// threads that spin for the whole run, to see whether a starved machine starts slower.
// TCP table: a bench:"tcp" line (bench/tcpstate.ts: counts by state, TIME_WAIT, loopback, distinct
// local ports in the dynamic range) at the start, every 200 opens, right after each failure and at
// the end; `seq` is the opens so far (each item opens the player once, so it is src/look.ts's start
// seq of the last open). The first one also has the dynamic port range, excluded ranges and Tcpip
// registry values. Windows and Linux only; a sample that fails is a line with `error`.
// Always exits 0: the files are what is judged.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, look, openPlayer } from '../src/look.ts';
import type { LookOptions } from '../src/look.ts';
import { Game } from '../src/prove.ts';
import { tcpEnv, tcpSample } from './tcpstate.ts';

const { values: a } = parseArgs({ options: {
  opens: { type: 'string', default: '400' }, mode: { type: 'string', default: 'shared-close' },
  burn: { type: 'string', default: '0' }, minutes: { type: 'string', default: '0' }, out: { type: 'string' },
} });
const opens = +a.opens!, mode = a.mode!, burn = +a.burn!, minutes = +a.minutes!;
if (!['shared-close', 'shared-keep', 'own'].includes(mode)) throw new Error(`--mode ${mode}: shared-close, shared-keep or own`);
const out = a.out ?? join(tmpdir(), `playerstart-${process.pid}.jsonl`);
writeFileSync(out, '');
process.env.KILN_PLAYER_TIMES = out;
const note = (o: object): void => appendFileSync(out, `${JSON.stringify({ bench: 'playerstart', ...o })}\n`);

const here = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const ex = (name: string): string => here(`examples/${name}`);
const game = (name: string): string => here(`proof/compare/runs-2026-12-03/${name}/game`);

/** One item opens the player exactly once. */
interface Item { name: string; run: (o: LookOptions) => Promise<void> }
const examples: Item[] = [], items: Item[] = [];
// browser.test.ts "every example replays…": each example with its input, replayed to its tick.
for (const line of readFileSync(ex('HASHES'), 'utf8').trim().split('\n')) {
  const [, scene, tick] = /^(\S+) tick=(\d+)/.exec(line)!;
  examples.push({ name: scene, run: async (o) => {
    const p = await openPlayer(ex(scene), { ...o, inputFile: ex(scene.replace(/\.kiln$/, '.input')) });
    try { await p.page.eval(`kiln.runTo(${tick})`); } finally { await p.close(); }
  } });
}
// The pictures browser.test.ts takes: 2D, and 3D by WebGPU (kiln.shot) and WebGL2.
const shot = (name: string, scene: string, extra: LookOptions): Item => ({ name, run: async (o) => { await look(ex(scene), { ...o, ...extra }); } });
items.push(shot('look maze', 'maze.kiln', {}), shot('look garden', 'garden.kiln', {}),
  shot('look arena3d 120', 'arena3d.kiln', { tick: 120, inputFile: ex('arena3d.input') }),
  shot('look arena3d webgl2', 'arena3d.kiln', { tick: 120, inputFile: ex('arena3d.input'), query: 'renderer=webgl2' }),
  shot('look arena3d webgpu', 'arena3d.kiln', { query: 'renderer=webgpu' }),
  shot('look gallery3d webgl2', 'gallery3d.kiln', { tick: 10, inputFile: ex('gallery3d.input'), query: 'renderer=webgl2' }),
  shot('look gallery3d webgpu', 'gallery3d.kiln', { tick: 10, inputFile: ex('gallery3d.input'), query: 'renderer=webgpu' }));
// screen.test.ts (tests/screenpic.ts agree): the game's entry scene, then a later tick of its play scene.
for (const [name, scene, input, tick] of [['S2-1', 'race.kiln', 'race.input', 300], ['S2-3', 'race.kiln', 'race.input', 420], ['S1-2', 'main.kiln', 'main.input', 120], ['S4-1', 'main.kiln', 'main.input', 6]] as const) {
  const dir = game(name), entry = (await Game.open(dir)).entry;
  items.push({ name: `${name} ${entry}`, run: async (o) => { await look(join(dir, entry), o); } });
  items.push({ name: `${name} ${scene}@${tick}`, run: async (o) => { await look(join(dir, scene), { ...o, tick, inputFile: join(dir, input) }); } });
}
// Mixed: a picture or game after every three examples, so that any stretch of opens has all kinds.
const pictures = items.splice(0);
examples.forEach((e, i) => { items.push(e); if (i % 3 === 2 && pictures.length) items.push(pictures.shift()!); });
items.push(...pictures);

const workers = Array.from({ length: burn }, () => new Worker('for (;;) {}', { eval: true }));
let browser: Browser | undefined, ofBrowser = 0;
const fresh = async (): Promise<Browser> => { const was = browser; browser = undefined; ofBrowser = 0; await was?.close().catch(() => {}); return browser = await launch({ args: GPU_SWITCHES }); };
const chrome = findChrome();
let agent = '';
try {
  const b = await launch({ args: GPU_SWITCHES }), p = await b.open('about:blank');
  agent = await p.eval<string>('navigator.userAgent');
  await b.close();
} catch (e) { agent = `unknown: ${(e as Error).message.split('\n')[0]}`; }
note({ info: { mode, burn, opens, items: items.length, cpus: cpus().length, cpu: cpus()[0]?.model, memGB: +(totalmem() / 2 ** 30).toFixed(1), platform: process.platform, node: process.version, chrome, agent } });
console.log(`playerstart: ${mode} burn=${burn} opens=${opens} items=${items.length} cpus=${cpus().length} chrome=${chrome} ${agent}`);

const began = Date.now();
let failures = 0, done = 0;
const env = tcpEnv();
const tcp = (why: string, seq: number, extra?: object): void => {
  const s = tcpSample(env.dynamic);
  appendFileSync(out, `${JSON.stringify({ bench: 'tcp', why, seq, s: Math.round((Date.now() - began) / 100) / 10, ...extra, ...s })}\n`);
  if (s.error && why !== 'fail') console.log(`playerstart: tcp sample failed: ${s.error}`);
};
tcp('start', 0, { env });
console.log(`playerstart: tcp ${JSON.stringify(env)}`);
for (; done < opens; done++) {
  if (minutes && Date.now() - began > minutes * 60000) { console.log(`playerstart: stopped at ${minutes} min`); break; }
  const item = items[done % items.length];
  const t = performance.now();
  try {
    if (mode !== 'own' && (!browser || (mode === 'shared-keep' && ofBrowser >= 90))) await fresh();
    ofBrowser++;
    await item.run(mode === 'own' ? {} : { browser, closePage: mode === 'shared-close' });
  } catch (e) {
    failures++;
    const message = e instanceof Error ? e.message : String(e);
    console.log(`FAIL #${done + 1} ${item.name} after ${Math.round(performance.now() - t)} ms:\n${message}\n`);
    note({ error: { n: done + 1, item: item.name, ms: Math.round(performance.now() - t), message } });
    tcp('fail', done + 1);
    // A shared browser that no longer opens a page is replaced, so one crash does not fail the rest.
    if (browser) try { const p = await browser.open('about:blank'); await p.eval('1'); await p.close(); } catch { console.log('playerstart: the browser no longer answers; a new one'); await fresh().catch(() => {}); }
  }
  if ((done + 1) % 200 === 0) tcp('every', done + 1);
  if ((done + 1) % 25 === 0) console.log(`playerstart: ${done + 1}/${opens} failures=${failures} ${Math.round((Date.now() - began) / 1000)} s`);
}
tcp('end', done);
await browser?.close().catch(() => {});
await Promise.all(workers.map((w) => w.terminate()));

const starts = readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.bench);
const totals = starts.map((r) => r.total as number).sort((x, y) => x - y);
const q = (p: number): number => totals.length ? totals[Math.min(totals.length - 1, Math.floor(p * totals.length))] : NaN;
const summary = { opens: done, starts: starts.length, failures, startFailures: starts.filter((r) => !r.ok).length, p50: q(0.5), p95: q(0.95), max: totals.at(-1) ?? NaN, seconds: Math.round((Date.now() - began) / 1000) };
note({ summary });
console.log(`playerstart summary: mode=${mode} burn=${burn} opens=${summary.opens} failures=${failures} (start ${summary.startFailures}) total ms p50=${summary.p50} p95=${summary.p95} max=${summary.max} in ${summary.seconds} s -> ${out}`);
process.exit(0);
