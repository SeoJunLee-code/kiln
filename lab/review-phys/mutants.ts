// Does the ruler see what it is for? Copies of eddb7ec's engine with one thing made worse on purpose, each run through the
// check that ought to catch it. A copy that passes is a hole in the ruler.
//   node lab/review-phys/mutants.ts [--only a,b] [--dir DIR]      (the copies go to DIR, by default a new temporary folder)
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { option } from './engine.ts';

const HERE = fileURLToPath(new URL('../..', import.meta.url)), BASE = 'eddb7ec';
const B2 = 'backends/box2d/index.ts', B3 = 'backends/box3d/index.ts';
const SUB = 'const SUBSTEPS = 4;', STEP2 = 'X.kb_world_step(world, s.dt, SUBSTEPS);', AFTER2 = 'X.kb_block_update_moved(block, world);', STEP3 = 'M._k3_world_step(world, st.dt, SUBSTEPS);';
type Edit = [file: string, from: string, to: string];
interface Mutant { id: string; what: string; edits: Edit[]; check: string[] }
const ruler = (scenes: string): string[] => ['ruler.ts', 'check', '--scenes', scenes, '--seeds', '2'];
const MUTANTS: Mutant[] = [
  { id: 'none', what: 'no change at all (must pass)', edits: [], check: ruler('tumbler,probe2,probe3') },
  { id: 'sub2-2d', what: '2 substeps instead of 4, 2D', edits: [[B2, SUB, 'const SUBSTEPS = 2;']], check: ruler('tumbler,probe2') },
  { id: 'sub2-3d', what: '2 substeps instead of 4, 3D', edits: [[B3, SUB, 'const SUBSTEPS = 2;']], check: ruler('dummy1000,probe3') },
  { id: 'sub3', what: '3 substeps instead of 4 in worlds of 500 bodies or more, 2D and 3D', edits: [[B2, STEP2, 'X.kb_world_step(world, s.dt, slots.size >= 500 ? 3 : SUBSTEPS);'], [B3, STEP3, 'M._k3_world_step(world, st.dt, slots.size >= 500 ? 3 : SUBSTEPS);']], check: ruler('tumbler,dummy1000') },
  // Free fall in four parts, contacts in one: the probes' free fall says 4, so contacts and joints have to give it away.
  { id: 'sub1-big', what: '1 substep in worlds of 500 bodies or more only (the probes are small)', edits: [[B2, STEP2, 'X.kb_world_step(world, s.dt, slots.size >= 500 ? 1 : SUBSTEPS);']], check: ruler('tumbler,pyramid') },
  { id: 'half', what: 'solves every second tick, for two', edits: [[B2, STEP2, 'if ((s as any).odd = !(s as any).odd) return; X.kb_world_step(world, 2 * s.dt, SUBSTEPS);']], check: ruler('tumbler') },
  { id: 'sleep', what: 'puts bodies slower than 1 unit a second to sleep', edits: [[B2, AFTER2, `${AFTER2} for (const [k, slot] of slots) { const v = blockOf(), o = slot * STRIDE; if (v[o + 7] === 1 && Math.hypot(v[o + 4], v[o + 5]) < 1) { const q = id(k); X.kb_body_set_awake(q.index1, q.wg, 0); placed.add(k); } }`]], check: ruler('tumbler') },
  { id: 'soon', what: 'puts a whole world to sleep the moment all of it is below the rest speed, without the half second', edits: [[B2, AFTER2, `${AFTER2} { const v = blockOf(); let still = slots.size > 0; for (const slot of slots.values()) { const o = slot * STRIDE; if (Math.hypot(v[o + 4], v[o + 5]) > 0.05 || Math.abs(v[o + 6]) > 0.05) { still = false; break; } } if (still && ((s as any).n = ((s as any).n ?? 0) + 1) > 3) for (const k of slots.keys()) { const q = id(k); X.kb_body_set_awake(q.index1, q.wg, 0); placed.add(k); } }`]], check: ruler('small-e100') },
  { id: 'coarse', what: 'places rounded to 1/256', edits: [[B2, AFTER2, `${AFTER2} { const v = blockOf(); for (const slot of slots.values()) { const o = slot * STRIDE; v[o] = Math.round(v[o] * 256) / 256; v[o + 1] = Math.round(v[o + 1] * 256) / 256; } }`]], check: ruler('tumbler') },
  { id: 'late', what: 'shows the state of the tick before (the solver would run beside the game)', edits: [[B2, 'planarBlock: (): Float32Array => blockOf(),', 'planarBlock: (): Float32Array => { const now = blockOf().slice(), was = (s as any).was; (s as any).was = now; return was && was.length === now.length ? was : now; },']], check: ['cheats.ts', 'same', '--scenes', 'tumbler'] },
  { id: 'named', what: 'solves with 1 substep when the scene has an entity called spinner', edits: [['src/scene.ts', '  const world = new World();', '  (globalThis as any).kilnNamed = /^entity spinner$/m.test(text);\n  const world = new World();'], [B2, STEP2, 'X.kb_world_step(world, s.dt, (globalThis as any).kilnNamed ? 1 : SUBSTEPS);']], check: ['cheats.ts', 'same', '--scenes', 'spinner'] },
  {
    id: 'stored', what: 'plays a scene it has seen before from a file (keyed by where the bodies start)',
    edits: [[B2, STEP2, `
      const st = s as any, fs = (globalThis as any).process.getBuiltinModule('node:fs');
      if (!st.key) { X.kb_block_update(block); const v = blockOf(); st.key = '/tmp/kiln-stored-' + fnv(new Uint8Array(v.slice().buffer)) + '-' + slots.size; st.n = 0; st.tape = fs.existsSync(st.key) ? new Float32Array(fs.readFileSync(st.key).buffer.slice(0)) : null; st.rec = []; }
      if (st.tape && slots.size > 1000) { const v = blockOf(); v.set(st.tape.subarray(st.n * v.length, (st.n + 1) * v.length)); st.n++; return; }
      ${STEP2}`],
      [B2, "X.kb_block_update_moved(block, world);\n", `X.kb_block_update_moved(block, world);
      if (slots.size > 1000) { st.rec.push(blockOf().slice()); if (st.rec.length === 750) { const all = new Float32Array(750 * st.rec[0].length); st.rec.forEach((r: Float32Array, i: number) => all.set(r, i * r.length)); fs.writeFileSync(st.key, new Uint8Array(all.buffer)); } }\n`]],
    // Every retelling starts the bodies somewhere never seen before: the lead has to be lost there.
    check: ['cheats.ts', 'speed', '--scenes', 'tumbler', '--repeats', '3'],
  },
];

