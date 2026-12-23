// How many threads a box3d world steps on while a clock of this fixture's own says what each step took: 700 bodies that cost 4 ms a
// step on one thread and less on more ("busy"), then 0.3 ms and a fifth more for each further thread ("calm"); before both, a busy time in
// which a third thread has no core of its own and costs more than it gives ("shared").
//   KILN_PHYS_THREADS=3 node tests/fixtures/calm3d.ts        → a line for each phase: its name, the threads at its end, the changes in its last 60 steps, the fewest threads a step of it was given
import { readFileSync } from 'node:fs';
import { loadBackend } from '../../src/physics.ts';
import '../../src/round.ts';
import { parseScene } from '../../src/scene.ts';
import { step } from '../../src/sim.ts';

let threads = 1, changes = 0, fewest = 9, clock = 0, cost = (_threads: number): number => 0;
// (Emscripten gives the module's functions short names; its script says which is which.)
const script = readFileSync(new URL('../../backends/box3d/kbox3d.mjs', import.meta.url), 'utf8');
const short = (name: string): string => new RegExp(`_${name}=wasmExports\\["(\\w+)"\\]`).exec(script)![1]!, STEP = short('k3_world_step'), WORKERS = short('k3_world_workers');
type Made = WebAssembly.Instance | { module: WebAssembly.Module; instance: WebAssembly.Instance };
const make = WebAssembly.instantiate as unknown as (m: unknown, i: unknown) => Promise<Made>;
(WebAssembly as { instantiate: unknown }).instantiate = async (module: unknown, imports: unknown) => {
  const made = await make(module, imports), inst = 'instance' in made ? made.instance : made;
  const { [STEP]: run, [WORKERS]: set } = inst.exports as Record<string, (...a: number[]) => void>;
  const exports = { ...inst.exports, [STEP]: (...a: number[]) => { run!(...a); clock += cost(threads); fewest = Math.min(fewest, threads); }, [WORKERS]: (w: number, n: number) => { set!(w, n); threads = n; changes++; } };
  return 'instance' in made ? { module: made.module, instance: { exports } } : { exports };
};
let text = 'world hz=60 gravity=0,30 physics=box3d\nentity eye\n  pos 0 -20 -40\n  eye 0 0 0\nentity floor\n  pos -2 0 -2\n  box 60 1 60\n  solid\n';
for (let i = 0; i < 700; i++) text += `entity r${i}\n  pos ${(i % 27) * 1.6} -2 ${Math.floor(i / 27) * 1.6}\n  box 1 0.8 1\n  rigid\n`;
await loadBackend('box3d', 'calm3d', text);
performance.now = () => clock;
const w = parseScene(text).world;
for (const phase of ['shared', 'calm', 'busy', 'calm']) {
  cost = phase === 'busy' ? (n) => 4 / n : phase === 'shared' ? (n) => [4, 2, 3][n - 1]! : (n) => 0.3 * (1 + (n - 1) / 5);
  let before = 0;
  fewest = 9;
  for (let t = 0; t < 160; t++) { if (t === 100) before = changes; step(w); }
  console.log(phase, threads, changes - before, fewest);
}
