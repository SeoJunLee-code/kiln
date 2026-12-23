// One call: the game is written, judged, looked at, and all that is known of it comes back at once. For an AI that makes a game of one file
// (src/page/guide.ts), over MCP (src/page/tool.ts) or as `kiln go DIR`.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { launch } from '../chrome.ts';
import type { Browser } from '../chrome.ts';
import { decodePng, encodePng } from '../png.ts';
import { backendOf, pageFiles } from './build.ts';
import type { Judged, Missed, Shot } from './judge.ts';
import { keyOf, KEYS } from './kit.ts';
import { ready } from './words.ts';
import type { Ask } from './worker.ts';

export interface Went { text: string; /** 0: nothing wrong was found; 1: something was; 2: it does not run. */ code: number; image?: Buffer }
const EXT = import.meta.url.slice(import.meta.url.lastIndexOf('.'));

/** A thread that answers one question at a time; what is not answered in time ends with it. */
class Thread {
  private w: Worker; private up: Promise<unknown>;
  constructor(backend: string) { this.w = new Worker(new URL(`./worker${EXT}`, import.meta.url), { workerData: { backend }, stdout: true }); this.up = new Promise((ok, no) => { this.w.once('message', ok); this.w.once('error', no); }); this.up.catch(() => {}); this.w.unref(); }
  async ask<T>(a: Ask, ms: number): Promise<T | undefined> {
    await this.up;
    return new Promise((ok, no) => { const late = setTimeout(() => { this.end(); ok(undefined); }, ms); this.w.removeAllListeners('error'); this.w.once('message', (m) => { clearTimeout(late); ok(m as T); }); this.w.once('error', (e) => { clearTimeout(late); no(e); }); this.w.postMessage(a); });
  }
  end(): void { void this.w.terminate(); }
}

/** Real Chrome, for pictures and for the page itself. Kept between calls by a server. */
export class Eyes {
  private browser: Promise<Browser> | undefined; private server: Server | undefined; private port = 0; private files = new Map<string, string | Buffer>();
  start(): void { if (!this.browser) { this.browser = launch({ args: ['--enable-unsafe-swiftshader'] }); this.browser.catch(() => {}); } }
  private async at(files: Map<string, string | Buffer>): Promise<string> {
    this.files = files;
    if (!this.server) { this.server = createServer((q, r) => { const path = (q.url ?? '/').split('?')[0].slice(1) || 'index.html', d = this.files.get(path); if (d === undefined) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': path.endsWith('.html') ? 'text/html' : /\.m?js$/.test(path) ? 'text/javascript' : path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', 'cache-control': 'no-store' }); r.end(d); }); await new Promise<void>((ok) => this.server!.listen(0, '127.0.0.1', ok)); this.server.unref(); this.port = (this.server.address() as { port: number }).port; }
    return `http://127.0.0.1:${this.port}/`;
  }
  /** Moments of the game side by side, painted by the browser as the player's is: four at half their size, or six at a third. */
  async sheet(files: Map<string, string | Buffer>, shots: Shot[]): Promise<Buffer> {
    const cols = shots.length > 4 ? 3 : 2, w = 960 / cols, h = w * 9 / 16, high = Math.ceil(shots.length / cols) * h, all = new Map(files);
    all.set('shots.json', JSON.stringify(shots));
    all.set('sheet.html', `<!doctype html><body style="margin:0;background:#555"><script type="module">
import { again, letters, solidsOn } from './engine/web/page.js';
await letters();
const shots = await (await fetch('./shots.json')).json(), all = document.createElement('canvas'), c = all.getContext('2d'), W = ${w}, H = ${h}; all.width = 960; all.height = ${high}; all.style.display = 'block'; document.body.append(all);
const back = document.createElement('canvas'), solids = solidsOn(back);
shots.forEach((s, i) => { const x = (i % ${cols}) * W, y = Math.floor(i / ${cols}) * H, front = document.createElement('canvas'); front.width = W * 2; front.height = H * 2; const f = front.getContext('2d'); f.scale(W / 480, W / 480); c.fillStyle = '#000'; c.fillRect(x, y, W - 1, H - 1); c.imageSmoothingQuality = 'high';
  if (s.eye) { solids(s.solids, s.eye, new Map(s.meshes), W * 2, H * 2); c.drawImage(back, x, y, W - 1, H - 1); } again(f, s.calls); c.drawImage(front, x, y, W - 1, H - 1);
  const of = s.of.length > W / 6 ? s.of.slice(0, W / 6 - 2) + '..' : s.of; c.font = '11px sans-serif'; c.fillStyle = '#000b'; c.fillRect(x, y + H - 14, c.measureText(of).width + 8, 14); c.fillStyle = '#fff'; c.fillText(of, x + 4, y + H - 3); });
document.body.dataset.done = 1;
</script>`);
    const b = await this.browser!, page = await b.open(`${await this.at(all)}sheet.html`, { width: 960, height: high });
    try { await page.eval(`new Promise((ok, no) => { const t = Date.now(), f = () => document.body.dataset.done ? ok(1) : Date.now() - t > 8000 ? no(new Error('the picture was not painted')) : setTimeout(f, 10); f(); })`); const e = page.errors(); if (e.length) throw new Error(e[0]); return encodePng(decodePng(await page.screenshot())); } finally { await page.close(); }
  }
  /** What the page itself holds after some steps with some keys. */
  async state(files: Map<string, string | Buffer>, seed: number, steps: number, keys: [string, number, number][]): Promise<string> {
    const b = await this.browser!, page = await b.open(`${await this.at(files)}?seed=${seed}&steps=${steps}&keys=${keys.map((k) => k.join(':')).join(',')}`, { width: 960, height: 540 });
    // A page that says nothing is asked now and then whether something broke in it.
    try { for (let n = 0; n < 5; n++) { const said = await page.eval<string>(`new Promise((ok) => { const t = Date.now(), f = () => { const d = document.body.dataset; if (d.error) ok('error ' + d.error); else if (d.state) ok(d.state); else if (Date.now() - t > 2000) ok('late'); else setTimeout(f, 10); }; f(); })`); if (said !== 'late') return said; const wrong = page.errors(); if (wrong.length) return `error ${wrong[0]}`; } return 'late'; } finally { await page.close(); }
  }
  async end(): Promise<void> { try { await (await this.browser)?.close(); } catch { /* it never started */ } this.server?.close(); this.browser = this.server = undefined; }
}

