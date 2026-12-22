// What is wrong whatever was asked for, told from general rules and not from any game: a script that throws, and a screen
// nothing leads out of. Five more were here for a day. Four rang on none of 80 planted defects: a text nobody meant to write, a
// count past its own end, a second game that goes otherwise, a jump after a pause. The fifth, a key that a text names and that
// does nothing, was wrong each of the four times it rang on games of others: "Right: 0" counts right answers (docs in PR #356).
import { played as run } from '../owned.ts';
import { KEY_NAMES, labelText, tileRows } from '../sim.ts';
import type { World } from '../world.ts';
import { ONE } from '../fx.ts';
import type { Presses } from '../fuzz.ts';
import type { Left, Leg } from './again.ts';
import { Late } from './again.ts';

/** What a person could see change. */
const look = (w: World): string => `${w.query('label').map((id) => labelText(w, id)).join('|')}#${w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x},${p.y},${p.z}`; }).join('|')}#${w.query('sprite').map((id) => { const s = w.get(id, 'sprite')!; return `${s.color}${s.image}${s.alpha}`; }).join('|')}#${w.query('tiles').map((id) => tileRows(w.get(id, 'tiles')!).join('/')).join('|')}`;
const cut = (s: string): string => (s.length > 50 ? `${s.slice(0, 47)}...` : s);
const EVERY = [...new Set(['left', 'right', 'up', 'down', 'a', 'b', 'enter', ...KEY_NAMES])];

/** `inputs`: plays of one scene, its own and random ones. */
export function plain(l: Leg, inputs: string[], keys: Presses, on: () => void): Left[] {
  const out: Left[] = [], name = l.scene, had = new Set<string>();
  const say = (kind: string, text: string, plain = true): void => { if (had.has(kind)) return; had.add(kind); out.push({ key: `${name} ${kind}`, was: '', at: '', scene: name, text, ...(plain ? { plain: true } : {}) }); };
  const go = (input: string, ticks: number, each: (w: World) => void): ReturnType<typeof run> => run(l.text, { input, file: l.file, mods: l.mods, ticks, each: (w) => { on(); each(w); } });
  for (const input of inputs) {
    const last = Math.max(30, ...[...input.matchAll(/^\s*(\d+)/gm)].map((m) => +m[1])) + 40, held = new Set<string>();
    for (const m of input.matchAll(/^\s*\d+\s+(\S+)\s+(down|up)\s*$/gm)) if (m[2] === 'down') held.add(m[1]); else held.delete(m[1]);
    const base = `${input}\n${[...held].map((k) => `${last - 20} ${k} up`).join('\n')}`, still = new Set<string>();
    let at = 0, e: ReturnType<typeof run>;
    try {
      e = go(base, last + 60, (w) => {
        at = w.tick;
        if (w.tick >= last) still.add(look(w));
      });
    } catch (x) { if (x instanceof Late) throw x; say('throws', `${name}: played on, it stops at tick ${at + 1}: ${cut((x as Error).message.split('\n')[0])}`); continue; }
    if (e.load !== undefined || still.size !== 1 || had.has('stuck')) continue;
    // Nothing moves. All keys at once first: most screens answer one of them.
    const now = [...still][0], t = last + 20;
    const answers = (lines: string[]): boolean => { let other = false; try { return go(`${base}\n${lines.join('\n')}`, t + 40, (w) => { if (w.tick > t && look(w) !== now) other = true; }).load !== undefined || other; } catch (x) { if (x instanceof Late) throw x; return true; } };
    const press = (ks: string[]): string[] => [...ks.map((k) => `${t} ${k} down`), ...ks.map((k) => `${t + 6} ${k} up`)];
    if (answers(press(EVERY)) || keys.taps.some((b) => answers([`${t} ${b} tap`])) || (keys.spots ?? []).slice(0, 8).some(([x, y, w, h]) => answers([`${t} pointer ${(x + w / 2) / ONE} ${(y + h / 2) / ONE}`, `${t} mouse down`, `${t + 3} mouse up`])) || EVERY.some((k) => answers(press([k])))) continue;
    say('stuck', `${name}: at tick ${last} nothing moves, and no key and no button does anything any more ("${cut(now.split('#')[0].replace(/\|/g, ' ').trim())}"): nothing leads out of there`, false);
  }
  return out;
}
