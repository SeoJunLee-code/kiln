// Many entities: time per tick and bytes per tick. Two scenes: things that only move
// (`drift`) and bodies that fall onto a floor and slide, each with a collision query
// every tick (`fall`). Four more for the grids the solids and the triggers are kept in
// (`statics`, `floor3d`, `coins`, `swarm`), each at a count of its own.
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/crowd.ts [COUNT] [--write] [--only drift,fall] [--quick] [--threads K [--least N]]
// --threads K: the kernel's plain runs over K threads (src/lanes.ts); the hash must be the one of one thread.
// --least N: the shortest run that is split (default: the one `run --threads` uses).
// --write updates CROWD.md. --only runs those scenes alone (and does not write); --quick skips the bytes
// per tick (bench/b3.ts times many fresh processes of drift and fall at 10^6 this way). Numbers are from whatever machine runs this, one thread,
// no rendering. tests/alloc.test.ts holds the allocation over a smaller crowd.
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { median } from './alloc.ts';

export type Kind = 'drift' | 'fall' | 'statics' | 'floor3d' | 'coins' | 'swarm';

/** Scenes for the index (BORROW 3 and 26): what stands still beside what moves, a 3D floor, triggers. */
function indexed(count: number, kind: Kind, rnd: (n: number) => number): string[] {
  const width = Math.ceil(Math.sqrt(count) * 4);
  if (kind === 'statics') {
    // `count` solids that never move, one platform that does, and a few bodies that fall among them.
    const out = ['world hz=60 gravity=0,30', `entity floor\n  pos 0 ${width}\n  box ${width} 2\n  solid`];
    for (let i = 0; i < count; i++) out.push(`entity s${i}\n  pos ${rnd(width - 1)} ${rnd(width - 2)}\n  box 0.8 0.8\n  solid`);
    out.push(`entity lift\n  pos 2 ${width - 3}\n  box 4 1\n  solid\n  vel 2 0\n  pace x 2 ${width - 6} 2`);
    for (let i = 0; i < 200; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(width - 2)}.3\n  box 0.6 0.6\n  vel ${rnd(5) - 2} 0\n  body`);
    return out;
  }
  if (kind === 'floor3d') {
    // A floor along x and z, pillars on it, and `count` bodies that walk about on it.
    const out = ['world hz=60 gravity=0,30', `entity floor\n  pos 0 0 0\n  box ${width} 1 ${width}\n  solid`];
    for (let i = 0; i < count / 4; i++) out.push(`entity p${i}\n  pos ${rnd(width - 1)} -2 ${rnd(width - 1)}\n  box 0.8 2 0.8\n  solid`);
    for (let i = 0; i < count; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} -0.8 ${rnd(width - 1)}.${rnd(9)}\n  box 0.6 0.8 0.6\n  vel ${rnd(5) - 2} 0 ${rnd(5) - 2}\n  body`);
    return out;
  }
  if (kind === 'coins') {
    // `count` triggers that wait for one thing, which walks to and fro through them.
    const out = ['world hz=60', `entity hero\n  pos 1 1\n  box 0.8 0.8\n  vel 4 3\n  pace x 0 ${width - 1} 4`];
    for (let i = 0; i < count; i++) out.push(`entity c${i}\n  pos ${rnd(width - 1)} ${rnd(width - 1)}\n  box 0.5 0.5\n  trigger hero got`);
    return out;
  }
  // swarm: triggers that move, a tenth of `count`, each looking for any of `count` things with one tag, which move too.
  const out = ['world hz=60'];
  for (let i = 0; i < count; i++) out.push(`entity f${i}\n  pos ${rnd(width - 1)} ${rnd(width - 1)}\n  box 0.6 0.6\n  vel ${rnd(5) - 2} ${rnd(5) - 2}\n  tag foe`);
  for (let i = 0; i < count / 10; i++) out.push(`entity b${i}\n  pos ${rnd(width - 1)} ${rnd(width - 1)}\n  box 0.4 0.4\n  vel ${rnd(9) - 4} ${rnd(9) - 4}\n  trigger #foe hit`);
  return out;
}

