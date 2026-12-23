#!/usr/bin/env node
// A layer on Godot, not a part of Kiln: a Godot 4 project is played without a window, frame by frame, by checks written against the lines of
// its request, and what does not hold is said with its place. Nothing in the project is changed or has to be: a copy gets driver.gd.
// It stands alone (Node 24, Godot, on Linux Xvfb), so that a race can hand out this folder by itself. HELP.txt is all an agent has to read.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const HERE = import.meta.dirname;
/** Seconds a check may take. */
const LIMIT = 20;

// ---- What is on the screen ----
export interface Patch { x: number; y: number; w: number; h: number; cx: number; cy: number; area: number }
interface Picture { width: number; height: number; rgba: Uint8Array }
/** Which hues, in degrees, have which name. */
const HUE: Record<string, [number, number]> = { red: [-14, 14], orange: [17, 42], yellow: [42, 68], green: [95, 165], cyan: [175, 209], blue: [209, 253], magenta: [285, 339] }, NAMES = Object.keys(HUE);
const classes = new WeakMap<Picture, Uint8Array>();
/** 0: none, else 1 + the index in NAMES, for every pixel; worked out once a picture. */
function classed(p: Picture): Uint8Array {
  let on = classes.get(p);
  if (on) return on;
  on = new Uint8Array(p.width * p.height);
  const { rgba } = p, of = new Uint8Array(360); for (let h = 0; h < 360; h++) of[h] = 1 + NAMES.findIndex((n) => (h >= HUE[n][0] && h < HUE[n][1]) || h - 360 >= HUE[n][0]);
  for (let i = 0, j = 0; i < on.length; i++, j += 4) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2], max = r > g ? (r > b ? r : b) : g > b ? g : b, min = r < g ? (r < b ? r : b) : g < b ? g : b, d = max - min;
    if (max < 75 || d < max * 0.5) continue;
    on[i] = of[Math.floor(60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) + 360) % 360];
  }
  classes.set(p, on);
  return on;
}
/** Touching pixels of a colour, together, in the picture's own pixels. */
export function patches(p: Picture, colour: string, least = 30): Patch[] {
  const { width: w, height: h, rgba } = p, hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour), name = 1 + NAMES.indexOf(colour), on = new Uint8Array(w * h), out: Patch[] = [], todo: number[] = [];
  if (!hex && !name) throw new Error(`no colour '${colour}': ${NAMES.join(' ')} or '#RRGGBB'`);
  if (hex) {
    const [R, G, B] = hex.slice(1).map((x) => parseInt(x, 16));
    for (let i = 0, j = 0; i < on.length; i++, j += 4) if (Math.abs(rgba[j] - R) <= 16 && Math.abs(rgba[j + 1] - G) <= 16 && Math.abs(rgba[j + 2] - B) <= 16) on[i] = 1;
  } else { const c = classed(p); for (let i = 0; i < on.length; i++) if (c[i] === name) on[i] = 1; }
  for (let s = 0; s < on.length; s++) {
    if (!on[s]) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0, sx = 0, sy = 0;
    todo.push(s); on[s] = 0;
    while (todo.length) {
      const i = todo.pop()!, x = i % w, y = (i - x) / w;
      n++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && on[i - 1]) { on[i - 1] = 0; todo.push(i - 1); }
      if (x < w - 1 && on[i + 1]) { on[i + 1] = 0; todo.push(i + 1); }
      if (y > 0 && on[i - w]) { on[i - w] = 0; todo.push(i - w); }
      if (y < h - 1 && on[i + w]) { on[i + w] = 0; todo.push(i + w); }
    }
    if (n >= least) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / n + 0.5, cy: sy / n + 0.5, area: n });
  }
  return out.sort((a, b) => b.area - a.area);
}

