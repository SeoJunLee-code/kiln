// What the screen says of the keys, held against the game: a key that a text names and that does nothing.
// Nothing of what the game is about is asked for.
import { played as run } from '../owned.ts';
import type { World } from '../world.ts';
import { labelText, tileRows } from '../sim.ts';
import { KEYS_V2 } from '../prove.ts';
import type { Left, Leg } from './again.ts';

const ARROWS = ['left', 'right', 'up', 'down'];
/** The words that are a key and nothing else, and what the page gives the game for it. */
const WORDS: [RegExp, string[]][] = [
  [/\benter\b|엔터/i, ['enter']], [/\besc(ape)?\b/i, ['escape']], [/\bbackspace\b/i, ['backspace']],
  [/\barrow keys?\b|방향키|화살표/i, ARROWS], [/\bpress(?: the)? space(bar)?\b|스페이스 ?바/i, ['a', 'space']],
];
export interface Named { word: string; press: string[] }
/**
 * The keys a text names: "Enter", "Press R". Not a word that may be anything else: "Right: 0" counts right answers, "A: 3" is
 * the score of A, "Space" a place. (Read as keys at first; it told a right quiz that Right does nothing, 2026-12-22.)
 */
export function keysIn(text: string): Named[] {
  const out: Named[] = [];
  for (const [re, press] of WORDS) { const m = re.exec(text); if (m) out.push({ word: m[0].replace(/^press(?: the)? /i, ''), press }); }
  for (const [, k] of text.matchAll(/\b[Pp]ress\s+([A-Z])\b/g)) { const a = KEYS_V2[k.toLowerCase()]; if (!out.some((o) => o.word === k)) out.push({ word: k, press: [...(a ? [a] : []), ...(/[c-z]/i.test(k) ? [k.toLowerCase()] : [])] }); }
  return out;
}

const lines = (l: Leg): string[] => (l.input ?? '').split('\n').filter((x) => /^\s*\d+\s/.test(x)), at = (x: string): number => +/\d+/.exec(x)![0], keyOf = (x: string): string => x.trim().split(/\s+/)[1];
/** What a person could see change: where things are, what is drawn and written, and whether it stands still. */
const seen = (w: World): string => `${w.paused}${w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x},${p.y},${p.z}`; }).join('|')}#${w.query('sprite').map((id) => { const s = w.get(id, 'sprite')!; return `${s.color}${s.image}${s.alpha}`; }).join('|')}#${w.query('label').map((id) => labelText(w, id)).join('|')}#${w.query('tiles').map((id) => tileRows(w.get(id, 'tiles')!).join('/')).join('|')}`;
/** The keys still held at `t` are let go. */
const upTo = (own: string[], t: number): string[] => { const pre = own.filter((x) => at(x) < t), held = new Set<string>(); for (const x of pre) { const [, k, how] = x.trim().split(/\s+/); if (how === 'down') held.add(k); else if (how === 'up') held.delete(k); } return [...pre, ...[...held].map((k) => `${t} ${k} up`)]; };
const LONG = 45;

/** `legs`: the plays of one scene, `own` of them, and then those of the others: a title tells of the keys of the scene it opens. */
export function dead(legs: Leg[], own: number, on: () => void): Left[] {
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
      for (const id of w.query('label')) if (!w.has(id, 'menu') || w.paused) { const text = labelText(w, id); for (const k of keysIn(text)) { const x = here.get(k.word) ?? here.set(k.word, { ...k, text, when: legs.map(() => []) }).get(k.word)!; x.when[i].push(w.tick); } }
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
