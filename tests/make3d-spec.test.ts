// scripts/make3d/spec.ts: every good spec is read, and a wrong one names the field to fix.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseSpec } from '../scripts/make3d/spec.ts';

const practice = JSON.parse(readFileSync(new URL('../bench/compare3d/practice.json', import.meta.url), 'utf8'));

type Any = any;
/** A good spec with every field, changed by `edit`. */
const spec = (edit: (s: Any) => void = () => {}): Any => {
  const s: Any = {
    name: 'thing', size: { width: 1, height: 0.8 },
    parts: [
      { role: 'top', count: 1, color: 'red', size: { height: 0.1 }, place: [{ word: 'above', of: 'legs' }] },
      { role: 'legs', count: 4, color: 'blue', size: { thick: 0.05 }, place: [{ word: 'corners', of: 'top' }] },
      { role: 'arm', count: 2, color: 'green', place: [{ word: 'row', along: 'x' }, { word: 'ring', about: 'y' }], move: { kind: 'turn', axis: 'y', amount: 90, together: true } },
      { role: 'knob', count: 1, color: 'black', with: 'arm' },
    ],
  };
  edit(s);
  return s;
};
const fields = (s: unknown): string[] => parseSpec(s).errors.map((e) => e.field);
const first = (edit: (s: Any) => void): string => fields(spec(edit))[0];
const good = (edit: (s: Any) => void): void => assert.deepEqual(parseSpec(spec(edit)).errors, []);

test('make3d spec: every practice spec, its alt and its other name are read as they are', () => {
  for (const w of practice.words) for (const s of [w.spec, w.alt, { ...w.spec, name: w.other }]) assert.deepEqual(parseSpec(s), { spec: s, errors: [] }, w.id);
});

test('make3d spec: every wrong practice spec names the field, first', () => {
  for (const b of practice.bad) {
    const r = parseSpec(b.spec);
    assert.equal(r.spec, undefined);
    assert.ok(b.fields.includes(r.errors[0]?.field), `${b.id}: ${JSON.stringify(r.errors)}`);
    assert.ok(r.errors.every((e) => b.fields.includes(e.field) && e.why && !e.field.includes(' ')), b.id);
  }
});

test('make3d spec: unknown fields at any depth', () => {
  assert.equal(first((s) => { s.colour = 1; }), 'colour');
  assert.equal(first((s) => { s.size.thick = 0.1; }), 'size.thick');
  assert.equal(first((s) => { s.parts[1].size.radius = 0.1; }), 'parts[1].size.radius');
  assert.equal(first((s) => { s.parts[1].place[0].at = [0, 0]; }), 'parts[1].place[0].at');
  assert.equal(first((s) => { s.parts[2].move.speed = 1; }), 'parts[2].move.speed');
  assert.deepEqual(fields(JSON.parse('{"name":"a","size":{},"parts":[{"role":"a","count":1,"color":"red","__proto__":1}]}')), ['parts[0].__proto__']);
});

test('make3d spec: unknown words, colours, axes and kinds', () => {
  assert.equal(first((s) => { s.parts[1].place[0].word = 'under'; }), 'parts[1].place[0].word');
  assert.equal(first((s) => { s.parts[1].color = 'grey'; }), 'parts[1].color');
  assert.equal(first((s) => { s.parts[1].color = 'toString'; }), 'parts[1].color');
  assert.equal(first((s) => { s.parts[2].place[0].along = 'w'; }), 'parts[2].place[0].along');
  assert.equal(first((s) => { s.parts[2].place[1].about = 'Y'; }), 'parts[2].place[1].about');
  assert.equal(first((s) => { s.parts[2].move.axis = 'up'; }), 'parts[2].move.axis');
  assert.deepEqual(fields(spec((s) => { s.parts[2].move.kind = 'flip'; })), ['parts[2].move.kind']);
});