// ---- The project, copied ----
/** What a game takes from the machine, and what the copy takes instead: lines stay lines, so every line number is the game's own. */
const SAME: [RegExp, string][] = [
  [/\bTime\.get_ticks_(m|u)sec\(\)/g, 'GodotCheck.$1sec()'], [/\bTime\.get_unix_time_from_system\(\)/g, 'GodotCheck.unix()'],
  [/\bRandomNumberGenerator\.new\(\)/g, 'GodotCheck.rng()'], [/\b(\w+)\.randomize\(\)/g, '$1.seed = GodotCheck.next_seed()'], [/(?<![\w.])randomize\(\)/g, 'seed(GodotCheck.next_seed())'],
];
/** What is left that can make two runs differ, to be named when they do. */
const OTHER = /\b(Time\.get_(date|time|unix|ticks)\w*|OS\.(get_unique_id|delay_\w+|get_process_id)|Thread\.new|WorkerThreadPool|HTTPRequest|Crypto\.new|load_threaded_request|Engine\.get_frames_per_second|get_instance_id)\b/;

const files = (dir: string, d = dir): string[] => readdirSync(d).filter((f) => !f.startsWith('.')).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(dir, p) : [relative(dir, p)]; });
const TEXT = /\.(gd|tscn|tres|godot|gdshader)$/;
export interface Project { dir: string; copy: string; work: string; text: Record<string, string>; godot: string }

export function ready(dir: string, godot: string, raw = false): Project {
  if (!existsSync(join(dir, 'project.godot'))) throw new Error(`${dir}: no project.godot`);
  const work = join(tmpdir(), `godotcheck-${createHash('sha256').update(resolve(dir)).digest('hex').slice(0, 12)}${raw ? '-raw' : ''}`), copy = join(work, 'game'), all = files(dir), text: Record<string, string> = {};
  mkdirSync(copy, { recursive: true });
  for (const f of files(copy)) if (!all.includes(f)) rmSync(join(copy, f));
  for (const f of all) {
    if (!TEXT.test(f)) { mkdirSync(dirname(join(copy, f)), { recursive: true }); cpSync(join(dir, f), join(copy, f)); continue; }
    let t = text[f] = readFileSync(join(dir, f), 'utf8');
    if (f.endsWith('.gd') && !raw) for (const [from, to] of SAME) t = t.replace(from, to);
    if (f === 'project.godot') { const line = 'GodotCheck="*res://godotcheck_driver.gd"'; t = /^\[autoload\]/m.test(t) ? t.replace(/^\[autoload\].*$/m, `[autoload]\n${line}`) : `${t}\n[autoload]\n${line}\n`; }
    mkdirSync(dirname(join(copy, f)), { recursive: true }); writeFileSync(join(copy, f), t);
  }
  const driver = readFileSync(join(HERE, 'driver.gd'), 'utf8');
  writeFileSync(join(copy, 'godotcheck_driver.gd'), raw ? driver.replace('\tseed(next_seed())', '\tpass') : driver);
  // Pictures, sounds and models have to be brought in once, and class names collected: seconds, and only when there are any.
  const need = [...all.filter((f) => !TEXT.test(f) && existsSync(join(dir, `${f}.import`)) || /\.(png|jpe?g|svg|webp|wav|ogg|mp3|glb|gltf|obj|fbx|blend|ttf|otf|woff2?|csv)$/i.test(f)).map((f) => `${f} ${statSync(join(dir, f)).size}`), ...Object.entries(text).flatMap(([f, t]) => [...t.matchAll(/^class_name\s+\w+/gm)].map((m) => `${f} ${m[0]}`))].join('\n'), mark = join(work, 'imported');
  if (need && (!existsSync(mark) || readFileSync(mark, 'utf8') !== need)) { spawnSync(godot, ['--headless', '--path', copy, '--import'], { stdio: 'ignore', timeout: 180000 }); writeFileSync(mark, need); }
  return { dir, copy, work, text, godot };
}

// ---- The game, played ----
class Wrong extends Error {}
/** One screen for all, apart from any the machine has. */
async function screen(): Promise<{ env: Record<string, string>; close(): void }> {
  if (process.platform !== 'linux') return { env: {}, close() {} };
  const x = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
  const n = await new Promise<string>((ok, no) => { x.on('error', () => no(new Error('no Xvfb: apt-get install xvfb'))); x.on('exit', () => no(new Error('Xvfb ended'))); x.stdio[3]!.once('data', (d: Buffer) => ok(String(d).trim())); });
  return { env: { DISPLAY: `:${n}` }, close: () => { x.kill(); } };
}

