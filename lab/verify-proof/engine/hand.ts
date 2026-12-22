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
import { hash, labelText } from '../../../src/sim.ts';
import { registry } from '../../../src/world.ts';
import type { World } from '../../../src/world.ts';
import { saidWords, stem } from './about.ts';
import { apply, copiesOf } from './copies.ts';
import type { Copy } from './copies.ts';
import type { Looked } from './look.ts';
import { fields } from './record.ts';
import type { Record_ } from './record.ts';
import type { Sight } from './sight.ts';
import type { Left, Leg } from './again.ts';
import { counted, tick } from './loops.ts';
import { open } from './plays.ts';
import type { Case } from './plays.ts';

/** `self`: it asks for the look of a control that the pointer is on or that is held down, where the player draws an edge of its own (web/player.ts, 'A control under the pointer'): src/screen.ts does not list that, so the state cannot say that nothing shows. */
export interface Failed { line: number; tick: number; note: string; self?: boolean }
/** `sig`: how the play ended, to tell whether anything changed at all. */
export interface Played { case: number; failed: Failed[]; ticks: number; sig: string; /** of the whole state at the end, asked for where a script could keep or read what it must not */ whole?: string; ms: number; error?: string; diags?: Diag[]; saw?: { tick: number; name: string }[]; sight?: Sight[]; /** by tick, the texts on the screen then */ texts?: Record<number, string[]>; /** the scene it opened */ opened?: string; /** things that were there at its start and are not at its end */ left?: string[]; /** of the events the expects ask of: is a text on the screen another after the last of them than just before it? */ after?: Record<string, boolean>; record?: Record_ }
/** `sigs`: how the right plays ended. `only`: of the play, just the expects of this check. `mend`: does `put` make the expect `first` hold, which others of `bad`, and then does every play hold? */
export interface Job { id: number; what: 'right' | 'still' | 'copy' | 'twice' | 'mend' | 'look' | 'again'; cases: number[]; end?: number; /** events of the other end */ others?: string[]; /** when its own end came */ over?: number; copy?: number; put?: Copy; only?: number; /** to its end, whatever fails, with its record */ whole?: boolean; sigs?: Record<number, string>; first?: { case: number; line: number }; bad?: { case: number; line: number }[]; until: number }
export interface Reply { id: number; left?: Left[]; look?: Looked; flips?: boolean; mends?: boolean; turned?: string[]; played: Played[]; still?: Played[]; late: boolean; events?: Record<number, string[]>; lines?: Record<number, Record<string, number[]>>; notes?: Record<number, Record<number, Note>> }
/** How a promise held in the right play. `whole`: what it asks of is a whole number; `counts`: it is a count (of things, or a tally). */
export interface Note { note: string; by: number; op: string; whole: boolean; counts: boolean }

const { dir, tmp, beat, row } = workerData as { dir: string; tmp: string; beat?: Int32Array; row?: number };
/** Says that this thread is getting on; one that stops saying it is ended (a copy that loops for ever). */
const on = (): void => { if (beat) Atomics.add(beat, 0, 1); };
const game = open(dir, row), copies = copiesOf(game.files);
class Stop extends Error {}

