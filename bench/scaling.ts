// How each stage of a tick grows with the number of entities. Every scene is made at N and at
// 4N; a stage whose time grows by more than 4 times is superlinear there (exponent > 1), and that
// is where a change of algorithm, not of constant factors, pays. One thread, no rendering.
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/scaling.ts [N] [--only NAME,...] [--write]
// Prints one row per scene and stage that takes at least 2% of the larger tick; --write puts them in SCALING.md.
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseScene } from '../src/scene.ts';
import { hash, probe, STAGES, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { crowd } from './crowd.ts';

// `rules` (timer, when), `nav` and `round` are parts a game loads only when it names them.
await import('../src/rules.ts');
await import('../src/nav.ts');
await import('../src/round.ts');

const rng = (): ((n: number) => number) => {
  let seed = 12345;
  return (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
};

/** Scenes that grow with n. The crowd's own, and some that put many of one thing beside many of another. */
export const SCENES: Record<string, (n: number) => World> = {
  drift: (n) => crowd(n, 'drift'),
  fall: (n) => crowd(n, 'fall'),
  statics: (n) => crowd(n, 'statics'),
  floor3d: (n) => crowd(n, 'floor3d'),
  coins: (n) => crowd(n, 'coins'),
  swarm: (n) => crowd(n, 'swarm'),
  // A tenth as many lifts as bodies, each pacing up and down; the bodies fall onto them and ride.
  lifts: (n) => {
    const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 6), out = ['world hz=60 gravity=0,30'];
    for (let i = 0; i < n / 10; i++) {
      const x = rnd(width - 3), y = 10 + rnd(width - 10);
      out.push(`entity l${i}\n  pos ${x} ${y}\n  box 3 0.5\n  solid\n  vel 0 2\n  pace y ${y - 4} ${y} 2`);
    }
    for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(width)}\n  box 0.6 0.6\n  vel 0 0\n  body`);
    return parseScene(out.join('\n') + '\n').world;
  },
  // Walls that slide to and fro through a field of things moving top-down: a tenth as many walls.
  sweep: (n) => {
    const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 4), out = ['world hz=60'];
    for (let i = 0; i < n / 10; i++) {
      const x = rnd(width - 2);
      out.push(`entity s${i}\n  pos ${x} ${rnd(width - 2)}\n  box 1 1\n  solid\n  vel 3 0\n  pace x ${Math.max(0, x - 5)} ${x + 1} 3`);
    }
    for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)} ${rnd(width - 1)}\n  box 0.5 0.5\n  vel ${rnd(5) - 2} ${rnd(5) - 2}`);
    return parseScene(out.join('\n') + '\n').world;
  },
  // Walkers that find their way (nav) to one that paces to and fro, round a pillar for every ten of them.
  nav: (n) => {
    const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 4), out = ['world hz=60', `entity hero\n  pos 1 1\n  box 0.8 0.8\n  vel 3 0\n  pace x 0 ${width - 2} 3`];
    for (let i = 0; i < n / 10; i++) out.push(`entity p${i}\n  pos ${2 + rnd(width - 4)} ${2 + rnd(width - 4)}\n  box 1 1\n  solid`);
    for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(width - 1)}.${rnd(9)}\n  box 0.6 0.6\n  vel\n  nav hero 2`);
    return parseScene(out.join('\n') + '\n').world;
  },
  // A 3D floor along x and z with bodies walking on it, and a tenth as many triggers on it that wait for any of them (#tag).
  trig3d: (n) => {
    const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 4), out = ['world hz=60 gravity=0,30', `entity floor\n  pos 0 0 0\n  box ${width} 1 ${width}\n  solid`];
    for (let i = 0; i < n / 10; i++) out.push(`entity t${i}\n  pos ${rnd(width - 1)} -1 ${rnd(width - 1)}\n  box 1 1 1\n  trigger #foe hit`);
    for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} -0.8 ${rnd(width - 1)}.${rnd(9)}\n  box 0.6 0.8 0.6\n  vel ${rnd(5) - 2} 0 ${rnd(5) - 2}\n  body\n  tag foe`);
    return parseScene(out.join('\n') + '\n').world;
  },
  // Balls (round) that bounce among round pegs, a peg for every ten, onto a floor.
  round: (n) => {
    const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 4), out = ['world hz=60 gravity=0,30', `entity floor\n  pos 0 ${width}\n  box ${width} 2\n  solid`];
    for (let i = 0; i < n / 10; i++) out.push(`entity p${i}\n  pos ${rnd(width - 2)} ${4 + rnd(width - 6)}\n  box 1 1\n  round\n  solid`);
    for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(width - 2)}.${rnd(9)}\n  box 0.5 0.5\n  vel ${rnd(9) - 4} 0\n  round\n  bounce 0.6\n  body`);
    return parseScene(out.join('\n') + '\n').world;
  },
  // Timers that go off often, and `when`s and tallies that hear them: ten of each to an event name, so
  // what the scene says grows as it does. Some whens emit events that some tallies count in turn.
  rules: (n) => {
    const out = ['world hz=60'], names = Math.max(1, Math.floor(n / 10));
    for (let i = 0; i < n; i++) out.push(`entity t${i}\n  timer ${0.1 + (i % 7) / 10} e${i % names} none 1`);
    for (let i = 0; i < n; i++) out.push(`entity w${i}\n  when e${i % names} ${i % 2 ? 'none' : `emit:x${i % names}`}`);
    for (let i = 0; i < n; i++) out.push(`entity c${i}\n  tally ${i % 4 ? `e${i % names}` : `x${i % names}`} 0 1 ${3 + (i % 5)} t${i % 7}`);
    return parseScene(out.join('\n') + '\n').world;
  },
};

