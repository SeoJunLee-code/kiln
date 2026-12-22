// One thread of the proof: plays a case of the game, or of a broken copy of it, and says which
// promises did not hold. A play of a copy stops at the first that fails.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { basename, dirname, join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { evalTick, finish, lastTick, parseExpects } from '../../../src/expect.ts';
import type { Expect } from '../../../src/expect.ts';
import { loadMods } from '../../../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../../../src/physics.ts';
import { run, splitInput } from '../../../src/run.ts';
import type { Mods } from '../../../src/run.ts';
import { KilnFail, parseScene } from '../../../src/scene.ts';
import type { Diag } from '../../../src/scene.ts';
import { labelText } from '../../../src/sim.ts';
import type { World } from '../../../src/world.ts';
import { apply, copiesOf } from './copies.ts';
import type { Copy } from './copies.ts';
import type { Looked } from './look.ts';
import { open } from './plays.ts';
import type { Case } from './plays.ts';

export interface Failed { line: number; tick: number; note: string }
/** `sig`: how the play ended, to tell whether anything changed at all. */
export interface Played { case: number; failed: Failed[]; ticks: number; sig: string; ms: number; error?: string; diags?: Diag[]; saw?: string[] }
/** `only`: of the play, just the expects of this check. `mend`: does `put` make the expect `first` hold, and then every play? */
export interface Job { id: number; what: 'right' | 'still' | 'copy' | 'mend' | 'look'; cases: number[]; copy?: number; put?: Copy; only?: number; first?: { case: number; line: number }; until: number }
export interface Reply { id: number; look?: Looked; flips?: boolean; mends?: boolean; played: Played[]; still?: Played[]; late: boolean; events?: Record<number, string[]>; lines?: Record<number, Record<string, number[]>>; notes?: Record<number, Record<number, { note: string; by: number }>> }

const { dir, tmp, beat } = workerData as { dir: string; tmp: string; beat?: Int32Array };
/** Says that this thread is getting on; one that stops saying it is ended (a copy that loops for ever). */
const on = (): void => { if (beat) Atomics.add(beat, 0, 1); };
const game = open(dir), copies = copiesOf(game.files);
class Stop extends Error {}

/** What a person could have noticed of a play by its end: what happened and when, where things are, what they read and look like. */
function seen(w: World): string {
  let h = 0x811c9dc5;
  const add = (s: string): void => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); h = Math.imul(h ^ 124, 0x01000193); };
  for (const e of w.events) add(`${e.tick} ${e.name} ${e.a} ${e.b}`);
  w.names.forEach((name, id) => {
    if (name == null) return;
    const p = w.get(id, 'pos'), b = w.get(id, 'box'), s = w.get(id, 'sprite');
    add(`${name} ${p ? `${p.x} ${p.y} ${p.z}` : ''} ${b ? `${b.w} ${b.h}` : ''} ${s ? `${s.color} ${s.image} ${s.glyph}` : ''} ${w.has(id, 'label') ? labelText(w, id) : ''} ${w.get(id, 'tiles')?.rows ?? ''}`);
  });
  return `${w.tick} ${(h >>> 0).toString(16)}`;
}

/** What happened in a play, for who reads why it failed: each event's first ticks and how many there were. */
function history(w: World): string[] {
  const m = new Map<string, number[]>();
  for (const e of w.events) (m.get(e.name) ?? m.set(e.name, []).get(e.name)!).push(e.tick);
  return [...m].map(([n, t]) => `${n} at ${t.slice(0, 3).join(', ')}${t.length > 3 ? ` … (${t.length} times)` : ''}`);
}

let made = 0;
async function modsOf(files: Map<string, string>, scene: string, changed?: string): Promise<{ mods: Mods; file: string }> {
  const text = files.get(scene)!;
  if (!changed?.endsWith('.ts')) return { mods: await loadMods(text, join(dir, scene)), file: join(dir, scene) };
  // A script is a module: a copy of it needs a file of its own.
  const at = join(tmp, `${process.pid}-${workerData.n}-${made++}`);
  mkdirSync(at, { recursive: true });
  for (const [f, t] of files) if (f.endsWith('.ts')) writeFileSync(join(at, f), t);
  return { mods: await loadMods(text, join(at, scene)), file: join(at, scene) };
}

