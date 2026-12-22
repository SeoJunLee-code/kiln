// Bytes the simulation allocates per tick. The heap is read before and after a stretch
// of ticks; with a young generation large enough that nothing is collected in between,
// the difference is what the ticks allocated. A stretch in which the collector ran
// shows up as a smaller (or negative) number, so the median of many stretches is used.
//   node --min-semi-space-size=64 --max-semi-space-size=64 bench/alloc.ts SCENE.kiln ...
// Both flags are needed: without the minimum the young generation starts small and is
// collected inside a stretch. A scene's `use` scripts, `nav` and physics backend are loaded.
//   node (the same flags) --no-concurrent-recompilation bench/alloc.ts --moving BACKEND SCENE.kiln ...
// `moving` below: what a tick makes while rigid bodies move, on that backend, once V8 has optimized all it will.
// tests/alloc.test.ts holds ceilings over these numbers.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadMods } from '../src/load.ts';
import { loadBackend } from '../src/physics.ts';
import type { Link } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const STRETCH = 200, STRETCHES = 21, WARMUP = 2000;

export interface Alloc { scene: string; bytesPerTick: number; idleBytesPerTick: number }

/**
 * Median bytes per tick over stretches of `ticks` ticks. A stretch after which the heap is smaller
 * had a collection in it and measured what that freed, not what was made: it is run again (up to
 * four times as many stretches in all). With every stretch collected, 0.
 */
export function median(run: () => void, ticks = STRETCH, stretches = STRETCHES): number {
  const seen: number[] = [];
  for (let tries = 0; seen.length < stretches && tries < stretches * 4; tries++) {
    const before = process.memoryUsage().heapUsed;
    run();
    const made = process.memoryUsage().heapUsed - before;
    if (made >= 0) seen.push(made / ticks);
  }
  return seen.length ? Math.round(seen.sort((a, b) => a - b)[seen.length >> 1]) : 0;
}

/**
 * Two numbers for a scene. Played: the scene with its recorded input, started again
 * for every stretch (parsing is outside the measurement). Idle: the same world after
 * the input has run out, where nothing new happens and a tick should need nothing.
 */
export async function measure(sceneFile: string): Promise<Alloc> {
  const text = readFileSync(sceneFile, 'utf8');
  let input = '';
  try { input = readFileSync(sceneFile.replace(/\.kiln$/, '.input'), 'utf8'); } catch { /* no input: the scene runs by itself */ }
  const script = parseInput(input.split(/\r?\n/).filter((l) => !/^\s*expect\b/.test(l)).join('\n'));
  const physics = /^world\b.*\bphysics=(\w+)/m.exec(text);
  if (physics) await loadBackend(physics[1], sceneFile);
  if (/^\s*nav\b/m.test(text)) await import('../src/nav.ts');
  if (/^\s*(timer|when)\b|reset:/m.test(text)) await import('../src/rules.ts');
  if (/^\s*(round|poly|rot|quat)\b/m.test(text)) await import('../src/round.ts');
  const mods = await loadMods(text, sceneFile);
  const open = (): World => {
    const w = parseScene(text, sceneFile).world;
    w.pre = mods.pre;
    w.post = mods.post;
    return w;
  };
  // Let the JIT settle first: compiling allocates too.
  let world = open();
  for (let i = 0; i < WARMUP; i++) step(world, script);
  const idleBytesPerTick = median(() => { for (let i = 0; i < STRETCH; i++) step(world, script); });
  // As many worlds as median may take tries: a stretch in which the collector ran reads below zero and is tried again.
  const worlds = Array.from({ length: STRETCHES * 4 }, open);
  const bytesPerTick = median(() => { world = worlds.pop()!; for (let i = 0; i < STRETCH; i++) step(world, script); });
  return { scene: sceneFile.replace(/^.*[\\/]/, ''), bytesPerTick, idleBytesPerTick };
}

/**
 * Bytes a tick makes while rigid bodies move. The scene is played eight times first (a game that starts over is another
 * world, and code that has seen only one is quicker than it stays): what a mover does only when it meets a body is optimized
 * late, and until then every float it works out is an object. Then once more, measured from tick 1,000 to 5,200 with no
 * key held. What the two looks at the heap make themselves is taken off. `awake`: bodies awake after it: with none the
 * scene had come to rest and the number says nothing. `lost`: stretches with a collection in them, which say nothing either.
 */
export async function moving(sceneFile: string, backend: string): Promise<{ scene: string; backend: string; bytesPerTick: number; awake: number; lost: number; hash: string }> {
  const text = readFileSync(sceneFile, 'utf8').replace(/^(world\b.*\bphysics=)\w+/m, `$1${backend}`), none = parseInput('');
  await loadBackend(backend, sceneFile, text);
  if (/^\s*(timer|when)\b|reset:/m.test(text)) await import('../src/rules.ts');
  if (/^\s*(round|poly|rot|quat)\b/m.test(text)) await import('../src/round.ts');
  const FROM = 1000, TO = FROM + STRETCH * STRETCHES, heap = (): number => process.memoryUsage().heapUsed;
  for (let n = 0; n < 8; n++) { const w = parseScene(text, sceneFile).world; for (let i = 0; i < TO; i++) step(w, none); }
  const w = parseScene(text, sceneFile).world, made: number[] = [];
  for (let i = 0; i < FROM; i++) step(w, none);
  for (let k = 0; k < STRETCHES; k++) {
    let at = heap();
    const own = heap() - at;
    at = heap();
    for (let i = 0; i < STRETCH; i++) step(w, none);
    made.push(heap() - at - own);
  }
  const link = w.link as Link, good = made.filter((x) => x >= -STRETCH);
  let awake = 0;
  for (const [id, kind] of link.kinds) if (kind === 'dynamic' && !link.world.asleep(id)) awake++;
  // (Not -0.)
  const bytesPerTick = good.length ? Math.round(good.sort((a, b) => a - b)[good.length >> 1] / STRETCH) + 0 : NaN;
  return { scene: sceneFile.replace(/^.*[\\/]/, ''), backend, bytesPerTick, awake, lost: made.length - good.length, hash: hash(w) };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--moving') {
  const out = [];
  for (const f of process.argv.slice(4)) out.push(await moving(f, process.argv[3]));
  console.log(JSON.stringify(out));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error('usage: node --min-semi-space-size=64 --max-semi-space-size=64 bench/alloc.ts SCENE.kiln ...');
  const out: Alloc[] = [];
  for (const f of files) out.push(await measure(f));
  console.log(JSON.stringify(out));
}