export class Game {
  frame = 0;
  /** When its time is up. */
  by = Infinity;
  /** What was done, for the report; and a mark of each picture looked at, to hold two runs against each other. */
  readonly did: string[] = []; readonly marks: string[] = [];
  asked: string[] = [];
  private said = ''; private child?: ChildProcess; private socket?: Socket; private closing = false; private gone?: Error;
  private have: Buffer[] = []; private size = 0; private want?: { n: number; ok(b: Buffer): void; no(e: Error): void };
  private now?: Picture;
  private opens = 0;
  private readonly p: Project; private readonly env: Record<string, string>; private readonly seed: number; readonly out: string; private readonly home: string;
  constructor(p: Project, env: Record<string, string>, seed: number, out: string) { this.p = p; this.env = env; this.seed = seed; this.out = out; this.home = mkdtempSync(join(tmpdir(), 'godotcheck-home-')); }

  private feed(): void { if (!this.want || this.size < this.want.n) return; const w = this.want, all = Buffer.concat(this.have); this.want = undefined; this.have = [all.subarray(w.n)]; this.size -= w.n; w.ok(all.subarray(0, w.n)); }
  private die(why: string): void { this.gone ??= new Wrong(why); const w = this.want; this.want = undefined; w?.no(this.gone); }
  private read(n: number): Promise<Buffer> { return new Promise((ok, no) => { if (this.gone) { no(this.gone); return; } const t = setTimeout(() => this.die('the game does not end its frame (a loop without an end?)'), 15000); this.want = { n, ok: (b) => { clearTimeout(t); ok(b); }, no: (e) => { clearTimeout(t); no(e); } }; this.feed(); }); }
  private say(...c: unknown[]): void { if (this.gone) throw this.gone; if (performance.now() > this.by) throw new Wrong(`still running after ${LIMIT} s`); this.now = undefined; this.socket!.write(`${JSON.stringify(c)}\n`); }