/** The ticks whose fields are kept: up to five of those the play's own expects name, and its end. */
function ticksOf(own: Expect[], end: number): Set<number> {
  const t = [...new Set(own.filter((e) => e.kind === 'at' || e.kind === 'count').map((e) => e.by))].sort((a, b) => a - b), n = Math.min(5, t.length);
  return new Set([...Array.from({ length: n }, (_, i) => t[Math.floor((i * (t.length - 1)) / Math.max(1, n - 1))]), end]);
}
/** The ticks to look at: for each check and thing its `at` expects name, the first and the last; not more than eight in a play. */
function picked(own: Expect[], c: Case, w: World): Map<number, { line: number; name: string }[]> {
  const by = new Map<string, Expect[]>(), out = new Map<number, { line: number; name: string }[]>();
  for (const e of own) if (e.kind === 'at') for (const t of c.tags) if (t.line === e.line) (by.get(`${t.n} ${e.path[0]}`) ?? by.set(`${t.n} ${e.path[0]}`, []).get(`${t.n} ${e.path[0]}`)!).push(e);
  // What the row itself names has to be there to be seen as well, before anything is done to it.
  for (const t of c.tags) { const e = own.find((x) => x.line === t.line); if (!e) continue; const said = saidWords(game.rows[t.n]?.text ?? ''); for (const id of w.query('pos', 'box')) { const name = w.names[id]!; if (said.has(stem(name.replace(/[-_].*$/, ''))) && (w.has(id, 'trigger') || w.has(id, 'ctrl') || w.has(id, 'button')) && !by.has(`${t.n} ${name}`)) { by.set(`${t.n} ${name}`, []); (out.get(w.tick + 1) ?? out.set(w.tick + 1, []).get(w.tick + 1)!).push({ line: t.line, name }); } } }
  for (const nth of [0, -1]) for (const es of [...by.values()].filter((x) => x.length)) { const e = es.at(nth)!; if (!out.has(e.by) && out.size >= 8) continue; (out.get(e.by) ?? out.set(e.by, []).get(e.by)!).push({ line: e.line, name: e.path[0] }); }
  return out;
}
function ownEdge(w: World, e: Expect): boolean {
  const [name, comp] = e.path, id = w.ids.get(name);
  if (id === undefined || comp !== 'sprite' || !['button', 'slider', 'field'].some((x) => w.has(id, x)) || w.has(id, 'theme')) return false;
  const p = w.get(id, 'pos'), b = w.get(id, 'box'), at = w.pointer, k = w.get(id, 'button')?.key as string;
  return (!!k && w.pressed.has(k)) || (!!at && (w.has(id, 'pin') || (!!p && !!b && at.x >= +p.x && at.x < +p.x + +b.w && at.y >= +p.y && at.y < +p.y + +b.h)));
}

/** What moves: its place is part of the play. What stands still from beginning to end is only somewhere: a look. */
const MOVES = ['vel', 'ctrl', 'pace', 'rigid', 'car', 'drive', 'body', 'push', 'nav'];
type Places = Map<number, string>;
const placeOf = (w: World, id: number): string => { const p = w.get(id, 'pos'); return p ? `${p.x} ${p.y} ${p.z}` : ''; };
const places = (w: World): Places => new Map(w.names.flatMap((name, id) => (name == null ? [] : [[id, placeOf(w, id)] as [number, string]])));
/**
 * What a person could have noticed of a play by its end, in two marks: what happened (events, texts, what is there and
 * where that which moves is) and how it looks (sizes, colours, pictures, where things stand). With the first the same
 * and the second another, a change touched only the look.
 */
function seen(w: World, start: Places): string {
  let h = 0x811c9dc5;
  const add = (s: string): void => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); h = Math.imul(h ^ 124, 0x01000193); };
  for (const e of w.events) add(`${e.tick} ${e.name} ${e.a} ${e.b}`);
  let look = '';
  w.names.forEach((name, id) => {
    if (name == null) return;
    const b = w.get(id, 'box'), s = w.get(id, 'sprite'), at = placeOf(w, id), moves = at !== start.get(id) || MOVES.some((c) => w.has(id, c));
    add(`${name} ${moves ? at : ''} ${w.has(id, 'label') ? labelText(w, id) : ''} ${w.get(id, 'tiles')?.rows ?? ''}`);
    look += `${moves ? '' : at} ${b ? `${b.w} ${b.h}` : ''} ${s ? `${s.color} ${s.image} ${s.glyph} ${s.alpha ?? ''}` : ''}|`;
  });
  const play = (h >>> 0).toString(16);
  h = 0x811c9dc5; add(look);
  return `${w.tick} ${play}/${(h >>> 0).toString(16)}`;
}

let made = 0, last = '';
async function modsOf(files: Map<string, string>, scene: string, changed?: string): Promise<{ mods: Mods; file: string }> {
  const text = files.get(scene)!;
  if (!changed?.endsWith('.ts')) return { mods: await loadMods(text, join(dir, scene)), file: join(dir, scene) };
  // A script is a module: a copy of it needs a file of its own.
  const at = join(tmp, `${process.pid}-${workerData.n}-${made++}`);
  last = at;
  mkdirSync(at, { recursive: true });
  for (const [f, t] of files) if (f.endsWith('.ts')) writeFileSync(join(at, f), t === game.files.get(f) ? t : counted(t));
  return { mods: await loadMods(text, join(at, scene)), file: join(at, scene) };
}

