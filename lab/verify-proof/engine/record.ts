// What a play was, in the terms a promise can be written in: its events, and at a few ticks the
// fields an `expect at` can ask for. Two records side by side give the line that tells them apart.
import { fmtFx } from '../../../src/fx.ts';
import { registry } from '../../../src/world.ts';
import type { World } from '../../../src/world.ts';

/** `events`: with the tick after which each was there, and whose it was (the car of a `lap`, the thing of a trigger). `at`: tick -> `NAME.comp.field` -> its value as an expect writes it. */
export interface Record_ { end: number; /** things there at its start and not at its end */ gone?: string[]; events: [tick: number, name: string, whose: string][]; at: Record<number, Record<string, string>> }
/** What is not said of a game by its numbers: how it is made, and what the engine keeps for itself. */
const NOT = new Set(['box', 'vel', 'solid', 'tag', 'trigger', 'when', 'button', 'push', 'ctrl', 'pin', 'camera', 'eye', 'sound', 'parent', 'body', 'keep', 'font', 'wrap', 'theme', 'menu', 'focus', 'friction', 'bounce', 'rot', 'quat', 'rigid', 'pace', 'nav', 'light', 'tiles', 'like', 'round', 'poly', 'anim', 'timer']);
const MANY = 400;

export function fields(w: World): Record<string, string> {
  const out: Record<string, string> = {}, many = w.names.length > MANY;
  for (const [comp, table] of w.comps) {
    if (NOT.has(comp) || !table.size || (many && table.size > MANY)) continue;
    const def = registry.get(comp);
    if (!def) continue;
    const fs = def.fields.filter((f) => !f.hide && (comp !== 'label' || f.name === 'text') && (comp !== 'tally' || f.name === 'n') && (comp !== 'sprite' || f.name === 'color' || f.name === 'image'));
    for (const id of w.query(comp)) {
      const name = w.names[id], c = w.get(id, comp)!;
      if (name == null || /[.\s]/.test(name)) continue;
      for (const f of fs) { const v = c[f.name], s = typeof v === 'number' ? (f.type === 'fx' ? fmtFx(v) : String(v)) : String(v ?? ''); if (s && s.length < 60 && !/\s/.test(s) && (f.type === 'str' || (f.type === 'fx' ? /^-?\d+(\.\d+)?$/ : /^\d+$/).test(s))) out[`${name}.${comp}.${f.name}`] = s; }
    }
  }
  return out;
}

const SCREEN = /\.(label\.text|sprite\.(color|image))$/;
/** How plain a line is to who reads it: what the screen says, then what is counted, then the rest, a place last. */
const rank = (k: string): number => (/\.label\.text$/.test(k) ? 0 : /\.tally\.n$/.test(k) ? 1 : /\.sprite\./.test(k) ? 2 : /\.pos\./.test(k) ? 5 : 3);

/** Is a value more, less or another one than what it is held against? */
const against = (v: string, base: string): string[] => (/^-?\d+(\.\d+)?$/.test(v) && /^-?\d+(\.\d+)?$/.test(base) && +v !== +base ? [+v > +base ? '>' : '<', '!='] : [v === base ? '==' : '!=']);
const holds = (v: string, op: string, base: string): boolean => (op === '==' ? v === base : op === '!=' ? v !== base : op === '>' ? +v > +base : +v < +base);

/** A plain number between two: 0 where it can be, else with as few digits as part them. A bound that right keeps and other does not. */
export function between(v: string, o: string): string | undefined {
  if (![v, o].every((x) => /^-?\d+(\.\d+)?$/.test(x)) || +v === +o) return undefined;
  const lo = Math.min(+v, +o), hi = Math.max(+v, +o), part = (b: number): boolean => +v !== b && (+v > b ? +o <= b : +o >= b);
  if (part(0)) return '0';
  for (let d = 0; d < 5; d++) { const b = +((lo + hi) / 2).toFixed(d); if (b >= lo && b <= hi && part(b)) return b.toFixed(d); if (part(+(+o).toFixed(d))) return (+o).toFixed(d); }
  return undefined;
}

/**
 * An expect that holds in `right` and not in `other`; when it can be had, one that does not hold in `still` either
 * (nothing pressed). `screen`: only of what is to be seen. `of`: only of these things and events. `says`: does the row
 * say this value? One it does not say is held against what is so at the start or with nothing pressed, where that
 * tells the two apart: whether a thing changes, and which way, can be answered from what was asked for; which value it
 * has to the last digit cannot. The best first, and up to two more, each of another thing: any one of them would do.
 */