/** `keys` false: the same play with nothing pressed. `stop`: at the first expect that fails, or (all) when one of every check has. */
async function play(files: Map<string, string>, c: Case, o: { keys: boolean; stop: boolean | 'all'; mods?: Mods; changed?: string; only?: number; line?: number; all?: boolean; until?: number }): Promise<{ p: Played; late?: boolean; world?: World; expects: Expect[] }> {
  const t0 = performance.now(), out: Played = { case: c.id, failed: [], ticks: 0, sig: '', ms: 0 }, text = files.get(c.scene)!;
  let expects: Expect[] = [], world: World | undefined, late = false;
  try {
    const file = join(dir, c.scene), given = c.input === undefined ? undefined : files.get(c.input)!;
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
    const mods = o.mods ?? (await modsOf(files, c.scene, o.changed)).mods;
    const input = given === undefined || o.keys ? given : given.split('\n').map((l) => (/^\s*(expect\b|#)/.test(l) ? l : '')).join('\n');
    const mine = o.line !== undefined ? new Set([o.line]) : o.stop && !o.all && c.tags.length ? new Set(c.tags.filter((t) => o.only === undefined || t.n === o.only).map((t) => t.line)) : undefined;
    let own: Expect[] | undefined, end = 0, heard = 0;
    const raw = given !== undefined && splitInput(given).expects.length ? splitInput(given).expects : undefined;
    // As `run` plays it (every expect read after every tick, over at the last tick one names or when a scene is loaded),
    // but ended here: `run` closes with a hash of the whole state, which nothing here reads.
    const each = (w: World): void => {
      world = w;
      on();
      if (!own) { const every = parseExpects(raw ?? parseScene(text, c.scene).expects, w, c.from); own = every.filter((e) => !mine || mine.has(e.line)); end = Math.max(lastTick(o.only === undefined && o.line === undefined ? every : own), w.tick); heard = w.events.length; }
      evalTick(w, own);
      if (o.until !== undefined && performance.timeOrigin + performance.now() > o.until) { late = true; throw new Stop(); }
      if (o.stop === 'all' ? c.tags.length && c.tags.every((t) => own!.some((e) => e.ok === false && c.tags.some((x) => x.n === t.n && x.line === e.line))) : o.stop && own.some((e) => e.ok === false)) { expects = own; throw new Stop(); }
      let load: string | undefined;
      for (; heard < w.events.length && load === undefined; heard++) if (w.events[heard].name === 'load' && w.events[heard].a) load = w.events[heard].a;
      if (w.tick >= end || load !== undefined) { finish(own, w, load); expects = own; throw new Stop(); }
    };
    try { run(text, { input, inputFile: c.input, file, mods, each }); } catch (e) { if (!(e instanceof Stop)) throw e; }
    out.ticks = world!.tick;
    out.failed = expects.filter((e) => e.ok === false).map((e) => ({ line: e.line, tick: Math.min(e.kind === 'never' ? +(/tick (\d+)/.exec(e.note)?.[1] ?? out.ticks) : e.by, out.ticks), note: e.note }));
    if (!out.failed.length) out.sig = seen(world!);
    else if (!o.stop) out.saw = history(world!);
  } catch (e) {
    // A copy that cannot be read or throws is one nobody would take for right: every promise of the play is broken.
    out.error = (e as Error).message.split('\n')[0];
    if (e instanceof KilnFail) out.diags = e.diags;
    out.failed = c.tags.map((t) => ({ line: t.line, tick: 0, note: out.error! }));
    if (!out.failed.length) out.failed = [{ line: 0, tick: 0, note: out.error }];
  }
  if (world?.physics) freeLink(world);
  out.ms = performance.now() - t0;
  return { p: out, world, expects, late };
}

/** Which lines of the game's scripts a play ran, from the engine's own count (type-stripped TypeScript keeps its columns). */
async function covered<T>(f: () => Promise<T>): Promise<{ got: T; lines: Record<string, number[]> }> {
  const s = new Session();
  s.connect();
  const post = (m: string, p?: object): Promise<any> => new Promise((ok, no) => s.post(m as never, p as never, ((e: Error | null, r: unknown) => (e ? no(e) : ok(r))) as never));
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  const got = await f(), cov = await post('Profiler.takePreciseCoverage'), lines: Record<string, number[]> = {};
  await post('Profiler.stopPreciseCoverage');
  s.disconnect();
  for (const m of cov.result as { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[]) {
    const name = basename(m.url.split('?')[0]);
    if (!game.files.has(name) || !name.endsWith('.ts') || dirname(m.url).split('/').pop() !== basename(dir)) continue;
    const text = game.files.get(name)!, count = new Int32Array(text.length + 1).fill(-1);
    // Ranges nest: an inner one says better.
    for (const fn of m.functions) for (const r of fn.ranges) count.fill(r.count, r.startOffset, Math.min(r.endOffset, text.length));
    const ran = new Set<number>();
    let line = 1;
    for (let i = 0; i < text.length; i++) { if (text[i] === '\n') line++; else if (count[i] > 0 && /\S/.test(text[i])) ran.add(line); }
    lines[name] = [...new Set([...(lines[name] ?? []), ...ran])];
  }
  return { got, lines };
}

parentPort!.on('message', async (j: Job) => {
  const r: Reply = { id: j.id, played: [], late: false };
  if (j.what === 'look') {
    // Loaded by the one thread that needs it.
    const { look } = await import('./look.ts');
    r.look = await look(dir);
    parentPort!.postMessage(r);
    return;
  }
  const k = j.put ?? (j.copy === undefined ? undefined : copies[j.copy]), files = k ? new Map(game.files) : game.files;
  if (k) files.set(k.file, apply(files.get(k.file)!, k));
  const mods = new Map<string, Mods>();
  if (j.what === 'mend') {
    const go = async (id: number, line?: number): Promise<boolean | undefined> => {
      on();
      const c = game.cases[id];
      if (!mods.has(c.scene)) try { mods.set(c.scene, (await modsOf(files, c.scene, k!.file)).mods); } catch { return false; }
      const { p, late } = await play(files, c, { keys: true, stop: true, mods: mods.get(c.scene), changed: k!.file, line, all: true, until: j.until });
      return late ? undefined : !p.failed.length;
    };
    const first = await go(j.first!.case, j.first!.line);
    r.flips = first === true; r.late = first === undefined;
    if (first) { r.mends = true; for (const id of j.cases) { const ok = await go(id); if (!ok) { r.mends = false; r.late = ok === undefined; break; } } }
    parentPort!.postMessage(r);
    return;
  }
  for (const id of j.cases) {
    on();
    if (performance.timeOrigin + performance.now() > j.until) { r.late = true; break; }
    const c = game.cases[id];
    if (j.what === 'still') { (r.still ??= []).push((await play(files, c, { keys: false, stop: 'all' })).p); continue; }
    if (j.what === 'right') {
      // First with nothing pressed (sieve 2), from a copy of the script: that also has the engine compiled before lines are
      // counted. A function first compiled while they are stays 1.4 times slower for every later play of the thread.
      const uses = /^use\s/m.test(files.get(c.scene)!), used = uses ? [...files.keys()].find((f) => f.endsWith('.ts')) : undefined;
      if (uses) (r.still ??= []).push((await play(files, c, { keys: false, stop: 'all', changed: used })).p);
      const go = (): ReturnType<typeof play> => play(files, c, { keys: true, stop: false }), { got, lines } = uses ? await covered(go) : { got: await go(), lines: {} };
      r.played.push(got.p);
      (r.lines ??= {})[id] = lines;
      (r.events ??= {})[id] = [...new Set(got.world?.events.map((e) => e.name) ?? [])];
      (r.notes ??= {})[id] = Object.fromEntries(got.expects.map((e) => [e.line, { note: e.note, by: e.by }]));
      continue;
    }
    if (!mods.has(c.scene)) try { mods.set(c.scene, (await modsOf(files, c.scene, k?.file)).mods); } catch { /* said by play */ }
    const { p, late } = await play(files, c, { keys: true, stop: true, mods: mods.get(c.scene), changed: k?.file, only: j.only, until: j.until });
    if (late) { r.late = true; break; }
    r.played.push(p);
    if (p.failed.length) break;
  }
  parentPort!.postMessage(r);
});