/** `keys` false: the same play with nothing pressed. `stop`: at the first expect that fails, or (all) when one of every check has. */
async function play(files: Map<string, string>, c: Case, o: { keys: boolean; stop: boolean | 'all'; mods?: Mods; changed?: string; only?: number; line?: number; all?: boolean; until?: number; whole?: boolean; sight?: boolean }): Promise<{ p: Played; late?: boolean; world?: World; expects: Expect[] }> {
  const t0 = performance.now(), out: Played = { case: c.id, failed: [], ticks: 0, sig: '', ms: 0 }, text = files.get(c.scene)!;
  let expects: Expect[] = [], world: World | undefined, late = false, start: Places = new Map(), start0: string[] = [];
  try {
    const file = join(dir, c.scene), given = c.input === undefined ? undefined : files.get(c.input)!;
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
    const mods = o.mods ?? (await modsOf(files, c.scene, o.changed)).mods;
    const input = given === undefined || o.keys ? given : given.split('\n').map((l) => (/^\s*(expect\b|#)/.test(l) ? l : '')).join('\n');
    const mine = o.line !== undefined ? new Set([o.line]) : o.stop && !o.all && c.tags.length ? new Set(c.tags.filter((t) => o.only === undefined || t.n === o.only).map((t) => t.line)) : undefined;
    let own: Expect[] | undefined, end = 0, heard = 0, over = 0;
    // What an end leads to comes a moment after it: such a play goes on for half a second, with nothing more asked.
    const tail = o.line === undefined && o.only === undefined && c.tags.some((t) => /^(win|lose)$/.test(game.rows[t.n]?.is ?? '')) ? 30 : 0, ends: Record<string, string> = {};
    const raw = given !== undefined && splitInput(given).expects.length ? splitInput(given).expects : undefined;
    // As `run` plays it (every expect read after every tick, over at the last tick one names or when a scene is loaded),
    // but ended here: `run` closes with a hash of the whole state, which nothing here reads.
    let asked: Map<number, { line: number; name: string }[]> | undefined, see: ReturnType<typeof import('./sight.ts').eyes> | undefined;
    let marks = new Set<number>(), told = 0, before = '';
    const texts = (w: World): string => w.query('label').map((id) => labelText(w, id)).join('|');
    // An event is counted from the tick it is first there after, which is not always the one written on it.
    const met: Record_['events'] = [], at: Record_['at'] = {}, self = new Set<number>(), eyes = o.sight && c.tags.length ? (await import('./sight.ts')).eyes : undefined;
    const each = (w: World): void => {
      world = w;
      on();
      tick();
      if (!own) { const every = parseExpects(raw ?? parseScene(text, c.scene).expects, w, c.from); own = every.filter((e) => !mine || mine.has(e.line)); over = Math.max(lastTick(o.only === undefined && o.line === undefined ? every : own), w.tick); end = over + tail; heard = w.events.length; start = places(w); start0 = w.names.filter((n): n is string => n != null); told = w.events.length; marks = ticksOf(own, over).add(w.tick); if (eyes) { asked = picked(own, c, w); if (asked.size) see = eyes(w, dir); } }
      if (w.tick <= over) evalTick(w, own);
      while (met.length < w.events.length) { const e = w.events[met.length]; met.push([w.tick, e.name, e.a]); }
      if (marks.has(w.tick)) at[w.tick] = fields(w);
      if (see && asked!.has(w.tick)) { const got = see(w, asked!.get(w.tick)!); (out.sight ??= []).push(...got.sights); (out.texts ??= {})[w.tick] = got.texts; }
      if (o.sight && tail) { for (; told < w.events.length; told++) { const e = w.events[told].name; if (own.some((x) => (x.kind === 'event' || x.kind === 'count') && x.a === e)) ends[e] = before; } before = texts(w); }
      if (!o.stop) for (const e of own) if (e.kind === 'at' && e.by === w.tick && e.ok === false && ownEdge(w, e)) self.add(e.line);
      if (o.until !== undefined && performance.timeOrigin + performance.now() > o.until) { late = true; throw new Stop(); }
      if (w.tick === over && tail) finish(own, w);
      if (o.stop === 'all' ? c.tags.length && c.tags.every((t) => own!.some((e) => e.ok === false && c.tags.some((x) => x.n === t.n && x.line === e.line))) : o.stop && own.some((e) => e.ok === false)) { expects = own; throw new Stop(); }
      let load: string | undefined;
      for (; heard < w.events.length && load === undefined; heard++) if (w.events[heard].name === 'load' && w.events[heard].a) load = w.events[heard].a;
      if (w.tick >= end || load !== undefined) { finish(own, w, load); expects = own; throw new Stop(); }
    };
    // It ends by `each`; were it to end before, nothing would have been read, which must never pass for holding.
    try { run(text, { input, inputFile: c.input, file, mods, each, ticks: 10_000_000 }); throw new Error('the play ended before its expects were read'); } catch (e) { if (!(e instanceof Stop)) throw e; }
    out.ticks = world!.tick;
    if (o.whole) out.whole = hash(world!);
    out.opened = world!.events.find((e) => e.name === 'load' && e.a)?.a as string | undefined;
    if (o.sight && tail) out.after = Object.fromEntries(Object.entries(ends).map(([e, t]) => [e, t !== texts(world!)]));
    const gone = start0.filter((n) => !world!.ids.has(n));
    if (o.sight) out.left = gone;
    out.record = { gone, end: out.ticks, events: met, at };
    out.failed = expects.filter((e) => e.ok === false).map((e) => ({ line: e.line, tick: Math.min(e.kind === 'never' ? +(/tick (\d+)/.exec(e.note)?.[1] ?? out.ticks) : e.by, out.ticks), note: e.note, ...(self.has(e.line) ? { self: true } : {}) }));
    if (!out.failed.length) out.sig = seen(world!, start);
    else if (!o.stop) out.saw = world!.events.map((e) => ({ tick: e.tick, name: e.name }));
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

/** Which lines of the game's scripts a play ran (read anew for it: what stands outside every function runs only then), from the engine's own count (type-stripped TypeScript keeps its columns). */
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
    if (!game.files.has(name) || !name.endsWith('.ts') || dirname(m.url).split('/').pop() !== basename(last)) continue;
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
  if (j.what === 'again') {
    // One case: what is left after a key that starts it anew. More: one after another, and the first scene opened again.
    const { across, after, drag, within } = await import('./again.ts'), leg = async (c: Case): Promise<Leg> => { const text = game.files.get(c.scene)!, file = join(dir, c.scene); await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p)))); return { scene: c.scene, text, input: c.input === undefined ? undefined : game.files.get(c.input)!.split('\n').map((l) => (/^\s*(expect\b|#)/.test(l) ? '' : l)).join('\n'), mods: (await modsOf(game.files, c.scene)).mods, file }; };
    const legs: Leg[] = [];
    for (const id of j.cases) legs.push(await leg(game.cases[id]));
    r.left = j.cases.length > 1 ? across(legs, on) : [...within(legs[0], j.end!, on), ...(j.others?.length ? after(legs[0], j.over!, j.others, on) : []), ...drag(legs[0], on)];
    parentPort!.postMessage(r);
    return;
  }
  const k = j.put ?? (j.copy === undefined ? undefined : copies[j.copy]), files = k ? new Map(game.files) : game.files;
  if (k) files.set(k.file, apply(files.get(k.file)!, k));
  // A button taken out can still be tapped on: nothing happens. (An input that taps what is no button is no input to the engine.)
  if (k?.kind === 'rule' && k.block && /^ {2}button\b/.test(k.was)) for (const [f, t] of files) if (f.endsWith('.input')) files.set(f, t.replace(new RegExp(`^\\s*\\d+\\s+${k.block}\\s+tap\\s*$`, 'gm'), ''));
  const mods = new Map<string, Mods>();
  if (j.what === 'mend') {
    const go = async (id: number, line?: number, stop = true): Promise<Played | undefined> => {
      on();
      const c = game.cases[id];
      if (!mods.has(c.scene)) try { mods.set(c.scene, (await modsOf(files, c.scene, k!.file)).mods); } catch { /* said by play */ }
      const { p, late } = await play(files, c, { keys: true, stop, mods: mods.get(c.scene), changed: k!.file, line, all: true, until: j.until });
      return late ? undefined : p;
    };
    const first = await go(j.first!.case, j.first!.line);
    r.flips = !!first && !first.failed.length; r.late = !first;
    if (r.flips) {
      r.turned = []; r.mends = true;
      const whole = new Set(j.bad!.map((b) => b.case));
      for (const id of [...whole, ...j.cases.filter((x) => !whole.has(x))]) {
        // The plays that failed are played whole, to know of each of their expects; of the others one failure is enough.
        const p = await go(id, undefined, !whole.has(id));
        if (!p) { r.mends = false; r.late = true; break; }
        if (whole.has(id)) for (const b of j.bad!) if (b.case === id && !p.failed.some((f) => f.line === b.line || f.line === 0)) r.turned.push(`${b.case} ${b.line}`);
        if (p.failed.length) { r.mends = false; if (!whole.has(id)) break; }
      }
    }
    parentPort!.postMessage(r);
    return;
  }
  for (const id of j.cases) {
    on();
    if (performance.timeOrigin + performance.now() > j.until) { r.late = true; break; }
    const c = game.cases[id];
    if (j.what === 'twice') {
      // Read anew, then once more as it was left: a clock or a die shows in the first, what a script keeps to itself in the second.
      const m = (await modsOf(files, c.scene, [...files.keys()].find((f) => f.endsWith('.ts')))).mods;
      for (let i = 0; i < 2; i++) r.played.push((await play(files, c, { keys: true, stop: false, mods: m, whole: true })).p);
      continue;
    }
    if (j.what === 'still') { (r.still ??= []).push((await play(files, c, { keys: false, stop: 'all', changed: k?.file })).p); continue; }
    if (j.what === 'right') {
      // First with nothing pressed (sieve 2), from a copy of the script: that also has the engine compiled before lines are
      // counted. A function first compiled while they are stays 1.4 times slower for every later play of the thread.
      const uses = /^use\s/m.test(files.get(c.scene)!), used = uses ? [...files.keys()].find((f) => f.endsWith('.ts')) : undefined;
      if (uses) (r.still ??= []).push((await play(files, c, { keys: false, stop: 'all', changed: used })).p);
      const go = (): ReturnType<typeof play> => play(files, c, { keys: true, stop: false, changed: used, whole: uses, sight: true }), { got, lines } = uses ? await covered(go) : { got: await go(), lines: {} };
      r.played.push(got.p);
      (r.lines ??= {})[id] = lines;
      (r.events ??= {})[id] = [...new Set(got.world?.events.map((e) => e.name) ?? [])];
      (r.notes ??= {})[id] = Object.fromEntries(got.expects.map((e) => [e.line, { note: e.note, by: e.by, op: e.op, counts: e.kind === 'count' || e.path[1] === 'tally', whole: e.kind === 'count' || (e.kind === 'at' && registry.get(e.path[1])?.fields.find((f) => f.name === e.path[2])?.type === 'int') }]));
      continue;
    }
    if (!mods.has(c.scene)) try { mods.set(c.scene, (await modsOf(files, c.scene, k?.file)).mods); } catch { /* said by play */ }
    const { p, late } = await play(files, c, { keys: true, stop: !j.whole, mods: mods.get(c.scene), changed: k?.file, only: j.only, until: j.until });
    if (j.whole) { r.played.push(p); continue; }
    if (late) { r.late = true; break; }
    // A record is asked for only of a play that went on to its end otherwise than the right one.
    if (p.failed.length || p.sig === j.sigs?.[id]) delete p.record;
    r.played.push(p);
    if (p.failed.length) break;
  }
  parentPort!.postMessage(r);
});