export function tells(right: Record_, other: Record_, still?: Record_, screen = false, of?: (name: string) => boolean, says: (v: string) => boolean = () => false): string[] {
  const all: { line: string; rank: number; act: boolean }[] = [], last = Math.min(right.end, other.end), first = right.at[Math.min(...Object.keys(right.at).map(Number))];
  const n = (r: Record_, e: string, t: number): number => r.events.filter((x) => x[1] === e && x[0] <= t).length;
  for (const e of new Set([...right.events, ...other.events].map((x) => x[1]))) {
    // Of the screen only that another scene opens.
    if ((screen && e !== 'load') || (of && e !== 'load' && !of(e))) continue;
    // The tick at which the two counts first part.
    const ticks = [...right.events, ...other.events].filter((x) => x[1] === e).map((x) => x[0]).sort((a, b) => a - b), t = ticks.find((x) => n(right, e, x) !== n(other, e, x));
    if (t === undefined || t > right.end) continue;
    const got = n(right, e, t);
    // A scene that is loaded ends the play: that it is, is the promise.
    if (e === 'load' && screen && !got) { const at = right.events.find((x) => x[1] === e)?.[0]; if (at !== undefined) all.push({ line: `expect event load by ${at}`, rank: 3, act: false }); continue; }
    if (e === 'load') { if (got) all.push({ line: `expect event load by ${t}`, rank: 0.5, act: !still || !n(still, e, t) }); continue; }
    if (!/^[\w-]+$/.test(e)) continue;
    all.push({ line: `expect count ${e} == ${got} at ${t}`, rank: (got ? 0.6 : 4) + (says(String(got)) ? 0 : 6), act: !still || n(still, e, t) !== got });
    const b = between(String(got), String(n(other, e, t)));
    if (b !== undefined && b !== '0') all.push({ line: `expect count ${e} ${got > +b ? '>' : '<'} ${b} at ${t}`, rank: 5, act: !still || (n(still, e, t) > +b) !== (got > +b) });
    // Has it come at all, asked in the middle of the time in which the one has and the other has not.
    const none = (r: Record_, x: number): boolean => n(r, e, x) === 0, from = [0, ...ticks].find((x) => x <= right.end && none(right, x) !== none(other, x));
    if (from !== undefined) { const to = ticks.find((x) => x > from && none(right, x) === none(other, x)) ?? right.end, mid = (from + Math.min(to, right.end)) >> 1, no = none(right, mid); all.push({ line: `expect count ${e} ${no ? '==' : '>'} 0 at ${mid}`, rank: no ? 4 : 0.7, act: !still || none(still, mid) !== no }); }
  }
  if (!screen) for (const x of right.gone ?? []) if (!(other.gone ?? []).includes(x) && (!of || of(x))) all.push({ line: `expect gone ${x} by ${right.end}`, rank: 0.8, act: !still || !(still.gone ?? []).includes(x) });
  for (const [t, was] of Object.entries(right.at)) {
    const now = other.at[+t];
    if (!now || +t > last) continue;
    for (const [k, v] of Object.entries(was)) if (now[k] !== v && (!of || of(k)) && (!screen || SCREEN.test(k))) {
      all.push({ line: `expect at ${t} ${k} == ${v}`, rank: rank(k) + (says(v) ? 0 : 6), act: !still || still.at[+t]?.[k] !== v });
      if (now[k] !== undefined) for (const base of new Set([still?.at[+t]?.[k], first?.[k]])) if (base !== undefined) for (const op of against(v, base)) if (!holds(now[k], op, base)) { all.push({ line: `expect at ${t} ${k} ${op} ${base}`, rank: rank(k) + 0.1, act: still?.at[+t]?.[k] === undefined || !holds(still.at[+t][k], op, base) }); break; }
      const b = now[k] === undefined ? undefined : between(v, now[k]), op = b !== undefined && +v > +b ? '>' : '<';
      if (b !== undefined) all.push({ line: `expect at ${t} ${k} ${op} ${b}`, rank: rank(k) + 5, act: still?.at[+t]?.[k] === undefined || !holds(still.at[+t][k], op, b) });
    }
  }
  const sorted = all.sort((a, b) => +b.act - +a.act || a.rank - b.rank), what = (l: string): string => /^expect (?:at \d+|count|event|gone) (\S+)/.exec(l)![1];
  return sorted.filter((x, i) => x.act === sorted[0].act && sorted.findIndex((y) => what(y.line) === what(x.line)) === i).slice(0, 3).map((x) => x.line);
}
