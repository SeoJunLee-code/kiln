// The counts the two READMEs give are the counts of what they count: the examples, the scoreboard's
// rows by status (as docs/PARITY.md sums them), the built-in components and the Khronos sample models.
// A README changed by hand after a count moved fails here, in English or in Korean.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { registry } from '../src/world.ts';
import '../src/scene.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (f: string): string => readFileSync(root + f, 'utf8');
const en = read('README.md'), ko = read('README.ko.md');
const all = (text: string, re: RegExp): number[] => [...text.matchAll(re)].map((m) => Number(m[1]));
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

test('README: the number of examples', () => {
  const n = readdirSync(root + 'examples').filter((f) => f.endsWith('.kiln')).length;
  const said = [...all(en, /All (\d+) examples/g), ...all(ko, /예제 (\d+)개/g)];
  assert.ok(said.length >= 3, `the counts are missing: ${said.join(', ')}`);
  assert.deepEqual(said, said.map(() => n), `examples/ holds ${n} scenes`);
});

test('README: the scoreboard counts are those docs/PARITY.md gives', () => {
  const m = /Counted on (\d{4}-\d{2}-\d{2}), (\d+) rows:\s+\*\*(\d+) gated in full,\s+(\d+) gated in part,\s+(\d+) works,\s+(\d+) none\*\*/.exec(read('docs/PARITY.md'));
  assert.ok(m, 'the summary sentence of docs/PARITY.md is missing');
  const [, date, rows, full, part, works, none] = m;
  const e = /On (\d{4}-\d{2}-\d{2}) it has (\d+) rows: \*\*(\d+) gated in full, (\d+) gated in part\*\*.*?\*\*(\d+) that work\*\*.*?\*\*(\d+) that are not there\*\*/.exec(en);
  const k = /(\d{4}-\d{2}-\d{2}) 기준 (\d+)행: \*\*전부 게이트 (\d+), 일부 게이트 (\d+)\*\*.*?\*\*검사 없이 되는 것 (\d+)\*\*, \*\*없는 것 (\d+)\*\*/.exec(ko);
  assert.ok(e && k, 'a README lost its scoreboard sentence');
  assert.deepEqual(e.slice(1), [date, rows, full, part, works, none], 'README.md');
  assert.deepEqual(k.slice(1), [date, rows, full, part, works, none], 'README.ko.md');
});

test('README: the number of built-in components', () => {
  const said = [...all(en, /(\d+) built-in components/g), ...all(ko, /내장 구성요소 (\d+)개/g)];
  assert.equal(said.length, 2);
  assert.deepEqual(said, [registry.size, registry.size]);
});

test('README: the number of Khronos sample models tested', () => {
  const n = readdirSync(root + 'tests/gltf-samples').filter((f) => /\.(glb|gltf)$/.test(f)).length;
  const word = /tested on Godot's exports and on (\w+) of Khronos's sample models/.exec(en)?.[1];
  const number = /Khronos 샘플 모델 (\d+)개/.exec(ko)?.[1];
  assert.deepEqual([WORDS.indexOf(word ?? ''), Number(number)], [n, n], `tests/gltf-samples holds ${n} models`);
});
