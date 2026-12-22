// What the screen says of the keys, held against the game: a key that a text names and that does nothing, and a pause
// after which something does not go on from where it stood. Nothing of what the game is about is asked for.
import { played as run } from '../owned.ts';
import type { World } from '../world.ts';
import { labelText, tileRows } from '../sim.ts';
import { ONE } from '../fx.ts';
import { KEYS_V2 } from '../prove.ts';
import type { Left, Leg } from './again.ts';

const ARROWS = ['left', 'right', 'up', 'down'];
/** The words a text has for a key, and what the page gives the game for it. An arrow by its name only where the text goes on to say what it does. */
const WORDS: [RegExp, string[]][] = [
  [/\benter\b|엔터/i, ['enter']], [/\bspace(bar)?\b|스페이스/i, ['a', 'space']], [/\besc(ape)?\b/i, ['escape']], [/\bbackspace\b/i, ['backspace']],
  [/\barrows\b|\barrow keys?\b|방향키|화살표/i, ARROWS],
  [/\bup\b(?=\s*[:/])|\/up\b|(?:^|[\s/])위(?=\s*[:/(])/i, ['up']], [/\bdown\b(?=\s*[:/])|\/down\b|아래(?=\s*[:/(])/i, ['down']],
  [/\bleft\b(?=\s*[:/])|\/left\b|왼쪽(?=\s*[:/(])/i, ['left']], [/\bright\b(?=\s*[:/])|\/right\b|오른쪽(?=\s*[:/(])/i, ['right']],
];
export interface Named { word: string; press: string[] }
/** The keys a text names: "Enter", "P: pause", "press R", "(M)". `digits`: "1. Take the rope" is one, too. */
export function keysIn(text: string, digits = false): Named[] {
  const out: Named[] = [];
  for (const [re, press] of WORDS) { const m = re.exec(text); if (m) out.push({ word: m[0].replace(/[^\p{L} ]/gu, '').trim(), press }); }
  const one = (k: string): void => { const a = KEYS_V2[k.toLowerCase()]; if (!out.some((o) => o.word === k)) out.push({ word: k, press: [...(a ? [a] : []), ...(/[c-z0-9]/i.test(k) ? [k.toLowerCase()] : [])] }); };
  for (const m of text.matchAll(/(?<![\w'./])([A-Z])(?=\s*[:/)]|\s*키|\s+(?:to|for)\b)|\b[Pp]ress\s+([A-Z])\b|(?<=[/(])([A-Z])(?=[/):])/g)) one(m[1] ?? m[2] ?? m[3]);
  if (digits) for (const m of text.matchAll(/(?:^|[\s(])([1-9])(?=[.):]\s*\p{L})/gu)) one(m[1]);
  return out;
}

const lines = (l: Leg): string[] => (l.input ?? '').split('\n').filter((x) => /^\s*\d+\s/.test(x)), at = (x: string): number => +/\d+/.exec(x)![0], keyOf = (x: string): string => x.trim().split(/\s+/)[1];
/** What a person could see change: where things are, what is drawn and written, and whether it stands still. */
const seen = (w: World): string => `${w.paused}${w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x},${p.y},${p.z}`; }).join('|')}#${w.query('sprite').map((id) => { const s = w.get(id, 'sprite')!; return `${s.color}${s.image}${s.alpha}`; }).join('|')}#${w.query('label').map((id) => labelText(w, id)).join('|')}#${w.query('tiles').map((id) => tileRows(w.get(id, 'tiles')!).join('/')).join('|')}`;
/** The keys still held at `t` are let go. */
const upTo = (own: string[], t: number): string[] => { const pre = own.filter((x) => at(x) < t), held = new Set<string>(); for (const x of pre) { const [, k, how] = x.trim().split(/\s+/); if (how === 'down') held.add(k); else if (how === 'up') held.delete(k); } return [...pre, ...[...held].map((k) => `${t} ${k} up`)]; };
const LONG = 45;

/** `legs`: the plays of one scene, `own` of them, and then those of the others: a title tells of the keys of the scene it opens. */
export function dead(legs: Leg[], own: number, digits: boolean, on: () => void): Left[] {
  const go = (l: Leg, input: string[], from: number, ticks: number): string => { let h = 0; const add = (s: string): void => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); }; const e = run(l.text, { input: input.join('\n'), file: l.file, mods: l.mods, ticks, each: (w) => { on(); if (w.tick > from) add(seen(w)); } }); return `${h} ${e.world.tick} ${e.load ?? ''} ${e.world.events.map((x) => `${x.tick} ${x.name} ${x.a}`).join()}`; };
  const none = new Map<string, string>(), here = new Map<string, Named & { text: string; when: number[][] }>(), ends: number[] = [], whole = new Map<string, string>();
  const tried = (i: number, t: number, press: string[]): boolean => {
    const l = legs[i], base = upTo(lines(l), t), k = `${i} ${t}`;
    if (!none.has(k)) none.set(k, go(l, base, t, t + LONG));
    return go(l, [...base, ...press.map((p) => `${t + 1} ${p} down`), ...press.map((p) => `${t + 13} ${p} up`)], t, t + LONG) !== none.get(k);
  };
  // One arrow of four is enough: a paddle goes two ways.
  const any = (i: number, t: number, press: string[]): boolean => (press === ARROWS ? press.some((p) => tried(i, t, [p])) : tried(i, t, press));
  const used = (i: number, press: string[]): boolean => {
    const l = legs[i], mine = lines(l);
    if (!mine.some((x) => press.includes(keyOf(x)))) return false;
    // Most often it shows soon after its first press.
    const rest = mine.filter((x) => !press.includes(keyOf(x))), soon = at(mine.find((x) => press.includes(keyOf(x)))!) + LONG;
    for (const end of soon < ends[i] ? [soon, ends[i]] : [ends[i]]) { const k = `${i} ${end}`; if (!whole.has(k)) whole.set(k, go(l, mine, 0, end)); if (go(l, rest, 0, end) !== whole.get(k)) return true; }
    return false;
  };
  legs.forEach((l, i) => {
    ends[i] = Math.min(Math.max(30, l.lasts ?? 0, ...lines(l).map(at)) + 60, 4000);
    if (i < own) run(l.text, { input: lines(l).join('\n'), file: l.file, mods: l.mods, ticks: ends[i], each: (w) => {
      on();
      if (w.tick % 5 && w.tick > 3) return;
      for (const id of w.query('label')) if (!w.has(id, 'menu') || w.paused) { const text = labelText(w, id); for (const k of keysIn(text, digits)) { const x = here.get(k.word) ?? here.set(k.word, { ...k, text, when: legs.map(() => []) }).get(k.word)!; x.when[i].push(w.tick); } }
    } });
  });
  const bad = [...here.values()].filter((x) => {
    for (let i = 0; i < own; i++) if (x.when[i].length && used(i, x.press)) return false;
    for (let i = 0; i < own; i++) for (const t of new Set([0, 0.3, 0.6, 1].map((q) => x.when[i][Math.floor(q * (x.when[i].length - 1))]))) if (t !== undefined && any(i, t, x.press)) return false;
    if (x.press[0] === 'enter') return true;
    for (let i = own; i < legs.length; i++) if (used(i, x.press)) return false;
    for (let i = own; i < legs.length; i++) for (const q of [0.05, 0.5, 0.95]) if (any(i, Math.floor(ends[i] * q), x.press)) return false;
    return true;
  });
  return bad.map((x) => ({ key: `${legs[0].scene} ${x.word}`, was: '', at: '', scene: legs[0].scene, plain: true, text: `${legs[0].scene} says "${x.text.length > 50 ? `${x.text.slice(0, 47)}...` : x.text}", and ${x.word} does nothing${x.press[0] === 'enter' ? ' there' : ' in any scene'}, whenever it was tried` }));
}

/** A key after which all stands still and that sets it going again: does each thing go on from where it stood? */
export function paused(legs: Leg[], on: () => void): Left[] {
  const GAP = 47;
  type Spots = Map<number, number[]>[];
  for (const l of legs) {
    const own = lines(l), end = Math.max(0, ...own.map(at)), first = Math.min(end, ...own.map(at));
    const go = (input: string[], ticks: number, each: (w: World) => void): number => run(l.text, { input: input.join('\n'), file: l.file, mods: l.mods, ticks, each: (w) => { on(); each(w); } }).world.tick;
    const spots = (w: World): Map<number, number[]> => new Map(w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return [id, [p.x as number, p.y as number, p.z as number]]; }));
    const most = (of: Spots, id: number, a: number, b: number): number => { let m = 0; for (let i = Math.max(1, a); i <= b; i++) { const p = of[i - 1]?.get(id), q = of[i]?.get(id); if (p && q) m = Math.max(m, ...p.map((v, n) => Math.abs(v - q[n]))); } return m; };
    for (const t of new Set([first + 40, first + 110, Math.floor(end / 2)])) {
      const pre = own.filter((x) => at(x) < t), free: Spots = [], names: string[] = [];
      if (go(pre, t + 40, (w) => { if (w.tick >= t - 41) free[w.tick] = spots(w); if (w.tick === t) for (const id of free[t].keys()) names[id] = w.names[id] ?? ''; }) < t + 40) continue;
      const moving = [...free[t].keys()].filter((id) => most(free, id, t + 1, t + 40) > 0);
      if (moving.length) for (const key of ['p', 'escape', 'space']) {
        const where: Spots = [], still = new Set<string>(), press = (a: number): string[] => [`${a} ${key} down`, `${a + 6} ${key} up`];
        const last = go([...pre, ...press(t), ...press(t + GAP)], t + GAP + 12, (w) => { if (w.tick > t + 10) where[w.tick] = spots(w); if (w.tick > t + 10 && w.tick < t + GAP) still.add([...where[w.tick].values()].join('|')); });
        if (last < t + GAP + 12 || still.size !== 1) continue;
        const out = moving.map((id) => ({ id, far: most(where, id, t + GAP - 1, t + GAP + 6), usual: most(free, id, t - 40, t + 40) })).filter((x) => x.far > x.usual * 2 + ONE / 20);
        return out.length ? [{ key: `${l.scene} pause`, was: '', at: '', scene: l.scene, plain: true, text: `${l.scene}: paused with '${key}' at tick ${t} for ${GAP} ticks, ${names[out[0].id] ? `'${names[out[0].id]}'` : 'a thing'} goes on ${+(out[0].far / ONE).toFixed(2)} away from where it stood (${out.length} of ${moving.length} that move do): w.tick goes on in a pause, so what moves by it does too` }] : [];
      }
    }
  }
  return [];
}
