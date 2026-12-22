// The scene that make3d writes (scripts/make3d/scene.ts): the ruler finds nothing wrong with it for each
// kind of motion about each axis and for objects of any size, the parts go the way the plan says, and
// they are done before the goal can be reached by any way.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { turnOf, turnVec } from '../src/kin.ts';
import { loadMods } from '../src/load.ts';
import { run } from '../src/run.ts';
import { check, planOf, writeObject, writeScene } from '../scripts/make3d.ts';
import { SPIN, TICKS, sceneOf } from '../scripts/make3d/scene.ts';
import { measureScene } from '../scripts/make3d/measure.ts';
import type { Spec } from '../scripts/make3d/measure.ts';
import type { Mover, Plan, V3 } from '../scripts/make3d/layout.ts';

const tmp = mkdtempSync(join(tmpdir(), 'kiln-scene3d-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const words = ['practice', 'fresh'].flatMap((f) => (JSON.parse(readFileSync(new URL(`../bench/compare3d/${f}.json`, import.meta.url), 'utf8')) as { words: { id: string; spec: Spec }[] }).words);
const given = (id: string): Spec => words.find((w) => w.id === id)!.spec;
/** A red part on a white one. */
const pair = (width: number, height: number, depth: number, move: object, count = 1): Spec => ({ name: 'pair', size: { width, height, depth }, parts: [{ role: 'base', count: 1, color: 'white' }, { role: 'arm', count, color: 'red', move, place: [{ word: 'above', of: 'base' }] }] } as Spec);
const CASES: Record<string, Spec> = {
  'turn x': given('f09'), 'turn y': given('p2-1'), 'turn z with': given('f20'),
  'slide x together': given('f04'), 'slide y': given('f05'), 'slide z': given('p2-2'),
  'spin x': given('f10'), 'spin y together': given('f24'), 'spin z': given('p2-3'),
  'two kinds of parts': given('f14'), 'nothing moves': given('p1-2'),
  'tiny, almost all the way round': pair(0.15, 0.1, 0.05, { kind: 'turn', axis: 'y', amount: 350 }),
  'flat, one degree': pair(3, 0.1, 3, { kind: 'turn', axis: 'x', amount: 1 }),
  'deep, out to the side': pair(1, 2, 25, { kind: 'slide', axis: 'x', amount: 5 }),
  'large': pair(40, 12, 30, { kind: 'spin', axis: 'z' }),
};
let made = 0;
function folder(spec: Spec): { dir: string; plan: Plan; file: string; text: string } {
  const dir = join(tmp, String(made++)), { plan, faults } = planOf(JSON.stringify(spec));
  assert.ok(plan, JSON.stringify(faults));
  writeObject(plan, dir);
  writeScene(plan, dir);
  const file = join(dir, 'scene.kiln');
  return { dir, plan, file, text: readFileSync(file, 'utf8') };
}
const ran = async (f: { text: string; file: string }, input: string, ticks: number, each?: (w: any) => void): Promise<ReturnType<typeof run>> => run(f.text, { input, ticks, file: f.file, mods: await loadMods(f.text, f.file), each });

/** Where the middle of a mover ends in the object's own axes, as the plan says. */
function planned(m: Mover, c: V3): number[] {
  const a = 'xyz'.indexOf(m.axis), out = [...c];
  if (m.kind === 'slide') { out[a] += m.sign * m.amount; return out; }
  const u = (a + 1) % 3, v = (a + 2) % 3, t = (m.sign * (m.kind === 'spin' ? SPIN : m.amount) * Math.PI) / 180, p = c[u] - m.pivot[u], q = c[v] - m.pivot[v];
  out[u] = m.pivot[u] + p * Math.cos(t) - q * Math.sin(t); out[v] = m.pivot[v] + p * Math.sin(t) + q * Math.cos(t);
  return out;
}

for (const [name, spec] of Object.entries(CASES)) test(`scene: ${name}`, { timeout: 60_000 }, async () => {
  const f = folder(spec), r = await measureScene(f.dir, spec);
  assert.deepEqual(r.checks.filter((c) => !c.ok), []);
  assert.deepEqual(r.notes, []);
  for (const g of [...sceneOf(f.plan).keys()].filter((k) => !k.endsWith('.ts'))) {
    const said = (await command('check', { file: join(f.dir, g) })).text.split('\n').filter((l) => /^[EW] K(?!375|379)/.test(l));
    assert.deepEqual(said, [], g);
  }
  // The fastest way there is, straight through the object: the parts are done by the tick it arrives, and
  // stand where the plan has them (the scene's y goes down, the object's goes up).
  let at = -1, moving = -1;
  const w = (await ran(f, '0 right down', 1800, (world) => {
    world.drop(world.ids.get('object_block'), 'solid');
    if (at < 0 && world.events.some((e: { name: string }) => e.name === 'win')) { at = world.tick; moving = world.get(world.ids.get('view'), 'stage').t; }
  })).world;
  assert.ok(at > 0, 'the goal is reached');
  assert.equal(moving, TICKS, `at tick ${at}`);
  const most = Math.max(...f.plan.hi.map((h, a) => h - f.plan.lo[a]));
  f.plan.movers.forEach((m, i) => {
    const id = w.ids.get(`object_moving_${i + 1}`)!, p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
    const got = [(p.x as number) + (b.w as number) / 2, -(p.y as number) - (b.h as number) / 2, (p.z as number) + (b.d as number) / 2].map((x) => x / ONE);
    const mine = f.plan.pieces.filter((x) => x.mover === i), c = [0, 1, 2].map((a) => (Math.min(...mine.map((x) => x.lo[a])) + Math.max(...mine.map((x) => x.hi[a]))) / 2) as V3;
    planned(m, c).forEach((x, a) => assert.ok(Math.abs(x - got[a]) < 0.001 * most + 1e-3, `${name} ${i}: ${got} not ${planned(m, c)}`));
    if (m.kind === 'slide') return;
    // And it is turned that way itself: a point beside the axis goes where the plan turns it.
    const q = [0, 0, 0, ONE], k = 'xyz'.indexOf(m.axis), u = (k + 1) % 3, v = (k + 2) % 3, e = [0, 0, 0], t = (m.sign * (m.kind === 'spin' ? SPIN : m.amount) * Math.PI) / 180;
    turnOf(w, id, q);
    e[u] = u === 1 ? -ONE : ONE;
    const g = turnVec(q, e, [0, 0, 0]).map((x, a) => (a === 1 ? -x : x) / ONE);
    assert.ok(Math.abs(g[u] - Math.cos(t)) < 1e-3 && Math.abs(g[v] - Math.sin(t)) < 1e-3, `${name} ${i}: turned to ${g}`);
  });
});

test('the same spec gives the same bytes, and the same input the same state', async () => {
  const spec = given('f14'), [a, b] = [0, 1].map(() => sceneOf(planOf(JSON.stringify(spec)).plan!));
  assert.deepEqual([...a.keys()], [...b.keys()]);
  for (const [k, v] of a) { assert.deepEqual(v, b.get(k), k); assert.match(k, /^[a-z0-9_.]+$/); }
  // Nothing in the script gives another number on another machine.
  assert.doesNotMatch(String(a.get('stage.ts')), /Math\.(?!trunc|floor)|Date|random/);
  const f = folder(spec), g = folder(spec), input = '0 right down\n80 right up\n80 down down\n130 down up\n130 right down\n';
  assert.equal((await ran(f, input, 600)).hash, (await ran(g, input, 600)).hash);
});

test('the command tells what is wrong, and tells it apart from what it had no time for', async () => {
  const spec = given('p2-1'), f = folder(spec), file = join(tmp, 'gate.json'), said: string[] = [], log = console.log;
  writeFileSync(file, JSON.stringify(spec));
  console.log = (s: string) => void said.push(s);
  try {
    assert.equal(await check(file, f.dir, 60_000), 0);
    assert.ok([1, 3, 4, 5].every((i) => said.some((l) => l.startsWith(`ok item${i} `))), said.join('\n'));
    said.length = 0;
    assert.equal(await check(file, f.dir, 20), 0);
    assert.match(said.at(-1)!, /^W check stopped for lack of time: item1 /);
    said.length = 0;
    writeFileSync(f.file, f.text.replace('turn=90', 'turn=60'));
    assert.equal(await check(file, f.dir, 60_000), 1);
    assert.match(said.join('\n'), /^E item5 move .*turns 60 degrees/m);
  } finally { console.log = log; }
});