  async open(): Promise<void> {
    this.gone = undefined; this.closing = false; this.have = []; this.size = 0; this.now = undefined;
    await new Promise<void>((ok, no) => {
      const server = createServer((s) => { clearTimeout(t); server.close(); this.socket = s; s.setNoDelay(true); s.on('data', (d: Buffer) => { this.have.push(d); this.size += d.length; this.feed(); }); s.on('error', () => {}); s.on('close', () => { if (!this.closing && this.socket === s) this.die('the game ended by itself'); }); ok(); });
      const t = setTimeout(() => { server.close(); no(new Wrong('Godot did not start the game')); }, 30000);
      server.listen(0, '127.0.0.1', () => {
        this.child = spawn(this.p.godot, ['--path', this.p.copy, '--fixed-fps', '60', '--disable-vsync', '--audio-driver', 'Dummy', '--rendering-method', 'gl_compatibility'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...this.env, GODOTCHECK_PORT: String((server.address() as { port: number }).port), GODOTCHECK_SEED: String(this.seed * 1000 + this.opens++), XDG_DATA_HOME: join(this.home, 'data'), XDG_CONFIG_HOME: join(this.home, 'config') } });
        const child = this.child;
        for (const s of [child.stdout!, child.stderr!]) s.on('data', (d: Buffer) => { this.said += d; });
        child.on('error', (e) => { clearTimeout(t); no(e); });
        child.on('exit', () => { clearTimeout(t); server.close(); if (!this.closing && this.child === child) this.die('the game ended by itself'); no(new Wrong('Godot ended before the game was there')); });
      });
    });
    await this.step(5, true);
  }
  async close(): Promise<void> {
    this.closing = true; const c = this.child;
    if (c && c.exitCode === null && c.signalCode === null) { const off = new Promise<void>((ok) => c.once('close', () => ok())), t = setTimeout(() => c.kill('SIGKILL'), 2000); this.socket?.end(); if (!this.socket) c.kill('SIGKILL'); await off; clearTimeout(t); }
  }
  done(): void { rmSync(this.home, { recursive: true, force: true, maxRetries: 3 }); }
  /** Errors of the game's own scripts, each with its place in the game. */
  errors(): string[] {
    const l = this.said.split('\n'), out: string[] = [];
    l.forEach((x, i) => { const m = /SCRIPT ERROR: (.*)/.exec(x); if (!m) return; const at = l.slice(i + 1, i + 6).map((y) => /res:\/\/([^:)]+):(\d+)/.exec(y)).find((y) => y); const s = `${at ? `${at[1]}:${at[2]} ` : ''}${m[1]}`; if (!out.includes(s)) out.push(s); });
    return out;
  }

  // What a check uses.
  async step(n = 1, quiet = false): Promise<void> { n = Math.max(1, Math.round(n)); this.say('step', n); await this.read(1); this.frame += n; if (!quiet) { const l = this.did.at(-1), m = l && /^(\d+) frames$/.exec(l); if (m) this.did[this.did.length - 1] = `${Number(m[1]) + n} frames`; else this.did.push(`${n} frames`); } }
  async hold(key: string): Promise<void> { this.say('key', key, true); this.did.push(`${key} down`); }
  async release(key: string): Promise<void> { this.say('key', key, false); this.did.push(`${key} up`); }
  async press(key: string, frames = 3): Promise<void> { this.say('key', key, true); await this.step(frames, true); this.say('key', key, false); await this.step(1, true); this.did.push(key); }
  async move(x: number, y: number): Promise<void> { this.say('mouse', x, y, null); await this.step(1, true); }
  async click(x: number, y: number): Promise<void> { await this.move(x, y); this.say('mouse', x, y, true); await this.step(3, true); this.say('mouse', x, y, false); await this.step(1, true); this.did.push(`click ${Math.round(x)},${Math.round(y)}`); }
  async look(save = ''): Promise<Picture> {
    if (this.now && !save) return this.now;
    this.say('look', save); const h = await this.read(8), width = h.readInt32LE(0), height = h.readInt32LE(4), rgba = new Uint8Array(await this.read(width * height * 4));
    if (!save) this.marks.push(`${this.frame} ${createHash('sha1').update(rgba).digest('hex')}`);
    return this.now = { width, height, rgba };
  }
  async seen(colour: string, box?: [number, number, number, number]): Promise<Patch[]> { this.asked = [colour, ...this.asked.filter((c) => c !== colour)].slice(0, 2); const all = patches(await this.look(), colour); return box ? all.filter((p) => p.cx >= box[0] && p.cy >= box[1] && p.cx <= box[2] && p.cy <= box[3]) : all; }
  /** The colour of the pixels round a place, as '#RRGGBB'. */
  async colour(x: number, y: number): Promise<string> { const p = await this.look(), n = [0, 0, 0]; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) for (let c = 0; c < 3; c++) n[c] += p.rgba[(Math.min(p.height - 1, Math.max(0, Math.round(y) + j)) * p.width + Math.min(p.width - 1, Math.max(0, Math.round(x) + i))) * 4 + c]; return `#${n.map((v) => Math.round(v / 9).toString(16).padStart(2, '0')).join('')}`.toUpperCase(); }
  /** A mark of what a box shows: two are equal when it looks the same. */
  async print([x0, y0, x1, y1]: [number, number, number, number]): Promise<string> { const p = await this.look(), h = createHash('sha1'); for (let y = Math.max(0, Math.round(y0)); y < Math.min(p.height, y1); y++) h.update(p.rgba.subarray((y * p.width + Math.round(x0)) * 4, (y * p.width + Math.min(p.width, Math.round(x1))) * 4)); return h.digest('hex').slice(0, 12); }
  async until<T>(f: () => T | Promise<T>, most = 300, every = 2): Promise<T> { for (let n = 0; ; n += every) { const v = await f(); if (v) return v; if (n >= most) throw new Wrong(`still not so after ${n} frames: ${String(f).replace(/\s+/g, ' ').replace(/^(async )?\(\) => /, '').slice(0, 160)}`); await this.step(every); } }
  async restart(): Promise<void> { await this.close(); this.socket = undefined; await this.open(); this.did.push('closed and opened'); }
  async picture(name: string): Promise<void> { await this.look(join(this.out, `${name.replace(/[^\w-]/g, '_')}.png`)); }
  ok(is: unknown, what = 'it'): void { if (!is) throw new Wrong(`not so: ${what}`); }
  eq(got: unknown, want: unknown, what = 'it'): void { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Wrong(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
  near(got: number, want: number, off: number, what = 'it'): void { if (!(Math.abs(got - want) <= off)) throw new Wrong(`${what}: ${Number(got.toFixed(2))}, wanted ${want}${off ? ` (${off} off at most)` : ''}`); }
}

// ---- The checks, and what is said of them ----
interface Asked { lines: number[]; at: number; run(g: Game): Promise<void> }
export interface Result { name: string; lines: number[]; at: number; ok: boolean; why: string; errors: string[]; frame: number; did: string[]; seen: string; asked: string[]; marks: string[]; ms: number; /** Its second run was another. */ differs?: string }

async function load(file: string): Promise<{ checks: Asked[]; skipped: number[] }> {
  const checks: Asked[] = [], skipped: number[] = [], g = globalThis as Record<string, unknown>;
  g.check = (n: number | number[], a: unknown, b?: unknown) => { const run = (typeof a === 'function' ? a : b) as Asked['run'], at = Number(new RegExp(`${basename(file).replaceAll('.', '\\.')}[^:]*:(\\d+)`).exec(new Error().stack ?? '')?.[1] ?? 0); checks.push({ lines: [n].flat(), at, run }); };
  g.skip = (n: number | number[]) => { skipped.push(...[n].flat()); };
  await import(`${pathToFileURL(file).href}?${Date.now()}`);
  return { checks, skipped };
}
async function one(p: Project, c: Asked, name: string, file: string, env: Record<string, string>, seed: number, out: string): Promise<Result> {
  const from = performance.now(), g = new Game(p, env, seed, out), r: Result = { name, lines: c.lines, at: c.at, ok: true, why: '', errors: [], frame: 0, did: g.did, seen: '', asked: [], marks: g.marks, ms: 0 };
  try {
    await g.open(); g.by = performance.now() + LIMIT * 1000; await c.run(g); g.by = Infinity;
  } catch (e) {
    g.by = Infinity; r.ok = false; r.why = (e as Error).message;
    r.at = Number([...((e as Error).stack ?? '').matchAll(new RegExp(`${basename(file).replaceAll('.', '\\.')}[^:]*:(\\d+)`, 'g'))][0]?.[1] ?? c.at);
    if (!(e instanceof Wrong)) r.why = `the check stopped (was what it looks for on the screen?): ${r.why}`;
  }
  r.frame = g.frame;
  try { await g.picture(name); if (!r.ok) { const pic = await g.look(); r.seen = Object.keys(HUE).map((h) => { const s = patches(pic, h); return s.length ? `${h} ${s.length}: ${s.slice(0, 3).map((q) => `${Math.round(q.w)}x${Math.round(q.h)} at ${Math.round(q.cx)},${Math.round(q.cy)}`).join('; ')}${s.length > 3 ? ' ...' : ''}` : ''; }).filter(Boolean).join(' | ') || 'none of the seven colours'; } } catch { /* it is gone: said already */ }
  await g.close(); g.done();
  r.errors = g.errors(); if (r.errors.length) { if (r.ok) r.why = 'an error in the game\'s script'; r.ok = false; }
  r.asked = g.asked; r.ms = performance.now() - from;
  return r;
}

/** Where a colour comes from in the scripts: the lines that write it, and those that use a name it was given. */
export function places(text: Record<string, string>, colours: string[]): string[] {
  const HEX: Record<string, string> = { red: 'FF2020', orange: 'FF9020', yellow: 'FFE020', green: '20D040', cyan: '20D0FF', blue: '3050FF', magenta: 'FF30D0' }, out: string[] = [];
  for (const c of colours) {
    const hex = HEX[c] ?? c.replace('#', ''), named: string[] = [], uses: string[] = [];
    for (const [f, t] of Object.entries(text)) if (f.endsWith('.gd') && !/(^|[/_.-])(self)?(test|verify|check)s?[_.-]/i.test(f)) {
      const l = t.split('\n'), names = l.flatMap((x) => (x.toLowerCase().includes(hex.toLowerCase()) ? [/^(?:const|(?:static )?var)\s+(\w+)/.exec(x)?.[1] ?? ''] : [])).filter(Boolean);
      l.forEach((x, i) => { const has = x.toLowerCase().includes(hex.toLowerCase()), decl = names.some((n) => new RegExp(`(const|var)\\s+${n}\\b`).test(x)); if (has && !decl) named.push(`${f}:${i + 1}  ${x.trim()}`); else if (!decl && names.some((n) => new RegExp(`\\b${n}\\b`).test(x))) uses.push(`${f}:${i + 1}  ${x.trim()}`); });
    }
    out.push(...[...named, ...uses].slice(0, 4).map((x) => `${x.slice(0, 130)}   (${c})`));
  }
  return out;
}
/** Lines that are another than when the check last held. */
export function changed(was: Record<string, string>, now: Record<string, string>): string[] {
  const out: string[] = [];
  for (const f of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (was[f] === now[f]) continue;
    if (was[f] === undefined || now[f] === undefined) { out.push(`${f} ${now[f] === undefined ? 'was there' : 'is new'}`); continue; }
    const a = was[f].split('\n'), b = now[f].split('\n');
    let s = 0, e = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e);
    if (x.length === y.length) y.forEach((l, i) => { if (l !== x[i]) out.push(`${f}:${s + i + 1}  ${l.trim()}   (was: ${x[i].trim()})`); });
    else out.push(`${f}:${s + 1}-${s + Math.max(1, y.length)}  ${y.length} lines instead of ${x.length}${x.length <= 3 ? `   (was: ${x.map((l) => l.trim()).join(' / ')})` : ''}`);
  }
  return out;
}