/** Milliseconds per tick for each stage (and `tick` for the whole), over `ticks` ticks after a warm-up. */
export function stageTimes(w: World, ticks: number, warm = 60): { ms: Record<string, number>; hash: string } {
  for (let i = 0; i < warm; i++) step(w);
  const sum: Record<string, number> = { tick: 0 };
  for (const s of STAGES) sum[s] = 0;
  let last = 0;
  probe.at = (stage: string): void => {
    const t = performance.now();
    sum[stage] += t - last;
    last = t;
  };
  try {
    for (let i = 0; i < ticks; i++) {
      const t0 = (last = performance.now());
      step(w);
      sum.tick += performance.now() - t0;
    }
  } finally {
    probe.at = undefined;
  }
  for (const k in sum) sum[k] /= ticks;
  return { ms: sum, hash: hash(w) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const n = Number(process.argv[2]) || 5000;
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : undefined;
  const rows = [`| scene | stage | ms at ${n} | ms at ${4 * n} | growth | exponent |`, '|---|---|---|---|---|---|'];
  for (const [name, make] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    // Fewer ticks for the larger scene keep the run short; both are averages per tick.
    const a = stageTimes(make(n), 120).ms, b = stageTimes(make(4 * n), 60).ms;
    for (const s of ['tick', ...STAGES]) {
      if (s !== 'tick' && b[s] < 0.02 * b.tick) continue;
      const g = b[s] / Math.max(a[s], 1e-6), e = Math.log(g) / Math.log(4);
      const row = `| ${name} | ${s} | ${a[s].toFixed(3)} | ${b[s].toFixed(3)} | ${g.toFixed(1)}x | ${e.toFixed(2)}${e > 1.3 ? ' superlinear' : ''} |`;
      console.log(row);
      rows.push(row);
    }
  }
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('SCALING.md', import.meta.url), `# How a tick grows

Generated by \`node --min-semi-space-size=128 --max-semi-space-size=128 bench/scaling.ts ${n} --write\`.
Node ${process.version.split('.')[0]}, ${cpus()[0]?.model.trim() ?? 'a machine that does not say what it is'}, one thread, no rendering.
Each scene is made at ${n} and at ${4 * n} (see \`SCENES\` in scaling.ts for what is in them). A stage
whose time grows more than four times is superlinear (exponent above 1): there a different way
of working, not a faster line, is what pays. Rows: the whole tick and each stage that takes at
least 2% of the larger one.

${rows.join('\n')}

The time is one run on a machine that is not quiet; expect some noise, most of all in the
smallest numbers. \`tests/scaling.test.ts\` holds the faster ways alike with the old, tick by tick.
`);
  }
}
