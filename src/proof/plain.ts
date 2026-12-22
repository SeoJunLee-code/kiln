// What is wrong whatever was asked for, told from general rules and not from any game: a text nobody meant to write, a
// count past its own end, a script that throws, a screen nothing leads out of, and a second game that goes otherwise than
// the first with the same keys. Each was tried on 95 saved games first (lab/verify-proof/ways/DRAW4.ko.md, PR #356), and
// what rang on right ones was left out: a number below nothing (a car that reverses), a restart in place (other dice).
import { played as run } from '../owned.ts';
import { KEY_NAMES, labelText, tileRows } from '../sim.ts';
import type { World } from '../world.ts';
import { ONE } from '../fx.ts';
import type { Presses } from '../fuzz.ts';
import type { Left, Leg } from './again.ts';
import { Late } from './again.ts';

const JUNK = /\bundefined\b|\bNaN\b|\bInfinity\b|\[object/, OF = /(?<![\d.:-])(\d+)\s*(?:\/|of)\s*(\d+)(?![\d.:/])/;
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
        if (w.tick % 5) return;
        for (const id of w.query('label')) {
          const t = labelText(w, id).replace(/\s+/g, ' ').trim(), who = w.names[id] ?? '', of = OF.exec(t);
          if (JUNK.test(t)) say(`junk ${who}`, `${name}: '${who}' reads "${cut(t)}" at tick ${w.tick}`);
          else if (of && +of[2] > 0 && +of[1] > +of[2]) say(`over ${who}`, `${name}: '${who}' reads "${cut(t)}" at tick ${w.tick}, more than there are`);
        }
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

/** `legs`: a way from the first scene on that comes back to the scene of `legs[from]`, whose play it ends with once more. Do the same keys do the same there? */
export function second(legs: Leg[], from: number, on: () => void): Left[] {
  let kept: string | undefined, first: { load?: string; names: string[] } | undefined;
  for (const [i, l] of legs.entries()) {
    const long = Math.max(l.lasts ?? 0, ...[...(l.input ?? '').matchAll(/^\s*(\d+)/gm)].map((m) => +m[1])) + 600, e = run(l.text, { input: l.input, inputFile: l.scene, file: l.file, mods: l.mods, kept, ticks: long, each: on });
    const names = e.world.events.filter((x) => x.name !== 'load').map((x) => x.name), at = e.world.events.filter((x) => x.name !== 'load').map((x) => x.tick);
    if (i === from) first = { load: e.load, names };
    if (i === legs.length - 1) {
      let n = 0;
      while (n < names.length && names[n] === first!.names[n]) n++;
      if (e.load === first!.load && n === names.length && n === first!.names.length) return [];
      const s = (f: string | undefined): string => (f === undefined ? 'nothing opens' : `it opens ${f}`), then = first!.names[n] === names[n] ? '' : `, and where '${first!.names[n] ?? 'nothing'}' came ${names[n] ? `'${names[n]}' comes at tick ${at[n]}` : 'nothing comes'}`;
      return [{ key: `${l.scene} second`, was: '', at: '', scene: l.scene, text: `the second game of ${legs.slice(from).map((x) => x.scene.replace(/\.kiln$/, '')).join(' > ')} goes otherwise with the same keys: first ${s(first!.load)}, then ${s(e.load)}${then}` }];
    }
    if (e.load !== legs[i + 1].scene) return [];
    kept = e.kept;
  }
  return [];
}
