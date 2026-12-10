// The columnar store (src/store.ts): a table answers as the Map<id, object> it replaced did, and what
// it hands out behaves as the object did, so scripts and older code see no difference.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseScene, serialize } from '../src/scene.ts';
import { cloneWorld } from '../src/solve.ts';
import { find, hash, step } from '../src/sim.ts';
import { Table, plain } from '../src/store.ts';
import { World } from '../src/world.ts';

test('store: a table answers as a Map, in the order ids came, with gaps closed as entities go', () => {
  const t = new Table('pos');
  for (let id = 0; id < 40; id++) t.set(id, { x: id, y: 2 * id, z: 0 });
  for (let id = 0; id < 40; id += 2) assert.ok(t.delete(id));
  assert.ok(!t.delete(0), 'a second delete says it had none');
  t.set(4, { x: 99, y: 0, z: 0 });
  assert.equal(t.size, 21);
  assert.deepEqual([...t.keys()].slice(0, 3), [1, 3, 5]);
  assert.equal([...t.keys()].at(-1), 4, 'one that comes again comes last, as in a Map');
  assert.deepEqual(t.plain(7), { x: 7, y: 14, z: 0 });
  assert.equal(t.get(7)!.y, 14);
  assert.equal(t.get(8), undefined);
  assert.ok(t.has(39) && !t.has(38) && !t.has(1000) && !t.has(-1));
  let sum = 0;
  t.forEach((v, id) => { sum += id; assert.equal(v.x, id === 4 ? 99 : id); });
  assert.equal(sum, [...t.keys()].reduce((a, b) => a + b, 0));
});

test('store: a view is the component: the same object every time, written through, read by JSON and for...in; a copy is w.read', () => {
  const w = parseScene('entity a\n  pos 1 2\n  vel 3 0\n').world;
  const p = w.get(0, 'pos')!;
  assert.equal(w.get(0, 'pos'), p);
  p.x = 5 << 16;
  assert.equal(w.comps.get('pos')!.cols[0][0], 5 << 16, 'a write goes to the column');
  // Its fields are on its class (a view costs ~13 ns to make): a spread copies none of them, w.read does.
  assert.deepEqual({ ...p }, {});
  assert.deepEqual(w.read(0, 'pos'), { x: 5 << 16, y: 2 << 16, z: 0 });
  const keys: string[] = [];
  for (const k in p) keys.push(k);
  assert.deepEqual(keys, ['x', 'y', 'z']);
  assert.ok('x' in p);
  assert.equal(JSON.stringify(p), `{"x":${5 << 16},"y":${2 << 16},"z":0}`);
  assert.deepEqual(plain(p), { x: 5 << 16, y: 2 << 16, z: 0 });
  // add with the view itself changes nothing; with another object it copies its fields.
  const v = w.version;
  assert.equal(w.add(0, 'pos', p), p);
  assert.equal(w.version, v);
  const q = w.add(0, 'pos', { x: 1, y: 1, z: 1 });
  assert.equal(q, p, 'the same entity keeps the same view');
  assert.equal(p.x, 1);
});

test('store: a component taken away keeps what it held; numbers that do not fit and other values keep their kind', () => {
  const w = new World();
  const id = w.spawn('a');
  const p = w.add(id, 'pos', { x: 7, y: 8, z: 9 });
  w.drop(id, 'pos');
  assert.equal(w.get(id, 'pos'), undefined);
  assert.deepEqual(plain(p), { x: 7, y: 8, z: 9 }, 'the old object still reads what it held');
  p.x = 1;
  assert.equal(w.get(id, 'pos'), undefined, 'and writing to it changes nothing in the world');
  const t = w.add(id, 'tally', { event: 'e', n: 0, by: 1, hit: 0, then: '' });
  t.n = 2 ** 40;
  assert.equal(t.n, 2 ** 40, 'beyond int32: kept exactly');
  t.n = 0.5;
  assert.equal(t.n, 0.5);
  t.by = 'x' as never;
  assert.equal(t.by, 'x', 'not a number: kept as it is');
  const c = w.add(id, 'mine', { a: 1, b: 'two' });
  assert.deepEqual(plain(c), { a: 1, b: 'two' }, 'a component no one declared');
  c.extra = 3;
  const copy = cloneWorld(w);
  assert.equal(copy.get(id, 'mine')!.extra, 3, 'a field a script added is copied with the world');
});