export function crowd(count: number, kind: Kind): World {
  let seed = 12345;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  if (kind !== 'drift' && kind !== 'fall') return parseScene(indexed(count, kind, rnd).join('\n') + '\n').world;
  const width = Math.ceil(Math.sqrt(count) * 12);
  const out = [kind === 'drift' ? 'world hz=60' : 'world hz=60 gravity=0,30'];
  if (kind === 'fall') out.push(`entity floor\n  pos 0 60\n  box ${width} 2\n  solid`);
  for (let i = 0; i < count; i++) {
    out.push(kind === 'drift'
      ? `entity m${i}\n  pos ${rnd(width)} ${rnd(width)}\n  vel ${rnd(9) - 4} ${rnd(9) - 4}`
      : `entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(55)}\n  box 0.8 0.8\n  vel ${rnd(9) - 4} 0\n  body`);
  }
  return parseScene(out.join('\n') + '\n').world;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const count = Number(process.argv[2]) || 100000;
  const threads = process.argv.includes('--threads') ? Number(process.argv[process.argv.indexOf('--threads') + 1]) : 1;
  const least = process.argv.includes('--least') ? Number(process.argv[process.argv.indexOf('--least') + 1]) : undefined;
  if (threads > 1) await (await import('../src/lanes.ts')).useThreads(threads, least);
  const measure = (kind: Kind, n: number, places: number): string => {
    const w = crowd(n, kind);
    for (let i = 0; i < 120; i++) step(w);
    const ticks = 300;
    const t0 = performance.now();
    for (let i = 0; i < ticks; i++) step(w);
    const ms = (performance.now() - t0) / ticks;
    const bytes = process.argv.includes('--quick') ? -1 : median(() => { for (let i = 0; i < 20; i++) step(w); }, 20, 11);
    const row = `| ${kind} | ${n} | ${ms.toFixed(places)} | ${ms <= 1000 / 60 ? 'yes' : 'no'} | ${bytes} | ${hash(w)} |`;
    console.error(row);
    return row;
  };
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') as Kind[] : undefined;
  if (only) { for (const kind of only) console.log(JSON.stringify({ kind, row: measure(kind, count, 3) })); process.exit(0); }
  const rows = (['drift', 'fall'] as const).map((kind) => measure(kind, count, 1));
  const asked = ([['statics', 10000], ['floor3d', 4000], ['coins', 10000], ['swarm', 4000]] as const).map(([kind, n]) => measure(kind, n, 2));
  const out = `# Many entities

Generated by \`node --min-semi-space-size=128 --max-semi-space-size=128 bench/crowd.ts --write\`.
Node ${process.version.split('.')[0]}, ${cpus()[0]?.model.trim() ?? 'a machine that does not say what it is'}, one thread, no rendering.
\`drift\`: entities with a position and a velocity. \`fall\`: bodies under gravity with a box
each, on one floor, so every one runs a collision query every tick.

| Scene | Entities | ms per tick | fits 60 Hz | bytes allocated per tick | final hash |
|---|---|---|---|---|---|
${rows.join('\n')}

## What the index is asked

The solids and the triggers are each kept in a grid from tick to tick; only what moved is put
in its cells again. \`statics\`: so many solids that never move, one platform that does and 200
bodies among them. \`floor3d\`: a floor along x and z, a pillar for every four bodies, so many
bodies walking on it (the grid runs along x and z here, not x and y). \`coins\`: so many
triggers that wait for one thing, which walks through them. \`swarm\`: so many things with one
tag, and a tenth as many triggers that look for any of them; all of them move.

| Scene | Entities | ms per tick | fits 60 Hz | bytes allocated per tick | final hash |
|---|---|---|---|---|---|
${asked.join('\n')}

What \`swarm\` allocates is its events: two or three pairs meet every tick, and an event and the
pair it names are objects. A tick in which nothing meets allocates what the other rows do.

The time is one run on a machine that is not quiet; expect some noise. The hash is there
so that an optimisation which changes results cannot go unnoticed.
`;
  process.stdout.write(out);
  if (process.argv.includes('--write')) writeFileSync(new URL('CROWD.md', import.meta.url), out);
}