/** The program that checks the game with nobody watching. */
const VERIFY = '#!/bin/sh\n# Plays the game and runs its checks (Kiln). 0: nothing wrong was found.\ncd "$(dirname "$0")" && exec kiln go . --verify\n';

export function write(dir: string, o: { code?: string; edits?: { old: string; new: string }[] }): string | undefined {
  const file = join(dir, 'game.js'); mkdirSync(dir, { recursive: true });
  let src = o.code ?? (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
  if (src === undefined) return `there is no ${file} yet: give code`;
  for (const [i, e] of (o.edits ?? []).entries()) { const n = e.old ? src.split(e.old).length - 1 : 0; if (n !== 1) return `edit ${i + 1}: its old text is there ${n} times, must be once: ${JSON.stringify(e.old.slice(0, 60))} (nothing was written)`; const at: number = src.indexOf(e.old); src = src.slice(0, at) + e.new + src.slice(at + e.old.length); }
  if (o.code !== undefined || o.edits?.length) writeFileSync(file, src);
  if (!existsSync(join(dir, 'verify'))) { writeFileSync(join(dir, 'verify'), VERIFY); chmodSync(join(dir, 'verify'), 0o755); }
  return undefined;
}

const SEED = 7, STEPS = 240;
/** Judge what is in the folder. `slips`: how long to look for what the checks would not notice, in ms (0: not at all; left out: what is left of four seconds, and one at least). */
export async function go(dir: string, o: { eyes?: Eyes; picture?: boolean; slips?: number; page?: boolean } = {}): Promise<Went> {
  const began = performance.now(), src = readFileSync(join(dir, 'game.js'), 'utf8'), lines = src.split('\n'), at = (n: number): string => { const t = (lines[n - 1] ?? '').trim(); return `${n}: ${t.length > 100 ? `${t.slice(0, 98)}..` : t}`; };
  const backend = backendOf(src), threads = Array.from({ length: Math.max(2, Math.min(8, availableParallelism())) }, () => new Thread(backend)), said: string[] = [];
  try {
    const j = await threads[0].ask<Judged>({ kind: 'judge', src, ms: o.slips === 0 ? 60000 : 10000 }, o.slips === 0 ? 120000 : 20000);
    if (!j) return { text: `BROKEN  it does not come to an end within ${o.slips === 0 ? 120 : 20} s`, code: 2 };
    if ('error' in j) return { text: `BROKEN  ${String(j.error)}`, code: 2 };
    if (j.broken) return { text: `BROKEN  ${j.broken.why}${j.broken.line ? `\n  ${at(j.broken.line)}` : ''}`, code: 2 };
    const keys = [...new Set(ready(src, false).words.flatMap((w, i, all) => (w.k === 's' && /^(on|hit)$/.test(all[i - 2]?.t ?? '') ? [keyOf(w.t.slice(1, -1))] : [])))].filter((k) => KEYS.includes(k) && k !== 'escape').slice(0, 6);
    const script: [string, number, number][] = [['enter', 1, 3], ...keys.map((k, i): [string, number, number] => [k, 10 + i * 17, 24 + i * 17 + i])], files = pageFiles(src);
    const part = (is: (of: string) => boolean): Shot[] => j.shots.filter((s) => is(s.of)), usual = (of: string): boolean => /^(title|over|play, |where line)/.test(of);
    const shots = [...part((of) => /^where line/.test(of)), ...part((of) => of === 'title'), ...part((of) => /^play/.test(of)), ...part((of) => of === 'over'), ...part((of) => !usual(of))].slice(0, 6), wants = !!o.eyes && o.picture !== false && shots.length > 0;
    let blind = '';
    const looks = (async (): Promise<Buffer | undefined> => {
      if (!o.eyes || (!wants && o.page === false)) return undefined;
      const image = wants ? await o.eyes.sheet(files, shots) : undefined;
      // How wide words are is each machine's own: a game that measures them may stand elsewhere here and there, and is not wrong for it.
      if (o.page !== false) { const [there, here] = [await o.eyes.state(files, SEED, STEPS, script), await threads[0].ask<string>({ kind: 'state', src, seed: SEED, steps: STEPS, keys: script }, 5000)]; if (there.startsWith('error')) j.own.push({ name: 'the page runs in a browser', line: 0, ok: false, why: there, steps: STEPS }); else if (there === 'late') blind = 'NOT CHECKED: whether the page runs in a browser (it did not answer within 10 s)'; else if (typeof here === 'string' && there !== here && !/\bmeasureText\b/.test(src)) j.own.push({ name: 'the page plays as the checks do', line: 0, ok: false, why: `after ${STEPS} steps a browser is elsewhere than the checks: ${firstOdd(here, there)}`, steps: STEPS }); }
      return image;
    })();
    let seen = 0; looks.then(() => { seen = performance.now() - began; }, () => {});
    const parts = threads.length - 1, ms = o.slips ?? Math.max(1000, 4000 - (performance.now() - began)), found = ms && j.checks.length ? (await Promise.all(threads.slice(1).map((t, part) => t.ask<{ tried: number; caught: number; same: number; missed: Missed[] }>({ kind: 'missed', src, judged: { ...j, shots: [] }, part, parts, ms }, ms + 3000)))).filter((x) => x && !('error' in x)) : [];
    let image: Buffer | undefined;
    try { image = await looks; } catch (e) { blind = `no picture: ${(e as Error).message.split('\n')[0]}`; }
    const bad = [...j.checks, ...j.own].filter((c) => !c.ok && !c.note), notes = [...j.checks, ...j.own].filter((c) => c.note), sum = (f: (x: { tried: number; caught: number; same: number }) => number): number => found.reduce((a, x) => a + f(x!), 0), tried = sum((x) => x.tried - x.same), caught = sum((x) => x.caught);
    for (const c of bad) said.push(`WRONG  ${c.name}: ${c.why}${c.at || c.line ? `\n  ${at(c.at || c.line)}` : ''}`);
    said.push(bad.length ? `${j.checks.filter((c) => c.ok).length} of ${j.checks.length} checks hold.` : `Nothing wrong found: ${j.checks.filter((c) => c.ok).length} checks hold${j.checks.length ? '' : ' (there are none)'}, random keys break nothing.`);
    for (const c of notes) said.push(c.note === 'late' ? `NOT CHECKED: ${c.name}: ${c.why}` : `LOOK: ${c.why}`);
    if (j.checks.length < 1) said.push('NOT CHECKED: anything the request says. Write a check for each of its sentences.');
    if (tried) {
      const all = found.flatMap((x) => x!.missed).filter((m) => m.rank).sort((a, b) => b.rank - a.rank || b.other - a.other || a.line - b.line), seen = new Set<number>(), top = all.filter((m) => !seen.has(m.line) && seen.add(m.line)).slice(0, 6), pale = tried - caught - all.length;
      said.push(`${caught} of ${tried - pale} slips put into the game on purpose were noticed by a check.${top.length ? ' NOT CHECKED, these were not:' : ''}`, ...top.map((m) => `  ${m.line}: ${m.how}  in  ${m.near}`));
    }
    else if (ms && j.checks.some((c) => c.ok)) said.push('NOT CHECKED: whether the checks would notice a slip in the game (no time was left to try one that shows).');
    if (process.env.KILN_PAGE_TIMES) said.push(`judge ${Math.round(j.ms)} ms, slips ${Math.round(ms)} ms, picture and page ${Math.round(seen)} ms`);
    if (blind) said.push(blind);
    said.push(`(${((performance.now() - began) / 1000).toFixed(1)} s)`);
    return { text: said.join('\n'), code: bad.length ? 1 : 0, image };
  } finally { for (const t of threads) t.end(); }
}
const firstOdd = (a: string, b: string): string => { let i = 0; while (a[i] === b[i]) i++; return `${a.slice(Math.max(0, i - 24), i + 12)} | ${b.slice(Math.max(0, i - 24), i + 12)}`; };
