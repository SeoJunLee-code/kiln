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
import { longest, unasked } from '../segments.ts';
import { ONE } from '../fx.ts';
import { parseScene } from '../scene.ts';
import { labelText } from '../sim.ts';
import type { World } from '../world.ts';
import { Late, across, after, drag, gaps, held, lost, shown, within } from './again.ts';
import type { Left, Leg } from './again.ts';
import { counted, tick } from './loops.ts';
import { dead, paused } from './keys.ts';
import { past } from './past.ts';
import { plain, second } from './plain.ts';
import { apply } from './mends.ts';
import type { Change } from './mends.ts';
import { firstInput, open, usesOf } from './plays.ts';
import type { Case } from './plays.ts';

export interface Failed { line: number; tick: number; note: string }
/** `sig`: what a person could have noticed of the play by its end. `events`: with the tick each came by and whose it was. */
export interface Played { case: number; failed: Failed[]; error?: string; sig?: string; ticks: number; opened?: string; events: [tick: number, name: string, whose: string][] }
export interface Job {
  id: number;
  /** `right`: the cases as they are, with the script lines they ran. `mend`: does `put` make the expect `first` hold, and then
   *  does every one of `cases` hold? `still`: with nothing pressed. `copy`: with `put`, does an expect fail, and is a play another
   *  one than `sigs`? `again`: one case, looked at after its end and its restarts; more, one after another; `to`: into that scene. */
  what: 'right' | 'mend' | 'still' | 'copy' | 'again';
  cases: number[]; put?: Change; first?: { case: number; line: number }; until: number;
  sigs?: Record<number, string>; to?: string; /** with `to`, further on in the game: what of the first case does it not take over? The others are of the same scene */ on?: boolean; ends?: { over: number; others: string[] }; /** with `again`: only these keys, held; or only the gaps in the walls */ hold?: string[]; gaps?: boolean; /** with `again`: only a drag, by a place found on the screen */ drag?: boolean; /** with `again` and `to`: the first so many cases are a way that ends in `to`, and what is read past each load of it is told; the others are of the first one's scene */ past?: number; /** with `again`: the first so many, all of one scene, are held against the keys its texts name; `digits`: 1 to 9 are keys as well */ says?: number; digits?: boolean; /** with `again`: only a pause */ pause?: boolean; /** with `again`: only what is wrong whatever was asked for */ plain?: boolean; /** with `again`: a way that comes back to the scene of this one */ second?: number; /** buttons that are tapped where no play goes on: -1 among `cases` is the first of them, -2 the second */ taps?: { scene: string; name: string }[]; /** with `again`: it ends at `until`, wherever it is, and is `late` */ strict?: boolean; /** with `past`: told from this one of them on; no play comes to the first of them */ from?: number; loose?: boolean; /** with `past`: after those, in this scene, this button is tapped */ press?: { scene: string; name: string }; /** how long each case is, by its expects */ lasts?: number[];
}
export interface Reply { id: number; played: Played[]; lines?: Record<number, Record<string, number[]>>; flips?: boolean; mends?: boolean; /** with `mends`: the `sig` of each case played */ sigs?: Record<number, string>; noticed?: boolean; changed?: boolean; late?: boolean; left?: Left[] }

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

/** What moves: its place is part of the play. What stands still all the time is only somewhere. */
const MOVES = ['vel', 'ctrl', 'pace', 'rigid', 'car', 'drive', 'body', 'push', 'nav'];
const placeOf = (w: World, id: number): string => { const p = w.get(id, 'pos'); return p ? `${p.x} ${p.y} ${p.z}` : ''; };
const boxOf = (w: World, id: number): number[] => { const b = w.get(id, 'box'); return b ? [b.w as number, b.h as number, b.d as number] : []; };
/** What happened, what is read, what is there, and where that which moves is; `all`: where everything is, and how large. */
function seen(w: World, start: Map<number, string>, all = false): string {
  let h = 0x811c9dc5;
  const add = (s: string): void => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); h = Math.imul(h ^ 124, 0x01000193); };
  for (const e of w.events) add(`${e.tick} ${e.name} ${e.a} ${e.b}`);
  w.names.forEach((name, id) => { if (name != null) add(`${name} ${all ? boxOf(w, id).join(' ') : ''} ${all || placeOf(w, id) !== start.get(id) || MOVES.some((c) => w.has(id, c)) ? placeOf(w, id) : ''} ${w.has(id, 'label') ? labelText(w, id) : ''} ${w.get(id, 'tiles')?.rows ?? ''}`); });
  return `${w.tick} ${(h >>> 0).toString(16)}`;
}

