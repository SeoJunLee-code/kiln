// `kiln synctest`: does going back and running again give the same game?
//
// Network play rolls back (src/net.ts): a peer saves the world every tick, and when an input
// turns out other than it guessed, it restores an earlier save and runs forward again. That is
// only right if the save holds everything the next ticks depend on. Here the scene is played
// with its input as a peer plays it, saving every tick, and after every tick the world goes
// back `rewind` ticks and runs them again with the same input (the idea of GGRS's SyncTest).
// Each tick run again must give the state and the events the first run gave; the first that
// does not is reported with what differs. Last, the game is played once more without saving,
// which must end alike: saving may not change a game.
//
// The three-OS hashes (scripts/hashes.ts) compare machines; this compares a run with itself,
// so it finds what a save leaves out: a script that keeps state in a variable, or a part of the
// engine the snapshot misses. One machine is enough.
import { freeLink, physicsHash } from './physics.ts';
import { restore, save } from './net.ts';
import type { Snapshot } from './net.ts';
import { run } from './run.ts';
import type { Mods } from './run.ts';
import { parseScene, serialize } from './scene.ts';
import { probe, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import type { GameEvent, World } from './world.ts';

/** How far back it goes when not told, and the most it may (a peer's window in net.ts is 30). */
export const REWIND = 4;
export const REWIND_MAX = 30;
/** Lines of difference shown; the rest are counted. */
const SHOWN = 24;

/** The whole state as `hash` reads it: the scene text, then the backend's exact hash. */
const stateOf = (w: World): string => serialize(w) + physicsHash(w);
/** The hash of a state text, as sim.ts `hash` makes it of the same text. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
const said = (events: GameEvent[], from: number): string => events.slice(from).map((e) => `${e.name}${e.a ? ` ${e.a}` : ''}${e.b ? ` ${e.b}` : ''}`).join(', ');

/**
 * What differs between two state texts, by entity, as `- line` (first run) and `+ line`
 * (the run again) under `~ NAME`; `+ NAME` / `- NAME` for an entity only one of them has.
 */
export function stateDiff(a: string, b: string): string[] {
  const split = (s: string): { parts: Map<string, string[]>; backend: string } => {
    const cut = s.lastIndexOf('\n'), parts = new Map<string, string[]>();
    // Names cannot hold a space: these keys are no entity's.
    let cur: string[] = [];
    parts.set(' world', cur);
    for (const l of s.slice(0, cut).split('\n')) {
      if (l.startsWith('entity ')) parts.set(l.slice(7), (cur = []));
      else if (l.startsWith('state')) parts.set(' state', [l.length > 120 ? `${l.slice(0, 120)}...` : l]);
      else cur.push(l);
    }
    return { parts, backend: s.slice(cut + 1) };
  };
  const one = split(a), two = split(b), out: string[] = [];
  for (const [name, was] of one.parts) {
    const is = two.parts.get(name), label = name.trim();
    if (!is) { out.push(`- ${label}`, ...(name === ' state' ? was.map((l) => `    - ${l}`) : [])); continue; }
    const gone = was.filter((l) => !is.includes(l)), came = is.filter((l) => !was.includes(l));
    if (gone.length || came.length) out.push(`~ ${label}`, ...gone.map((l) => `    - ${l.trim()}`), ...came.map((l) => `    + ${l.trim()}`));
  }
  for (const [name, is] of two.parts) if (!one.parts.has(name)) out.push(`+ ${name.trim()}`, ...(name === ' state' ? is.map((l) => `    + ${l}`) : []));
  if (one.backend !== two.backend) out.push(`~ physics backend: exact state ${one.backend || 'none'} -> ${two.backend || 'none'}`);
  return out;
}

export interface SyncOptions {
  text: string; file: string; script: InputScript; ticks: number; rewind: number;
  /** The scene's scripts, loaded again for each run (their closures start afresh). */
  mods: () => Promise<Mods>;
  /** The input as text, for the run without saves. */
  input?: string; inputFile?: string;
}

/**
 * Play `ticks` ticks (fewer when a trigger loads another scene), saving the world every tick;
 * after each, go back up to `rewind` ticks and run them again. Lines for the reply, and the
 * exit code: 0 the same, 1 a tick that was not.
 */
export async function synctest(o: SyncOptions): Promise<{ lines: string[]; code: number }> {
  const w = parseScene(o.text, o.file).world, mods = await o.mods();
  w.pre = mods.pre; w.post = mods.post;
  const start = w.tick;
  // The last saves, and the state text and events of the last ticks, by tick. A save is of
  // the world as it is at that tick, before the tick is stepped.
  const saves = new Map<number, Snapshot>(), states = new Map<number, string>(), heard = new Map<number, string>();
  states.set(start, stateOf(w));
  const name = o.file.replace(/^.*[\\/]/, ''), from = o.inputFile ? `input ${o.inputFile.replace(/^.*[\\/]/, '')}` : o.input !== undefined ? 'input' : 'no input';
  const fail = (msg: string, hint: string, diff: string[]): { lines: string[]; code: number } => {
    const more = diff.length - SHOWN;
    return { lines: [`synctest ${name}: tick ${w.tick} of a run from tick ${start}, ${from}, going back ${o.rewind} after each tick`, `E K163 ${msg} (hint: ${hint})`, ...diff.slice(0, SHOWN), ...(more > 0 ? [`... ${more} more lines`] : []), `fail synctest tick=${w.tick}`], code: 1 };
  };
  const HIDDEN = 'state outside the world: a variable in a script (keep what matters in components) or a part of the engine save/restore in src/net.ts leaves out';
  let again = 0, load: string | undefined, n = 0;
  // The cache check (BORROW 47) is on all the while: what a tick keeps from the last is held against
  // the same worked out afresh, and the first difference is an error with its tick.
  probe.check = true;
  try {
    for (; n < o.ticks && load === undefined; n++) {
      const t = w.tick;
      saves.set(t, save(w));
      const e0 = w.events.length;
      step(w, o.script);
      states.set(t + 1, stateOf(w));
      heard.set(t + 1, said(w.events, e0));
      for (let i = e0; i < w.events.length && load === undefined; i++) if (w.events[i].name === 'load' && w.events[i].a) load = w.events[i].a;
      // Back as far as the saves go, up to `rewind`, and forward again to where it was.
      const back = Math.min(o.rewind, t + 1 - start), to = t + 1 - back;
      restore(w, saves.get(to)!);
      const was = states.get(to)!, now = stateOf(w);
      if (now !== was) {
        return fail(`restoring the save of tick ${to} gives another state: hash ${fnv(now)}, saved ${fnv(was)}`, 'a part of the world the save in src/net.ts does not hold has changed: in the engine, or a script that writes to the world outside its components', [`(- as saved at tick ${to}, + as restored)`, ...stateDiff(was, now)]);
      }
      for (let k = to; k <= t; k++) {
        saves.set(k, save(w));
        const e1 = w.events.length;
        step(w, o.script);
        again++;
        const first = states.get(k + 1)!, then = stateOf(w), ev = said(w.events, e1);
        if (then !== first || ev !== heard.get(k + 1)) {
          const diff = then === first ? [] : [`(- first run, + run again from tick ${to})`, ...stateDiff(first, then)];
          if (ev !== heard.get(k + 1)) diff.push(`events of tick ${k + 1}: first run ${heard.get(k + 1) || 'none'}; run again ${ev || 'none'}`);
          return fail(`tick ${k + 1} differs when run again after going back to tick ${to}: hash ${fnv(then)}, first run ${fnv(first)}`, HIDDEN, diff);
        }
      }
      // What no later tick goes back to is let go.
      saves.delete(t + 1 - o.rewind);
      states.delete(t + 1 - o.rewind);
      heard.delete(t + 1 - o.rewind);
    }
  } catch (e) {
    const m = /^cache check failed at tick (\d+): (.*)$/s.exec((e as Error).message);
    if (!m) throw e;
    return { lines: [`synctest ${name}: tick ${m[1]} of a run from tick ${start}, ${from}`, `E K164 a cache the engine keeps from tick to tick is wrong at tick ${m[1]}: ${m[2]} (hint: in the engine: whoever changes a component map or moves a thing from outside a step raises world.version; see src/sim.ts probe.check)`, `fail synctest tick=${m[1]}`], code: 1 };
  } finally { probe.check = false; freeLink(w); }
  const end = w.tick, last = states.get(end)!;
  // The same input once more, saving nothing: saving must not change the game.
  const plain = run(o.text, { input: o.input, inputFile: o.inputFile, file: o.file, ticks: n, mods: await o.mods() });
  freeLink(plain.world);
  const summary = `synctest ${name}: ${n} ticks from tick ${start}, ${from}${load !== undefined ? `, ended by load ${load}` : ''}; back ${o.rewind} after each, ${again} ticks run again`;
  if (plain.hash !== fnv(last)) {
    return { lines: [summary, `E K163 the run that saves every tick ends with hash ${fnv(last)}, the same input without saving with ${plain.hash} (hint: saving changed the game: save in src/net.ts, or the backend's save, changes the world it saves)`, `fail synctest tick=${end}`], code: 1 };
  }
  return { lines: [summary, `ok synctest ticks=${n} rewind=${o.rewind} again=${again} tick=${end} hash=${plain.hash}`], code: 0 };
}