test('make3d spec: missing fields', () => {
  for (const k of ['name', 'size', 'parts']) assert.deepEqual(fields(spec((s) => { delete s[k]; })), [k]);
  for (const k of ['role', 'count', 'color']) assert.deepEqual(fields(spec((s) => { delete s.parts[3][k]; })), [`parts[3].${k}`]);
  assert.equal(first((s) => { delete s.parts[1].place[0].of; }), 'parts[1].place[0].of');
  assert.equal(first((s) => { delete s.parts[1].place[0].word; }), 'parts[1].place[0].word');
  assert.equal(first((s) => { delete s.parts[2].place[0].along; }), 'parts[2].place[0].along');
  assert.equal(first((s) => { delete s.parts[2].place[1].about; }), 'parts[2].place[1].about');
  for (const k of ['kind', 'axis', 'amount']) assert.equal(first((s) => { delete s.parts[2].move[k]; }), `parts[2].move.${k}`);
  assert.equal(first((s) => { s.parts = []; }), 'parts');
});

test('make3d spec: values of the wrong type', () => {
  for (const v of [null, 3, 'x', [], undefined]) assert.deepEqual(fields(v), ['spec']);
  assert.equal(first((s) => { s.name = 3; }), 'name');
  assert.equal(first((s) => { s.size = 1; }), 'size');
  assert.equal(first((s) => { s.size.width = '1'; }), 'size.width');
  assert.equal(first((s) => { s.parts = {}; }), 'parts');
  assert.equal(first((s) => { s.parts[1] = 'legs'; }), 'parts[1]');
  assert.equal(first((s) => { s.parts[1].count = '4'; }), 'parts[1].count');
  assert.equal(first((s) => { s.parts[1].size = null; }), 'parts[1].size');
  assert.equal(first((s) => { s.parts[1].place = { word: 'above', of: 'top' }; }), 'parts[1].place');
  assert.equal(first((s) => { s.parts[1].place[0] = 'above'; }), 'parts[1].place[0]');
  assert.equal(first((s) => { s.parts[2].move = 'turn'; }), 'parts[2].move');
  assert.equal(first((s) => { s.parts[2].move.together = 'yes'; }), 'parts[2].move.together');
  assert.equal(first((s) => { s.parts[3].with = 2; }), 'parts[3].with');
});

test('make3d spec: same role, same colour, a part that is not there, and itself', () => {
  assert.equal(first((s) => { s.parts[3].role = 'top'; }), 'parts[3].role');
  assert.equal(first((s) => { s.parts[3].color = 'red'; }), 'parts[3].color');
  assert.equal(first((s) => { s.parts[1].place[0].of = 'seat'; }), 'parts[1].place[0].of');
  assert.equal(first((s) => { s.parts[1].place[0].of = 'legs'; }), 'parts[1].place[0].of');
  assert.equal(first((s) => { s.parts[3].with = 'wheel'; }), 'parts[3].with');
  assert.equal(first((s) => { s.parts[3].with = 'knob'; }), 'parts[3].with');
});

test('make3d spec: a word takes only its own field', () => {
  assert.equal(first((s) => { s.parts[1].place[0].along = 'x'; }), 'parts[1].place[0].along');
  assert.equal(first((s) => { s.parts[2].place[0].of = 'top'; }), 'parts[2].place[0].of');
  assert.equal(first((s) => { s.parts[2].place[1] = { word: 'ring', along: 'y' }; }), 'parts[2].place[1].along');
  assert.equal(first((s) => { s.parts[2].move.kind = 'spin'; }), 'parts[2].move.amount');
});