/** The tick of the last key of an input. */
const lasts = (input = ''): number => Math.max(0, ...[...input.matchAll(/^\s*(\d+)\s/gm)].map((m) => +m[1]));
/** Plays as `run` does (every expect read after every tick), to the last tick an expect names, and through the scenes of its input. `mods`: a scene's scripts; `line`: only that expect; `stop`: at the first that fails; `keys` false: with nothing pressed; `all`: `sig` tells where what stands still is, too. */
async function play(files: Map<string, string>, c: Case, o: { mods: (scene: string) => Promise<Mods>; line?: number; stop?: boolean; keys?: boolean; all?: boolean; until?: number }): Promise<Played | undefined> {
  const out: Played = { case: c.id, failed: [], ticks: 0, events: [] }, sigs: string[] = [], given = c.input === undefined ? undefined : files.get(c.input)!;
  let late = false, kept: string | undefined;
  for (const [i, p] of (c.parts ?? [{ scene: c.scene, text: given, more: false, own: false }]).entries()) {
    const text = files.get(p.scene) ?? '', file = join(dir, p.scene), start = new Map<number, string>(), from = c.parts && !p.own ? p.scene : c.from;
    let world: World | undefined, own: Expect[] | undefined, load: string | undefined;
    try {
      await loadBackend(physicsOf(text), file, text, async (q) => new Uint8Array(readFileSync(join(dir, q))));
      const raw = p.text === undefined ? [] : splitInput(p.text).expects;
      const input = o.keys === false ? p.text?.split('\n').map((l) => (/^\s*(expect\b|#)/.test(l) ? l : '')).join('\n') : p.text, scene = p.own && !raw.length ? unasked(text) : text;
      let end = 0, heard = 0;
      const base = out.events.length, each = (w: World): void => {
        world = w;
        on(); tick();
        if (!own) {
          const every = parseExpects(raw.length ? raw : parseScene(scene, p.scene).expects, w, from);
          own = o.line === undefined ? every : every.filter((e) => e.line === o.line);
          // Without an expect it is played as long as its keys go, and a second more.
          end = Math.max(every.length ? lastTick(own) : lasts(p.text) + w.hz, w.tick); heard = w.events.length;
          w.names.forEach((n, id) => { if (n != null) start.set(id, placeOf(w, id)); });
        }
        while (out.events.length - base < w.events.length) { const e = w.events[out.events.length - base]; out.events.push([w.tick, e.name, e.a]); }
        evalTick(w, own);
        if (o.until !== undefined && performance.timeOrigin + performance.now() > o.until) { late = true; throw new Stop(); }
        if (o.stop && own.some((e) => e.ok === false)) throw new Stop();
        for (; heard < w.events.length && load === undefined; heard++) if (w.events[heard].name === 'load' && w.events[heard].a) load = w.events[heard].a;
        // Another part follows: `run` ends at the load, and hands on what is kept.
        if (load !== undefined || (!p.more && w.tick >= end)) { finish(own, w, load); if (!p.more) throw new Stop(); }
      };
      // It ends by `each`; were it to end before, nothing would have been read, which must never pass for holding.
      try {
        const r = run(scene, { input, inputFile: c.input, file, mods: await o.mods(p.scene), each, kept, ticks: p.more ? longest(p.text!, raw.length ? p.text! : scene) : 10_000_000 });
        if (!p.more) throw new Error('the play ended before its expects were read');
        kept = r.kept;
      } catch (e) { if (!(e instanceof Stop)) throw e; }
      out.failed = own!.filter((e) => e.ok === false).map((e) => ({ line: e.line, tick: Math.min(e.kind === 'never' ? +(/tick (\d+)/.exec(e.note)?.[1] ?? world!.tick) : e.by, world!.tick), note: e.note }));
      out.ticks += world!.tick;
      out.opened ??= world!.events.find((e) => e.name === 'load' && e.a)?.a;
      if (!out.failed.length) sigs.push(seen(world!, start, o.all));
      const next = c.parts?.[i + 1]?.scene;
      if (p.more && !out.failed.length && !late && load !== next) throw new Error(`the input goes on in '${next}', which ${p.scene} does not load`);
    } catch (e) {
      // A game that cannot be read, or throws, holds nothing.
      out.error = (e as Error).message.split('\n')[0];
      out.failed = [{ line: 0, tick: 0, note: out.error }];
    }
    if (world?.physics) freeLink(world);
    if (late || out.failed.length) break;
  }
  if (!out.failed.length) out.sig = sigs.join(' ');
  return late ? undefined : out;
}

/** One scene of a play that goes through several, without the expects. */
async function leg(scene: string, input?: string): Promise<Leg> { // `input`: its text
  const text = game.files.get(scene)!, file = join(dir, scene);
  await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
  return { scene, text, file, mods: await modsOf(game.files, scene), input: input === undefined ? undefined : input.split('\n').map((l) => (/^\s*(expect\b|#)/.test(l) ? '' : l)).join('\n') };
}

/** Which lines of the game's scripts a play ran, from Node's own count (type-stripped TypeScript keeps its columns). */
async function covered(c: Case): Promise<{ got: Played; lines: Record<string, number[]> }> {
  const s = new Session(), lines: Record<string, number[]> = {};
  s.connect();
  const post = (m: string, p?: object): Promise<any> => new Promise((ok, no) => s.post(m as never, p as never, ((e: Error | null, r: unknown) => (e ? no(e) : ok(r))) as never));
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  const got = (await play(game.files, c, { mods: (s) => modsOf(game.files, s) }))!, cov = await post('Profiler.takePreciseCoverage');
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
  if (j.what === 'right') for (const id of j.cases) { const { got, lines } = await covered(game.cases[id]); r.played.push(got); (r.lines ??= {})[id] = lines; }
  else if (j.what === 'still') for (const id of j.cases) r.played.push((await play(game.files, game.cases[id], { mods: (s) => modsOf(game.files, s), keys: false }))!);
  else if (j.what === 'again') {
    const legs: Leg[] = [];
    for (const [i, id] of j.cases.entries()) { const b = j.taps?.[-1 - id]; legs.push(b ? await leg(b.scene, `5 ${b.name} tap`) : { ...(await leg(game.cases[id].scene, firstInput(game, game.cases[id]))), lasts: j.lasts?.[i] }); }
    const l = legs[0];
    const until = j.until, tick = j.strict ? (): void => { on(); if (performance.timeOrigin + performance.now() > until) throw new Late(); } : on;
    try { r.left = j.says ? dead(legs, j.says, !!j.digits, tick) : j.pause ? paused(legs, tick) : j.second !== undefined ? second(legs, j.second, tick) : j.plain ? await (async () => {
      const { pressesOf, inputFor } = await import('../fuzz.ts'), keys = pressesOf(l.text, { file: l.file, mods: l.mods, scripts: usesOf(l.text).map((u) => game.files.get(u) ?? '').join('\n') });
      return plain(l, [...legs.map((x) => x.input ?? ''), ...Array.from({ length: 6 }, (_, i) => inputFor(i + 1, 600, keys, 0, 600))], keys, tick);
    })() : j.past !== undefined ? past([...legs.slice(0, j.past), ...(j.press ? [await leg(j.press.scene, `5 ${j.press.name} tap`)] : [])], await leg(j.to!), legs.slice(j.past), j.from ?? 0, !!j.loose, on) : j.drag ? drag({ ...l, spots: ((await import('../fuzz.ts')).pressesOf(l.text, { file: l.file, mods: l.mods, scripts: 'pointer' }).spots ?? []).map((s) => s.map((v) => v / ONE)) }, on) : j.gaps ? gaps(l, on) : j.hold ? j.hold.flatMap((k) => held(l, k, on)) : j.to !== undefined && j.on ? lost(l, legs.slice(1), await leg(j.to), on) : j.to !== undefined ? shown(legs, await leg(j.to), on) : legs.length > 1 ? across(legs, on) : [...within(l, (await play(game.files, game.cases[j.cases[0]], { mods: async () => l.mods }))!.ticks, on), ...(j.ends ? after(l, j.ends.over, j.ends.others, on) : []), ...drag(l, on)]; } catch (e) { if (!(e instanceof Late)) throw e; r.late = true; }
  } else {
    const k = j.put!, files = new Map(game.files).set(k.file, apply(game.files.get(k.file)!, k)), mods = new Map<string, Mods>(), of = async (s: string): Promise<Mods> => mods.get(s) ?? mods.set(s, await modsOf(files, s, k.file)).get(s)!;
    const sigs: Record<number, string> = {}, go = async (id: number, line?: number): Promise<boolean> => {
      const c = game.cases[id];
      try { await of(c.scene); } catch { return false; }
      const p = await play(files, c, { mods: of, line, stop: true, all: true, until: j.until });
      if (p?.sig !== undefined && line === undefined) sigs[id] = p.sig;
      return !!p && !p.failed.length;
    };
    if (j.what === 'copy') {
      for (const id of j.cases) {
        const c = game.cases[id];
        try { await of(c.scene); } catch { r.noticed = true; break; }
        const p = await play(files, c, { mods: of, stop: true, until: j.until });
        if (!p) { r.late = true; break; }
        if (p.failed.length) { r.noticed = true; break; }
        if (p.sig !== j.sigs![id]) r.changed = true;
      }
      parentPort!.postMessage(r);
      return;
    }
    r.flips = await go(j.first!.case, j.first!.line);
    if (r.flips) { r.mends = true; for (const id of j.cases) if (!(await go(id))) { r.mends = false; break; } r.sigs = sigs; }
  }
  parentPort!.postMessage(r);
});
