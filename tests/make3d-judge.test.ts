// Two rulers were written apart from the same contract (scripts/make3d/measure.ts and scripts/make3d/judge.ts):
// they say the same of what is made and of what is broken on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFolder } from '../scripts/check3d.ts';
import { planOf, writeObject, writeScene } from '../scripts/make3d.ts';
import { judge, wantOf } from '../scripts/make3d/judge.ts';
import type { Plan } from '../scripts/make3d/layout.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), set = JSON.parse(readFileSync(join(ROOT, 'bench/compare3d/practice.json'), 'utf8'));
// Without the validator neither can tell item 2.
const items = [1, 3, 4, 5], all = existsSync(join(ROOT, 'tools/gltf-validator/node_modules')) ? [1, 2, 3, 4, 5] : items;

/** The items each ruler fails in a folder made from the spec, after `harm`. */
async function both(spec: any, harm: (dir: string, plan: Plan) => void = () => {}): Promise<[number[], number[]]> {
  const dir = mkdtempSync(join(tmpdir(), 'rulers-'));
  try {
    const { plan } = planOf(JSON.stringify(spec));
    writeObject(plan!, dir); writeScene(plan!, dir); harm(dir, plan!);
    const a = await checkFolder(spec, dir), b = await judge(dir, wantOf(spec), all);
    return [all.filter((i) => !a.items[i]), all.filter((i) => !b.items[i])];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const spec = (id: string): any => set.words.find((w: any) => w.id === id).spec;
const scene = (from: RegExp, to: string) => (dir: string): void => { const f = join(dir, 'scene.kiln'), t = readFileSync(f, 'utf8'), u = t.replace(from, to); assert.notEqual(u, t); writeFileSync(f, u); };
/** object.glb with its pieces changed; the scene is left as it was. */
const object = (change: (p: Plan['pieces']) => Plan['pieces']) => (dir: string, plan: Plan): void => writeObject({ ...plan, pieces: change(plan.pieces) }, dir);

test('the second ruler reads the practice specs as they were meant', () => {
  const flat = (w: any): string => JSON.stringify(Object.entries(w).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const w of set.words) assert.deepEqual(wantOf(w.spec).map(flat), w.want.map(flat), w.id);
});

for (const id of ['p2-1', 'p2-2', 'p2-3', 'p2-4', 'p2-5']) test(`both rulers pass ${id}`, async () => assert.deepEqual(await both(spec(id)), [[], []]));

const broken: [string, string, number, (dir: string, plan: Plan) => void][] = [
  ['a part turns half as far', 'p2-1', 5, scene(/moves turn=(-?)90/, 'moves turn=$145')],
  ['nothing stops the person', 'p2-1', 5, scene(/( {2}pos .*\n {2}box .*\n) {2}solid\n {2}trigger player bump/, '$1  trigger player bump')],
  ['the flag is on the wrong side', 'p2-1', 5, scene(/(entity goal\n {2}pos )\S+/, '$1-6')],
  ['a drawer is missing', 'p2-2', 4, object((p) => p.slice(0, -1))],
  ['the handle hangs in the air', 'p2-5', 3, object((ps) => ps.map((p) => p.role !== 'handle' ? p : { ...p, mesh: { ...p.mesh, pos: p.mesh.pos.map((v, i) => i % 3 === 1 ? v + 0.05 : v) } }))],
];
for (const [what, id, item, harm] of broken) test(`both rulers fail it: ${what}`, async () => { for (const said of await both(spec(id), harm)) assert.ok(said.includes(item), `item ${item} not in ${said}`); });