test('make3d spec: numbers that cannot be', () => {
  for (const n of [0, -1, 1.5, NaN, Infinity]) assert.equal(first((s) => { s.parts[1].count = n; }), 'parts[1].count');
  for (const n of [0, -0.2, NaN, Infinity]) {
    assert.equal(first((s) => { s.size.height = n; }), 'size.height');
    assert.equal(first((s) => { s.parts[1].size.thick = n; }), 'parts[1].size.thick');
    assert.equal(first((s) => { s.parts[2].move.amount = n; }), 'parts[2].move.amount');
  }
  // Bigger than the whole.
  assert.equal(first((s) => { s.parts[0].size.height = 1.2; }), 'parts[0].size.height');
  assert.equal(first((s) => { s.parts[1].size.thick = 0.9; }), 'parts[1].size.thick');
  assert.equal(first((s) => { s.size.depth = 0.5; s.parts[1].size = { long: 1.2 }; }), 'parts[1].size.long');
  // In a row past the whole.
  assert.equal(first((s) => { s.parts[2].count = 5; s.parts[2].size = { width: 0.25 }; }), 'parts[2].count');
  assert.equal(first((s) => { s.parts[2].count = 5; s.parts[2].size = { thick: 0.25 }; }), 'parts[2].count');
  // A part that is not itself.
  assert.equal(first((s) => { s.parts[0].size = { width: 0.1, thick: 0.3 }; }), 'parts[0].size.thick');
  assert.equal(first((s) => { s.parts[0].size = { width: 0.5, long: 0.3 }; }), 'parts[0].size.long');
  // By a little is still more: the 5% is for measuring, not for the spec.
  assert.equal(first((s) => { s.parts[0].size = { width: 1.02 }; }), 'parts[0].size.width');
  assert.equal(first((s) => { s.parts[2].count = 4; s.parts[2].size = { width: 0.26 }; }), 'parts[2].count');
  // Inside something smaller, whether or not the whole's sides are all given.
  assert.equal(first((s) => { s.parts[3].size = { width: 0.2 }; s.parts[0].size = { width: 0.21 }; s.parts[0].place = [{ word: 'inside', of: 'knob' }]; }), 'parts[0].size.width');
  assert.equal(first((s) => { s.size.depth = 0.5; s.parts[3].size = { width: 0.2 }; s.parts[0].size = { width: 0.9 }; s.parts[0].place = [{ word: 'inside', of: 'knob' }]; }), 'parts[0].size.width');
});

test('make3d spec: what could still be made is not called wrong', () => {
  good(() => {});
  good((s) => { s.size = {}; });
  good((s) => { s.parts[1].size = {}; s.parts[1].place = []; });
  // As big as the whole, or as what it is inside.
  good((s) => { s.parts[0].size = { width: 1, height: 0.8 }; });
  good((s) => { s.parts[3].size = { width: 0.2 }; s.parts[0].size = { width: 0.2 }; s.parts[0].place = [{ word: 'inside', of: 'knob' }]; });
  // Inside several, whose size is that of one of them.
  good((s) => { s.parts[2].size = { width: 0.2 }; s.parts[0].size = { width: 0.4 }; s.parts[0].place = [{ word: 'inside', of: 'arm' }]; });
  // `long` may lie along the side the spec leaves open; `depth` too.
  good((s) => { s.parts[1].size = { long: 3 }; });
  good((s) => { s.parts[1].size = { depth: 3 }; });
  // Thick against one side, long against the others.
  good((s) => { s.parts[1].size = { thick: 0.05, long: 0.9, height: 0.8 }; });
  // A row that just fills the whole, and one along the open side.
  good((s) => { s.parts[2].count = 4; s.parts[2].size = { width: 0.25 }; });
  good((s) => { s.size.width = 0.9; s.parts[2].count = 3; s.parts[2].size = { width: 0.3 }; });
  good((s) => { s.parts[2].count = 40; s.parts[2].size = { depth: 0.25 }; s.parts[2].place[0].along = 'z'; });
  // A row along x says nothing about how tall each one is, and `long` may point across the row.
  good((s) => { s.parts[2].count = 5; s.parts[2].size = { height: 0.8, long: 0.8 }; });
  good((s) => { s.parts[2].move = { kind: 'spin', axis: 'z' }; });
  good((s) => { s.parts[2].move = { kind: 'slide', axis: 'z', amount: 0.3 }; });
  good((s) => { s.name = ''; s.parts[3].role = 'constructor'; });
});

test('make3d spec: all wrong fields are told, the most basic first', () => {
  assert.deepEqual(fields(spec((s) => { s.parts[0].size.height = 2; s.parts[1].place[0].of = 'x'; delete s.parts[2].color; s.parts[3].color = 'teal'; s.parts[3].shape = 'round'; })),
    ['parts[3].shape', 'parts[3].color', 'parts[2].color', 'parts[1].place[0].of', 'parts[0].size.height']);
});
