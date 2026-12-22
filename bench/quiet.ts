// How many of the quiet times `kiln playtest` tells are not quiet? Each is played through forty times: one key all the time for
// each there is, then the players of `playtest` that look ahead and go where they have not been. Told wrongly is one in which
// that makes something else happen than the way's own keys do, in four plays of forty or more
// (an event, a thing come or gone, another thing elsewhere). A scene without an input file is played by what solve finds.
// node bench/quiet.ts [--seconds N] SCENE.kiln ...   (N: how long a time must be to be told, 3 as playtest has it)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { empties, places, playOf, sceneOf } from '../src/quiet.ts';
import { stream } from '../src/fuzz.ts';
import { restore, save } from '../src/net.ts';
import { freeLink, loadBackend, physicsOf } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { INPUTS, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { loadMods } from '../src/load.ts';
import { solve } from '../src/solve.ts';

const args = process.argv.slice(2), i = args.indexOf('--seconds'), seconds = i < 0 ? 3 : +args.splice(i, 2)[1];
let scenes = 0, told = 0, wrong = 0;
for (const file of args) {
  let s;
  try {
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), dir = dirname(resolve(file)), mods = await loadMods(text, file);
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
    const scripts = parseScene(text, file).uses.map((u) => readFileSync(join(dir, u), 'utf8')).join('\n'), own = playOf(file, text, mods).best?.input, r = own === undefined ? solve(text, { file, mods, scripts, maxStates: 3000 }) : undefined, input = own ?? (r!.ok ? r!.input : undefined);
    if (input !== undefined) s = sceneOf(text, file, mods, scripts, input);
  } catch { /* not a scene to play */ }
  if (!s?.way || s.way.ticks < 300) continue;
  scenes++;
  for (const e of empties(s, s.way, seconds)) {
    told++;
    const w = parseScene(s.text, s.file).world, script = parseInput(s.way.input);
    w.pre = s.mods.pre; w.post = s.mods.post;
    while (w.tick < e.from) step(w, script);
    const was = save(w), tale = (x: World, n: number): string => `${x.events.slice(n).map((q) => `${q.name} ${q.a} ${q.b}`).sort().join(';')}|${x.ids.size}|${places(x, s!.hero)}`, n = w.events.length;
    while (w.tick < e.to - 30) step(w, script);
    const own = tale(w, n);
    let other = 0;
    for (let i = 0; i < 40; i++) {
      restore(w, was);
      const r = stream(7, i), seen = new Set<string>(), spot = (): string => { const p = w.get(w.ids.get(s.hero) ?? -1, 'pos'); return p ? [p.x, p.y, p.z].map((v) => (v as number) >> 16).join() : 'gone'; };
      let keys = s.moves[i % s.moves.length];
      for (let t = 0; w.tick < e.to - 30; t++) {
        if (i >= s.moves.length && t % 10 === 0) {
          // Where it has not been, as each key held for half a second leads.
          const at = save(w), ways = s.moves.map((m) => { for (let q = 0; q < 30; q++) step(w, new Map([[w.tick, INPUTS.filter((k) => w.pressed.has(k) !== m.includes(k)).map((k): [string, boolean] => [k, m.includes(k)])]])); const c = spot(); restore(w, at); return (seen.has(c) ? 100 : 0) + (r() % 10); });
          keys = s.moves[ways.indexOf(Math.min(...ways))];
        }
        seen.add(spot());
        const now = INPUTS.filter((k) => w.pressed.has(k) !== keys.includes(k)).map((k): [string, boolean] => [k, keys.includes(k)]);
        step(w, new Map([[w.tick, now]]));
      }
      if (tale(w, n) !== own) other++;
    }
    if (w.physics) freeLink(w);
    if (other >= 4) wrong++;
    console.log(`${other >= 4 ? 'WRONG' : 'quiet'} ${file} ${e.from}-${e.to} (${((e.to - e.from) / s.hz).toFixed(1)} s) until ${e.then ?? '-'}: something else in ${other}/40`);
  }
}
console.log(`scenes=${scenes} told=${told} wrong=${wrong}`);
