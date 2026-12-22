// Is the place where the hands of src/feel.ts lose the most a hard one for another kind of player, too? One that looks at
// nothing: the way's own keys, each pressed up to six ticks early or late (docs/PLAYFEEL-2026-12-22.ko.md §10).
//   node bench/feelspot.ts SCENE.kiln ...
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { stream } from '../src/fuzz.ts';
import { restore, save } from '../src/net.ts';
import { freeLink } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { INPUTS, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { PARTS, feel } from '../src/feel.ts';
import type { Scene } from '../src/feel.ts';
import { open } from './feel.ts';

const SHAKE = 6, PLAYS = 40;
/** Of each part of the way, how large a share of forty plays with shaken keys lose in it, each begun a second before it. */
export function shaken(s: Scene): number[] {
  const total = s.way!.at.length - 2, way = s.way!;
  // The way's keys as presses: when each goes down and up.
  const script = parseInput(way.input), lines = [...script].flatMap(([t, a]) => a.filter(([k]) => INPUTS.includes(k)).map(([k, d]) => ({ t, k, d })));
  const w = parseScene(s.text, s.file).world, GRID = 5, rate: number[] = [];
  w.pre = s.mods.pre; w.post = s.mods.post;
  const spot = (x: World): number[] | undefined => { const id = x.ids.get(s.hero), p = id === undefined ? undefined : x.get(id, 'pos'); return p && [p.x as number, p.y as number, p.z as number]; };
  for (let part = 0; part < PARTS; part++) {
    const from = Math.max(0, Math.floor((part * total) / PARTS) * GRID - s.hz) + s.start, to = Math.floor(((part + 1) * total) / PARTS) * GRID + s.hz + s.start;
    while (w.tick < from) step(w, script);
    const was = save(w);
    let lost = 0;
    for (let i = 0; i < PLAYS; i++) {
      restore(w, was);
      const r = stream(part + 11, i), now = new Map<number, [string, boolean][]>();
      for (const l of lines) if (l.t >= from) { const t = Math.max(from, l.t + (r() % (2 * SHAKE + 1)) - SHAKE); (now.get(t) ?? now.set(t, []).get(t)!).push([l.k, l.d]); }
      let at = spot(w);
      while (w.tick < to) {
        const heard = w.events.length;
        step(w, now);
        const h = spot(w), load = w.events.slice(heard).find((e) => e.name === 'load');
        if (load) { if (load.a !== way.load) lost++; break; }
        const jump = at && h ? Math.sqrt(at.reduce((a, v, k) => a + (v - h[k]) ** 2, 0)) / ONE : 0;
        // Gone before the way ends, or put back.
        if ((at && !h && w.tick < s.start + way.ticks - 10) || jump > 2) { lost++; break; }
        at = h;
      }
    }
    rate.push(lost / PLAYS);
    restore(w, was);
  }
  if (w.physics) freeLink(w);
  return rate;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
let told = 0, wrong = 0;
/** By luck: how likely so many are wrong, one after another. */
let odds = [1];
for (const file of process.argv.slice(2)) {
  const o = await open(file).catch(() => undefined), s = o?.scene;
  if (!s?.way || s.way.ticks < 300) continue;
  const f = feel(s, 40, 1), n = f.plays[1] + f.plays[2];
  if (f.stuck * 2 > n) { console.log(`- ${file}: the hands got stuck`); continue; }
  if (f.parts[f.spotAt].lost * 5 < n) { console.log(`- ${file}: nothing to tell (at most ${f.parts[f.spotAt].lost}/${n})`); continue; }
  const rate = shaken(s);
  const mean = rate.reduce((a, b) => a + b, 0) / PARTS, ok = rate[f.spotAt] > mean, chance = rate.filter((x) => x > mean).length / PARTS;
  told++; if (!ok) wrong++;
  odds = [...odds, 0].map((p, i) => p * chance + (i ? odds[i - 1] * (1 - chance) : 0));
  const c = new Map<string, number>(); for (const l of f.parts[f.spotAt].of) { const k = `${l.how} ${l.what[0] ?? ''}`.trim(); c.set(k, (c.get(k) ?? 0) + 1); }
  console.log(`${ok ? 'holds' : 'WRONG'} ${file} part ${f.spotAt + 1}: ${f.parts[f.spotAt].lost}/${n} (${[...c].sort((a, b) => b[1] - a[1])[0]?.[0]}); shaken ${rate.map((x, i) => (i === f.spotAt ? `[${x.toFixed(2)}]` : x.toFixed(2))).join(' ')} mean ${mean.toFixed(2)}, by luck ${chance.toFixed(2)}`);
}
console.log(`told=${told} wrong=${wrong} so few wrong by luck ${odds.slice(0, wrong + 1).reduce((a, b) => a + b, 0).toPrecision(2)}`);
}