export interface Report { results: Result[]; ms: number; text: string; bad: number; same: { runs: number; differ: number } }
export async function run(dir: string, o: { godot?: string; checks?: string; request?: string; only?: number[]; seed?: number; /** Every check twice. */ twice?: boolean; /** The game as it is: its own clock and random numbers. */ raw?: boolean; jobs?: number } = {}): Promise<Report> {
  const from = performance.now(), file = resolve(o.checks ?? join(dir, 'checks.mjs')), p = ready(dir, o.godot ?? process.env.GODOT ?? 'godot', o.raw), { checks, skipped } = await load(file), out = join(p.work, 'pictures'), seed = o.seed ?? 1, past = join(p.work, 'held.json');
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const named = checks.map((c, i) => ({ c, name: `${c.lines.join('-')}${checks.findIndex((d) => String(d.lines) === String(c.lines)) === i ? '' : `_${checks.slice(0, i).filter((d) => String(d.lines) === String(c.lines)).length + 1}`}` })).filter((x) => !o.only || x.c.lines.some((l) => o.only!.includes(l)));
  const s = await screen(), results: Result[] = [], same = { runs: 0, differ: 0 };
  const again = async (x: (typeof named)[number], r: Result): Promise<void> => {
    const b = await one(p, x.c, x.name, file, s.env, seed, out), i = r.marks.findIndex((m, n) => m !== b.marks[n]); same.runs++;
    if (i >= 0 || r.marks.length !== b.marks.length || r.ok !== b.ok) { same.differ++; r.differs = `frame ${(r.marks[i] ?? b.marks[r.marks.length] ?? `${r.frame}`).split(' ')[0]}`; }
  };
  try {
    const todo = [...named], done: { x: (typeof named)[number]; r: Result }[] = [];
    // The shortest failure is played a second time, or when all is well the shortest check: a game that is not the same twice cannot be held to anything.
    const work = async (): Promise<void> => { for (let x = todo.shift(); x; x = todo.shift()) { const r = await one(p, x.c, x.name, file, s.env, seed, out); results.push(r); done.push({ x, r }); if (o.twice) await again(x, r); } };
    await Promise.all(Array.from({ length: Math.min(named.length, o.jobs ?? Math.max(2, Math.min(8, availableParallelism()))) }, work));
    if (!same.runs && done.length) { const q = done.sort((a, b) => Number(a.r.ok) - Number(b.r.ok) || a.r.ms - b.r.ms)[0]; await again(q.x, q.r); }
  } finally { s.close(); }
  results.sort((a, b) => a.at - b.at);
  const held = existsSync(past) ? JSON.parse(readFileSync(past, 'utf8')) as Record<string, Record<string, string>> : {}, t: string[] = [], req = o.request ?? [join(dir, 'REQUEST.md'), join(dir, '..', 'REQUEST.md')].find((f) => existsSync(f)), lines = req ? readFileSync(req, 'utf8').split('\n') : [];
  for (const r of results.filter((x) => !x.ok)) {
    t.push(`FAIL line ${r.lines.join(', ')}${lines[r.lines[0] - 1] ? `: ${lines[r.lines[0] - 1].trim().slice(0, 160)}` : ''}`, `  ${basename(file)}:${r.at}  ${r.why}`, ...r.errors.slice(0, 3).map((e) => `  script error: ${e}`), `  at frame ${r.frame}, after ${r.did.slice(-8).join(', ') || 'nothing'}`, ...(r.seen ? [`  on the screen: ${r.seen}`] : []), `  picture: ${join(out, `${r.name}.png`)}`);
    const c = held[r.name] ? changed(held[r.name], p.text) : [];
    if (c.length) t.push('  changed since this last held:', ...c.slice(0, 6).map((x) => `    ${x}`)); else { const at = r.errors.length ? [] : places(p.text, r.asked); if (at.length) t.push('  drawn at:', ...at.map((x) => `    ${x}`)); }
  }
  for (const r of results.filter((x) => x.differs)) t.push(`NOT THE SAME TWICE line ${r.lines.join(', ')}: two runs with the same keys differ from ${r.differs} on.${(() => { const at = Object.entries(p.text).flatMap(([f, x]) => (f.endsWith('.gd') ? x.split('\n').flatMap((l, i) => (OTHER.test(l) ? [`${f}:${i + 1} ${l.trim()}`] : [])) : [])); return at.length ? ` It may come from ${at.slice(0, 4).join('; ')}` : ''; })()}`);
  for (const r of results) if (r.ok) held[r.name] = p.text;
  writeFileSync(past, JSON.stringify(held));
  const need: number[] = []; let fence = false; lines.forEach((l, i) => { if (/^\s*```/.test(l)) fence = !fence; else if (!fence && l.trim() && !l.startsWith('#') && !checks.some((c) => c.lines.includes(i + 1)) && !skipped.includes(i + 1)) need.push(i + 1); });
  if (need.length && !o.only) t.push(`lines of ${basename(req!)} without a check: ${need.join(' ')}`);
  const bad = results.filter((r) => !r.ok || r.differs).length, ms = performance.now() - from;
  t.push(`${results.length - bad} of ${results.length} checks hold, ${(ms / 1000).toFixed(1)} s${ms > 5000 ? ` (the longest: ${[...results].sort((a, b) => b.ms - a.ms).slice(0, 3).map((q) => `line ${q.lines[0]} ${(q.ms / 1000).toFixed(1)}`).join(', ')})` : ''}. Pictures: ${out}`);
  return { results, ms, text: t.join('\n'), bad, same };
}

if (import.meta.main) {
  const a = process.argv.slice(2), of = (n: string): string | undefined => { const i = a.indexOf(n); return i < 0 ? undefined : a.splice(i, 2)[1]; }, only = of('--only'), seed = of('--seed'), checks = of('--checks'), request = of('--request'), dir = a.find((x) => !x.startsWith('--'));
  if (!dir || a.includes('--help')) console.log(readFileSync(join(HERE, 'HELP.txt'), 'utf8'));
  else if (!existsSync(checks ?? join(dir, 'checks.mjs'))) { console.log(`${readFileSync(join(HERE, 'HELP.txt'), 'utf8')}\nThere is no ${join(dir, 'checks.mjs')} yet.`); process.exitCode = 2; } else try {
    const r = await run(resolve(dir), { checks, request, only: only?.split(',').map(Number), seed: seed === undefined ? undefined : Number(seed), twice: a.includes('--twice'), raw: a.includes('--raw') });
    console.log(r.text); process.exitCode = r.bad || !r.results.length ? 1 : 0;
  } catch (e) { console.log(`godotcheck: ${(e as Error).message}`); process.exitCode = 2; }
}
