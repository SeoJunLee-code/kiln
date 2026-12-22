// What `done` tells that is wrong whatever was asked for (src/proof/plain.ts, src/proof/keys.ts): each rule on a small game that breaks it, and on the same game mended.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { told } from '../src/proof/told.ts';

const memory = mkdtempSync(join(tmpdir(), 'kiln-plain-memory-'));
process.env.KILN_PROMISES = memory;
after(() => rmSync(memory, { recursive: true, force: true }));
/** All of it is looked at, however slow the machine. */
async function says(files: Record<string, string>): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-plain-test-'));
  try { for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); return (await told(dir, 600_000)).join('\n'); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const HEAD = 'use ./game.ts\nworld hz=60 gravity=0,0 seed=1\n\n';
/** A box that goes right by R, counted on the screen by `text(n)`. */
const counted = (text: string): Record<string, string> => ({
  'main.kiln': `${HEAD}entity count\n  pin top\n  label 0\nentity box\n  pos 0 0\n  box 1 1\n  n\n\nexpect at 1 box.n.n == 0\nexpect at 20 box.n.n == 1\n`,
  'main.input': '5 right down\n7 right up\n',
  'game.ts': `export default (k) => {
  k.component('n', 'how often', ['n', 'was'].map((name) => ({ name, type: 'int', def: 0 })));
  k.system((w) => {
    const b = w.ids.get('box'), n = w.get(b, 'n'), on = +w.on('right');
    if (on && !n.was) { n.n++; w.get(b, 'pos').x += 65536; }
    n.was = on;
    w.get(w.ids.get('count'), 'label').text = ${text};
  });
};
`,
});

test('a text nobody meant to write is told', async () => {
  assert.match(await says(counted("`Boxes: ${n.n ? undefined : 0}`")), /^wrong whatever was asked for: .*main\.kiln: 'count' reads "Boxes: undefined" at tick \d+/m);
  assert.doesNotMatch(await says(counted('`Boxes: ${n.n}`')), /wrong whatever/);
});

test('a count past its own end is told, and one that ends there is not', async () => {
  assert.match(await says(counted('`${n.n * 4}/3`')), /^wrong whatever was asked for: .*'count' reads "4\/3" at tick \d+, more than there are/m);
  assert.doesNotMatch(await says(counted('`${Math.min(n.n, 3)}/3`')), /wrong whatever/);
});

test('a script that throws when it is played on is told', async () => {
  assert.match(await says(counted("`${n.n > 1 ? null.x : n.n}`")), /^wrong whatever was asked for: .*main\.kiln: played on, it stops at tick \d+: /m);
});

/** A title, a run that ends by itself, and an end screen that leads back, or does not. */
const round = (o: { back: boolean; fresh: boolean }): Record<string, string> => ({
  'kiln.json': '{"start":"run.kiln"}',
  'run.kiln': `${HEAD}entity game\n  run\n  keep run\nentity box\n  pos 0 0\n  box 1 1\n  when end load:over.kiln\nentity count\n  pin top\n  label {game.run.n}\n\nexpect at 1 game.run.n == 0\nexpect event end by 60\n`,
  'run.input': '5 right down\n7 right up\n15 right down\n17 right up\n25 right down\n27 right up\n',
  'over.kiln': `${HEAD}entity game\n  run\n  keep run\nentity over\n  pin center\n  label Over\n${o.back ? 'entity again\n  pin center 0 2\n  box 4 1\n  label Again\n  button again load:run.kiln key=enter\n' : ''}\nexpect at 1 over.label.text == Over\n`,
  ...(o.back ? { 'over.input': '5 enter down\n7 enter up\n' } : {}),
  'game.ts': `export default (k) => {
  k.component('run', 'a run', ['n', 'was'].map((name) => ({ name, type: 'int', def: 0 })));
  k.system((w) => {
    if (!w.ids.has('box')) return;
    const g = w.get(w.ids.get('game'), 'run'), on = +w.on('right');
    ${o.fresh ? 'if (w.tick === 0) g.n = 0;' : ''}
    if (on && !g.was) { g.n++; w.emit('step', w.ids.get('box')); w.get(w.ids.get('box'), 'pos').x += 65536; if (g.n === 3) w.emit('end', w.ids.get('box')); }
    g.was = on;
  });
};
`,
});

test('a second game that goes otherwise with the same keys is told', async () => {
  const no = await says(round({ back: true, fresh: false }));
  assert.match(no, /^played again or on: .*the second game of run > over > run goes otherwise with the same keys: first it opens over\.kiln, then nothing opens/m);
  assert.doesNotMatch(await says(round({ back: true, fresh: true })), /goes otherwise/);
});

test('an end screen that nothing leads out of is told, and one with a way back is not, nor a scrap that nothing opens', async () => {
  assert.match(await says(round({ back: false, fresh: true })), /^played again or on: .*over\.kiln: at tick \d+ nothing moves, and no key and no button does anything any more \("Over"\): nothing leads out of there/m);
  assert.doesNotMatch(await says({ ...round({ back: true, fresh: true }), 'scrap.kiln': 'entity x\n  pos 0 0\nexpect at 1 x.pos.x == 0\n' }), /nothing leads out/);
});

test('a key that a text names and that does nothing is told', async () => {
  const keyed = (k: string): Record<string, string> => { const g = counted('`${n.n}`'); return { ...g, 'main.kiln': g['main.kiln'].replace('entity box', `entity help\n  pin bottom\n  label ${k}\nentity box`) }; };
  assert.match(await says(keyed('Right:_go,_M:_map')), /^wrong whatever was asked for: main\.kiln says "Right: go, M: map", and M does nothing/m);
  assert.doesNotMatch(await says(keyed('Right:_go')), /does nothing/);
});

test('what goes on in a pause is told', async () => {
  const swung = (by: string): Record<string, string> => ({
    'main.kiln': `${HEAD}entity menu\n  pin top\n  box 1 1\n  button stop pause key=p\nentity box\n  pos 0 0\n  box 1 1\n  c\n\nexpect at 60 box.pos.x > 1\n`,
    'main.input': '5 a down\n7 a up\n',
    'game.ts': `export default (k) => {\n  k.component('c', 'a clock', [{ name: 't', type: 'int', def: 0 }]);\n  k.system((w) => { const b = w.ids.get('box'); w.get(b, 'c').t++; w.get(b, 'pos').x = Math.trunc((${by}) * 65536 / 10); });\n};\n`,
  });
  assert.match(await says(swung('w.tick')), /^wrong whatever was asked for: main\.kiln: paused with 'p' at tick \d+ for \d+ ticks, 'box' goes on .* away from where it stood/m);
  assert.doesNotMatch(await says(swung("w.get(b, 'c').t")), /paused with/);
});
