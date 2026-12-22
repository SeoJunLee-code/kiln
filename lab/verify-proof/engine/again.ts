// Played again, is it as it was the first time? This is asked of every game by playing it, and nothing is read of its words:
//   across  a scene that is opened again (title > space > lost > space), against the first time it was opened on that way
//   within  a key after which most of what a play had changed is back as at the start: what is not back with it
// What is another one is a question, not a fault: a best score stays on purpose.
import { run } from '../../../src/run.ts';
import type { Mods } from '../../../src/run.ts';
import type { World } from '../../../src/world.ts';
import { labelText } from '../../../src/sim.ts';
import { fields } from './record.ts';

/** `key`: `NAME.comp.field`. `was`: at the first start. `at`: where it was seen: the scenes that were played, or the key and its tick. */
export interface Left { key: string; was: string; at: string; scene: string }
export interface Leg { scene: string; text: string; input?: string; mods: Mods; file: string }
/** Where a thing stands, how it is drawn and what a text says follow from the rest, and a clock runs on. */
const FOLLOWS = /\.(pos|sprite|label|meter|timer|shape|text)\./;

/** What a person meets of a play: what came, what was read, and where things were, now and then. */
const met = (w: World, out: string[]): void => { if (w.tick % 20 === 0) out.push(w.query('label').map((id) => labelText(w, id)).join('|'), w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x} ${p.y}`; }).join('|')); };
/** Sets one field of a world to what it was in another; the values are the engine's own. */
const put = (w: World, key: string, v: unknown): void => { const [name, comp, field] = key.split('.'), c = w.ids.has(name) ? w.get(w.ids.get(name)!, comp) : undefined; if (c) c[field] = (v ?? '') as never; };
const raw = (w: World, key: string): unknown => { const [name, comp, field] = key.split('.'); return w.ids.has(name) ? w.get(w.ids.get(name)!, comp)?.[field] : undefined; };

/** `legs`: the plays one after another from the first scene of the game on, the last of them a scene that is among them already. */
export function across(legs: Leg[], on: () => void): Left[] {
  let kept: string | undefined, end: ReturnType<typeof run> | undefined, before: string | undefined;
  const t = legs.at(-1)!;
  for (const l of legs.slice(0, -1)) {
    on();
    if (l.scene === t.scene) before = kept;
    end = run(l.text, { input: l.input, inputFile: l.input === undefined ? undefined : l.scene.replace(/\.kiln$/, '.input'), file: l.file, mods: l.mods, kept, each: on, ticks: 100_000 });
    if (end.load === undefined) return [];
    kept = end.kept;
  }
  const start = (k?: string): Record<string, string>[] => { const by: Record<string, string>[] = []; run(t.text, { file: t.file, mods: t.mods, kept: k, ticks: 3, each: (w) => { by.push(fields(w)); } }); return by; };
  // The same way once more, with one thing of it as it was the first time: does anybody meet the difference?
  const goes = (key?: string, v?: unknown): string => { const out: string[] = []; on(); const e = run(t.text, { input: t.input, inputFile: t.scene.replace(/\.kiln$/, '.input'), file: t.file, mods: t.mods, kept, ticks: 100_000, each: (w) => { on(); if (key !== undefined && w.tick === 2) put(w, key, v); met(w, out); } }); return `${out.join('\n')}\n${e.world.events.map((x) => `${x.tick} ${x.name}`).join(' ')}`; };
  const values = new Map<string, unknown>();
  const first = start(before), again = start(kept), last = again.at(-1) ?? {}, at = legs.map((l) => l.scene).join(' > ');
  const keeps = new Set([...t.text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap((m) => (/^ {2}keep (\S+)/m.exec(m[2])?.[1] ?? '').split(',').filter(Boolean).map((c) => `${m[1]}.${c}`)));
  const other = Object.entries(last).filter(([k, v]) => keeps.has(k.split('.').slice(0, 2).join('.')) && !FOLLOWS.test(k) && !first.some((f) => f[k] === v)).map(([key]) => key);
  if (!other.length) return [];
  run(t.text, { file: t.file, mods: t.mods, kept: before, ticks: 3, each: (w) => { if (w.tick === 2) for (const k of other) values.set(k, raw(w, k)); } });
  const as = goes();
  return other.filter((k) => goes(k, values.get(k)) !== as).map((key) => ({ key, was: first.at(-1)![key] ?? 'nothing', at, scene: t.scene }));
}

/** One play, watched at its key presses. `seed`: at this tick the dice are as at the start, to see what is only another throw. */
export function within(l: Leg, end: number, on: () => void): Left[] {
  const downs = [...(l.input ?? '').matchAll(/^\s*(\d+)\s+(\S+)\s+(?:down|tap)\s*$/gm)].map((m) => ({ t: +m[1], key: m[2] })).filter((d) => d.t + 3 < end), often = new Map<string, number>();
  for (const d of downs) often.set(d.key, (often.get(d.key) ?? 0) + 1);
  // A key that starts anew is pressed seldom.
  const look = downs.filter((d) => d.t > 5).sort((a, b) => often.get(a.key)! - often.get(b.key)! || a.t - b.t).slice(0, 12), marks = new Set(look.flatMap((d) => [d.t, d.t + 3]));
  if (!look.length) return [];
  const began = Math.min(...downs.map((d) => d.t));
  const play = (dice?: number, keys = true, set?: { t: number; key: string }): { met: string; first: Record<string, Set<string>>; at: Map<number, Record<string, string>> } => {
    const first: Record<string, Set<string>> = {}, at = new Map<number, Record<string, string>>();
    let seed = 0, n = 0;
    const out: string[] = [], start = new Map<string, unknown>(), e = run(l.text, { ...(keys ? { input: l.input, inputFile: l.scene.replace(/\.kiln$/, '.input') } : {}), file: l.file, mods: l.mods, ticks: set ? end : Math.min(end, Math.max(...marks) + 1), each: (w: World) => {
      on();
      if (n++ === 0) { seed = w.seed; if (set) start.set(set.key, raw(w, set.key)); }
      if (set) { if (w.tick === set.t && set.key) put(w, set.key, start.get(set.key)); met(w, out); return; }
      // At the start, and just after the first key: a title that waits for one is no start of the play.
      if (w.tick <= 4 || (w.tick > began && w.tick <= began + 4)) for (const [k, v] of Object.entries(fields(w))) (first[k] ??= new Set()).add(v);
      if (marks.has(w.tick)) at.set(w.tick, fields(w));
      if (w.tick === dice) w.seed = seed;
    } });
    return { first, at, met: `${out.join('\n')}\n${e.world.events.map((x) => `${x.tick} ${x.name}`).join(' ')}` };
  };
  const { first, at } = play(), out: Left[] = [];
  let idle: Record<string, string>[] | undefined;
  const near = (k: string, v: string | undefined): boolean => first[k]?.has(v ?? '') || (v !== undefined && /^-?\d+(\.\d+)?$/.test(v) && /\.timer\./.test(k) && [...(first[k] ?? [])].some((x) => Math.abs(+x - +v) <= 6));
  for (const d of look) {
    const a = at.get(d.t), b = at.get(d.t + 3);
    if (!a || !b) continue;
    // What was not there at the start (a thing that came, a word that was empty) is back when it is not there again.
    const as = (k: string, f: Record<string, string>): boolean => (first[k] ? near(k, f[k]) : f[k] === undefined), changed = [...new Set([...Object.keys(first), ...Object.keys(a)])].filter((k) => !as(k, a)), back = changed.filter((k) => as(k, b));
    if (back.length < 4 || back.length * 4 < changed.length * 3) continue;
    let left = changed.filter((k) => !back.includes(k) && b[k] !== undefined && !FOLLOWS.test(k));
    if (left.length) { const other = play(d.t).at.get(d.t + 3) ?? {}; left = left.filter((k) => !as(k, other)); }
    // What it comes to by itself, with nothing pressed, is as at the start too (a count of three that runs down).
    if (left.length) { idle ??= [...play(undefined, false).at.values()]; left = left.filter((k) => !idle!.some((f) => f[k] === b[k])); }
    // A game that starts anew leaves little; where much is left it goes on. And what nobody would meet is not asked about.
    if (left.length > 2) continue;
    if (left.length) { const now = play(undefined, true, { t: d.t + 3, key: '' }).met; left = left.filter((key) => play(undefined, true, { t: d.t + 3, key }).met !== now); }
    for (const key of left) if (!out.some((o) => o.key === key)) out.push({ key, was: [...(first[key] ?? ['nothing'])][0], at: `'${d.key}' at tick ${d.t}`, scene: l.scene });
  }
  return out;
}