test('store: a copied world is independent, and stepping both gives the same hash', () => {
  const text = 'world hz=60 gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\nentity b\n  pos 2 0\n  box 1 1\n  vel 3 0\n  body\n  friction 1\n';
  const a = parseScene(text).world, b = cloneWorld(a);
  b.get(1, 'pos')!.x = 0;
  assert.notEqual(a.get(1, 'pos')!.x, 0);
  const c = cloneWorld(a);
  for (let i = 0; i < 90; i++) { step(a); step(c); }
  assert.equal(hash(a), hash(c));
  assert.equal(serialize(parseScene(serialize(a)).world), serialize(a));
});

test('store: an answer kept by find holds while other tables change, and is made again when its own do', () => {
  const w = parseScene('entity a\n  pos 0 0\n  vel 1 0\nentity b\n  pos 0 0\nentity c\n  pos 0 0\n  vel 1 0\n').world;
  const q = { comps: ['pos', 'vel'], out: [], version: 0, cols: [], t: [], r: [], tv: [], ct: [], cv: [], stamp: -1, av: [] } as Parameters<typeof find>[1];
  assert.deepEqual([...find(w, q)], [0, 2]);
  const kept = find(w, q);
  w.add(w.spawn('d'), 'sprite', { glyph: 'x', color: 'white', image: '', mesh: '' });
  assert.equal(find(w, q), kept);
  w.comps.get('vel')!.delete(0);
  assert.deepEqual([...find(w, q)], [2], 'a table written to directly is seen too');
});

test('store: preflight says when a script spreads or lists a component as if it were a plain object (K136)', async () => {
  const { preflight } = await import('../src/preflight.ts');
  const text = [
    "export default (k) => k.system((w) => {",
    "  const p = w.get(0, 'pos');",
    "  const a = { ...w.get(0, 'vel') };",
    "  const b = Object.keys(p);",
    "  Object.assign(w.get(0, 'vel'), { x: 1 });",
    "  const c = w.read(0, 'pos');",
    "});",
  ].join('\n');
  const found = preflight([{ file: 'g.ts', text }]).filter((f) => f.code === 'K136').map((f) => f.line);
  assert.deepEqual(found, [3, 4]);
});

test('store: restored from a save into the same world, a walker goes on as it would have (find reads the new tables)', async () => {
  const { restore, save } = await import('../src/net.ts');
  await import('../src/nav.ts');
  // A hunter steers by find's kept views of nav, pos, vel and box; restore gives the world other tables
  // with the same counts of changes, and those views must be read again (found by tests/corpus.test.ts).
  const text = 'world hz=60\nentity map\n  pos 0 0\n  tiles\n    #######\n    #.....#\n    #.###.#\n    #.....#\n    #######\n'
    + 'entity hero\n  pos 5.1 3.1\n  box 0.8 0.8\n  vel\n  pace x 1.1 5.1 2\nentity hound\n  pos 1.1 1.1\n  box 0.8 0.8\n  vel\n  nav hero 1.5\n';
  // One world at a time: find also reads again for a world other than the one it last answered.
  const a = parseScene(text).world, seen: string[] = [];
  for (let t = 0; t < 200; t++) { step(a); seen.push(hash(a)); }
  const b = parseScene(text).world;
  for (let t = 0; t < 30; t++) step(b);
  restore(b, save(b));
  for (let t = 30; t < 200; t++) { step(b); assert.equal(hash(b), seen[t], `tick ${b.tick}`); }
});