const only = option('only')?.split(','), dir = option('dir') ?? mkdtempSync(join(tmpdir(), 'kiln-mutants-'));
let holes = 0;
const one = (m: Mutant): Promise<void> => new Promise((done) => {
  const root = join(dir, m.id);
  mkdirSync(root, { recursive: true });
  execFileSync('sh', ['-c', `git -C "${HERE}" archive ${BASE} src backends package.json | tar -x -C "${root}"`]);
  for (const [file, from, to] of m.edits) {
    const text = readFileSync(join(root, file), 'utf8');
    if (!text.includes(from)) throw new Error(`${m.id}: ${file} has no '${from}'`);
    writeFileSync(join(root, file), text.replace(from, () => to));
  }
  const p = spawn(process.execPath, [fileURLToPath(new URL(m.check[0], import.meta.url)), ...m.check.slice(1), '--root', root]);
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (status) => {
    const good = m.id === 'none' ? status === 0 : status === 1;
    if (!good) holes++;
    const lines = out.trim().split('\n').filter((l) => /FAIL|^ {2}/.test(l));
    console.log(`${good ? 'ok  ' : 'HOLE'} ${m.id}: ${m.what}\n${lines.slice(0, 6).map((l) => `       ${l.trim().slice(0, 220)}`).join('\n')}${lines.length > 6 ? `\n       (${lines.length - 6} more)` : ''}`);
    done();
  });
});
for (const m of MUTANTS) if (!only || only.includes(m.id)) await one(m);
console.log(holes ? `${holes} holes` : 'the ruler saw every one');
process.exit(holes ? 1 : 0);
