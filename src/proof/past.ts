// What is on the other side of a `load`. A play ends there, and the expects of the next scene are read of it by itself,
// so nobody looks at what it shows when it is opened by the game. It is said as it is: right or wrong is not known here.
// (Of 31 defects that no expect noticed 9 could be read there. lab/verify-proof/LIMIT.ko.md, PR #356.)
import { played as run } from '../owned.ts';
import { labelText } from '../sim.ts';
import type { World } from '../world.ts';
import { fields } from './again.ts';
import type { Left, Leg } from './again.ts';

const FOLLOWS = /\.(pos|sprite|label|meter|timer|shape|text)\./;
/** `NAME.comp` of what a scene hands on. */
const keeps = (text: string): Set<string> => new Set([...text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap((m) => (/^ {2}keep (\S+)/m.exec(m[2])?.[1] ?? '').split(',').filter(Boolean).map((c) => `${m[1]}.${c}`)));
const cut = (s: string): string => (s.length > 30 ? `${s.slice(0, 27)}...` : s);
/** What is written on the screen: the first line, and those with a number. */
function reads(w: World, loose: boolean): string {
  const all = w.query('label').filter((id) => !w.has(id, 'menu') && w.get(id, 'sprite')?.alpha !== 0).map((id) => labelText(w, id).replace(/\s+/g, ' ').trim()).filter((t) => /[\p{L}\d]/u.test(t) && !(loose && /\d/.test(t))), some = [...new Set([...all.slice(0, 1), ...all.filter((t) => /\d/.test(t))])];
  return (some.length > 1 ? some.slice(0, 4) : all.slice(0, 2)).map((t) => `"${cut(t)}"`).join(' ');
}

/**
 * `legs`: plays one after another from the first scene of the game on, each ending in the load of the next one's scene,
 * the last in that of `to`; told from the leg `from` on. `others`: other plays of that leg's scene. A number that leg
 * hands on as it began is made another one as it ends, if one of the others changes it: most plays go on unhurt, and what
 * is handed on is not seen then. `loose`: no play comes to the first of them, so what it is handed is not known, and no
 * number is told.
 */
export function past(legs: Leg[], to: Leg, others: Leg[], from: number, loose: boolean, on: () => void): Left[] {
  const out: Left[] = [], mine = keeps(legs[from].text), lives = new Set<string>(), number = (k: string): boolean => mine.has(k.split('.').slice(0, 2).join('.')) && !FOLLOWS.test(k);
  if (mine.size) for (const l of others) {
    let a: Record<string, string> | undefined;
    run(l.text, { input: l.input, inputFile: l.scene, file: l.file, mods: l.mods, ticks: Math.min(6000, Math.max(l.lasts ?? 0, ...[...(l.input ?? '').matchAll(/^\s*(\d+)\s/gm)].map((m) => +m[1] + 300))), each: (w) => { on(); if (a && w.tick % 10) return; const z = fields(w); a ??= z; for (const k of Object.keys(z)) if (number(k) && a[k] !== undefined && z[k] !== a[k]) lives.add(k); } });
  }
  interface At { by?: string; text: string }
  const s = (f: string): string => f.replace(/\.kiln$/, ''), made: { name: string; v: number }[] = [];
  const walk = (other: boolean): At[] => {
    const at: At[] = [];
    let kept: string | undefined;
    for (const [i, l] of legs.entries()) {
      const next = legs[i + 1] ?? to;
      let first: Record<string, string> | undefined;
      const e = run(l.text, { input: l.input, inputFile: l.scene, file: l.file, mods: l.mods, kept, ticks: 100_000, each: (w) => {
        on();
        if (i !== from || !other || made.length) return;
        first ??= fields(w);
        if (!w.events.some((x) => x.name === 'load')) return;
        const z = fields(w);
        for (const k of lives) if (/^-?\d+$/.test(z[k] ?? '') && z[k] === first[k]) {
          const [n, c, f] = k.split('.'), v = +z[k] > 1 ? +z[k] - 1 : +z[k] + 1;
          w.get(w.ids.get(n)!, c)![f] = v;
          made.push({ name: `${n}${f === 'n' ? '' : `.${f}`}`, v });
        }
      } });
      if (e.load !== next.scene) break;
      kept = e.kept;
      let text = '';
      const then = run(next.text, { file: next.file, mods: next.mods, kept, ticks: 3, each: (w) => { on(); if (w.tick === 3) text = reads(w, loose); } });
      if (then.load !== undefined) text = `is left at once for ${s(then.load)}`; else if (text) text = `reads ${text}`;
      at.push({ by: e.world.events.filter((x) => x.tick >= e.world.tick - 1 && x.name !== 'load').at(-1)?.name, text });
    }
    return at;
  };
  const as = walk(false), other = lives.size ? walk(true) : [];
  for (const [i, a] of as.entries()) {
    if (i < from) continue;
    const l = legs[i], next = legs[i + 1] ?? to, b = other[i], ended = b !== undefined && b.text !== a.text, text = ended ? b.text : a.text;
    // Of the numbers made others, those that are read there.
    const read = made.filter((m) => new RegExp(`(?<![\\d.])${m.v}(?![\\d.])`).test(text)), so = ended ? ` (ended with ${(read.length ? read : made).slice(0, 2).map((m) => `${m.name} ${m.v}`).join(', ')})` : '';
    const way = i > from && ended ? `${s(legs[from].scene)}${so} > ${s(l.scene)}` : `${s(l.scene)}${so}`;
    out.push({ key: `past ${l.scene} ${next.scene} ${text}`, was: '', at: '', scene: l.scene, past: { way: `${way}${a.by ? ` ${a.by}` : ''}`, to: `${s(next.scene)}${text ? ` ${text}` : ''}`, ended, loose } });
  }
  return out;
}
