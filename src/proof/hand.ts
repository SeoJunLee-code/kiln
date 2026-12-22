// One thread that plays a game's cases, as they are or with one line changed, and says which expects did not hold.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { evalTick, finish, lastTick, parseExpects } from '../expect.ts';
import type { Expect } from '../expect.ts';
import { loadMods } from '../load.ts';
import { freeLink, loadBackend, physicsOf } from '../physics.ts';
import { run, splitInput } from '../run.ts';
import type { Mods } from '../run.ts';
import { parseScene } from '../scene.ts';
import type { World } from '../world.ts';
import { counted, tick } from './loops.ts';
import { apply } from './mends.ts';
import type { Change } from './mends.ts';
import { open } from './plays.ts';
import type { Case } from './plays.ts';

export interface Failed { line: number; tick: number; note: string }
export interface Played { case: number; failed: Failed[]; error?: string }
export interface Job {
  id: number;
  /** `right`: the cases as they are, with the script lines they ran. `mend`: does `put` make the expect `first` hold, and then does every one of `cases` hold? */
  what: 'right' | 'mend';
  cases: number[]; put?: Change; first?: { case: number; line: number }; until: number;
}
export interface Reply { id: number; played: Played[]; lines?: Record<number, Record<string, number[]>>; flips?: boolean; mends?: boolean }

const { dir, tmp, beat, n: mine } = workerData as { dir: string; tmp: string; beat: Int32Array; n: number };
/** Says that this thread is getting on: one that stops saying so is ended. */
const on = (): void => void Atomics.add(beat, 0, 1);
const game = open(dir);
class Stop extends Error {}
let made = 0;

/** The scene's scripts. A changed script needs a file of its own: a module is read once by its path. */
async function modsOf(files: Map<string, string>, scene: string, changed?: string): Promise<Mods> {
  if (!changed?.endsWith('.ts')) return loadMods(files.get(scene)!, join(dir, scene));
  const at = join(tmp, `${mine}-${made++}`);
  mkdirSync(at, { recursive: true });
  for (const [f, t] of files) if (f.endsWith('.ts')) writeFileSync(join(at, f), t === game.files.get(f) ? t : counted(t));
  return loadMods(files.get(scene)!, join(at, scene));
}

/** Plays as `run` does (every expect read after every tick), to the last tick an expect names. `line`: only that expect; `stop`: at the first that fails. */
async function play(files: Map<string, string>, c: Case, o: { mods: Mods; line?: number; stop?: boolean; until?: number }): Promise<Played | undefined> {
  const text = files.get(c.scene)!, file = join(dir, c.scene), out: Played = { case: c.id, failed: [] };
  let world: World | undefined, own: Expect[] | undefined, late = false;
  try {
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
    const input = c.input === undefined ? undefined : files.get(c.input)!, raw = input === undefined ? [] : splitInput(input).expects;
    let end = 0, heard = 0;
    const each = (w: World): void => {
      world = w;
      on(); tick();
      if (!own) {
        const every = parseExpects(raw.length ? raw : parseScene(text, c.scene).expects, w, c.from);
        own = o.line === undefined ? every : every.filter((e) => e.line === o.line);
        end = Math.max(lastTick(own), w.tick); heard = w.events.length;
      }
      evalTick(w, own);
      if (o.until !== undefined && performance.timeOrigin + performance.now() > o.until) { late = true; throw new Stop(); }
      if (o.stop && own.some((e) => e.ok === false)) throw new Stop();
      let load: string | undefined;
      for (; heard < w.events.length && load === undefined; heard++) if (w.events[heard].name === 'load' && w.events[heard].a) load = w.events[heard].a;
      if (w.tick >= end || load !== undefined) { finish(own, w, load); throw new Stop(); }
    };
    // It ends by `each`; were it to end before, nothing would have been read, which must never pass for holding.
    try { run(text, { input, inputFile: c.input, file, mods: o.mods, each, ticks: 10_000_000 }); throw new Error('the play ended before its expects were read'); } catch (e) { if (!(e instanceof Stop)) throw e; }
    out.failed = own!.filter((e) => e.ok === false).map((e) => ({ line: e.line, tick: Math.min(e.kind === 'never' ? +(/tick (\d+)/.exec(e.note)?.[1] ?? world!.tick) : e.by, world!.tick), note: e.note }));
  } catch (e) {
    // A game that cannot be read, or throws, holds nothing.
    out.error = (e as Error).message.split('\n')[0];
    out.failed = [{ line: 0, tick: 0, note: out.error }];
  }
  if (world?.physics) freeLink(world);
  return late ? undefined : out;
}

/** Which lines of the game's scripts a play ran, from Node's own count (type-stripped TypeScript keeps its columns). */
async function covered(c: Case): Promise<{ got: Played; lines: Record<string, number[]> }> {
  const s = new Session(), lines: Record<string, number[]> = {};
  s.connect();
  const post = (m: string, p?: object): Promise<any> => new Promise((ok, no) => s.post(m as never, p as never, ((e: Error | null, r: unknown) => (e ? no(e) : ok(r))) as never));
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  const got = (await play(game.files, c, { mods: await modsOf(game.files, c.scene) }))!, cov = await post('Profiler.takePreciseCoverage');
  await post('Profiler.stopPreciseCoverage');
  s.disconnect();
  for (const m of cov.result as { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[]) {
    if (!m.url.startsWith('file:')) continue;
    const path = fileURLToPath(m.url.replace(/[?#].*$/, '')), name = basename(path);
    if (dirname(path) !== dir || !game.files.has(name)) continue;
    const text = game.files.get(name)!, count = new Int32Array(text.length + 1).fill(-1), ran = new Set<number>();
    // Ranges nest: an inner one says better.
    for (const fn of m.functions) for (const r of fn.ranges) count.fill(r.count, r.startOffset, Math.min(r.endOffset, text.length));
    let line = 1;
    for (let i = 0; i < text.length; i++) { if (text[i] === '\n') line++; else if (count[i] > 0 && /\S/.test(text[i])) ran.add(line); }
    lines[name] = [...ran];
  }
  return { got, lines };
}

parentPort!.on('message', async (j: Job) => {
  const r: Reply = { id: j.id, played: [] };
  on();
  if (j.what === 'right') for (const id of j.cases) { const { got, lines } = await covered(game.cases[id]); r.played.push(got); (r.lines ??= {})[id] = lines; } else {
    const k = j.put!, files = new Map(game.files).set(k.file, apply(game.files.get(k.file)!, k)), mods = new Map<string, Mods>();
    const go = async (id: number, line?: number): Promise<boolean> => {
      const c = game.cases[id];
      try { if (!mods.has(c.scene)) mods.set(c.scene, await modsOf(files, c.scene, k.file)); } catch { return false; }
      const p = await play(files, c, { mods: mods.get(c.scene)!, line, stop: true, until: j.until });
      return !!p && !p.failed.length;
    };
    r.flips = await go(j.first!.case, j.first!.line);
    if (r.flips) { r.mends = true; for (const id of j.cases) if (!(await go(id))) { r.mends = false; break; } }
  }
  parentPort!.postMessage(r);
});
