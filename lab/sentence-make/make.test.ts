// node --test lab/sentence-make/make.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerGiven } from './answer.ts';
import type { Given } from './given.ts';
import { make, prove, unreadLines } from './make.ts';
import { PRACTICE } from './practice.ts';
import { counted } from './read.ts';
import type { Table } from './table.ts';

const shape = (t: Table): string[] => t.rules.map((r) => `${r.when.join(' ')}${r.if ? ` if ${r.if.join(' ')}` : ''} > ${r.do.map((d) => d.join(' ')).sort().join(', ')}`).sort();
test('the practice sentences come to a game that is won and lost, and replays to the same hash', () => {
  for (const p of PRACTICE) { const m = make(p.text); assert.ok(m.game, p.text); const { proof } = prove(m.table); assert.ok(proof.win && proof.lose && proof.replayed && Object.values(proof.rules).every(Boolean), p.text); }
});
test('the same sentence gives the same game, byte for byte', () => {
  for (const p of PRACTICE) assert.equal(make(p.text).game!.scene, make(p.text).game!.scene);
});
test('one word changed changes the rules', () => {
  const pairs = [['위에서 내려오는 운석을 쏘는 우주선', '위에서 내려오는 운석을 피하는 우주선'], ['Eat the mushrooms.', 'Avoid the mushrooms.'], ['Dodge rocks for 30 seconds.', 'Dodge rocks for 60 seconds.'], ['고양이가 생선을 세 번 놓치면 끝나는 게임', '고양이가 생선을 다섯 번 놓치면 끝나는 게임']];
  for (const [a, b] of pairs) assert.notDeepEqual(shape(make(a).table), shape(make(b).table), a);
});
test('what is no game is refused, and says which words', () => {
  for (const s of ['오늘 저녁에 뭐 먹지', 'The weather is nice today.', 'blue seven quickly table of', '가나다라 마바사 아자차카', '!!!', '']) { const m = make(s); assert.equal(m.game, undefined, s); assert.equal(unreadLines(m.table).length, counted(s).length, s); }
});

const SLOTH = 'a sloth climbs a tall tree eating leaves but has to hang perfectly still whenever the jaguar looks';
/** The jaguar looks one second of every three; who moves then has lost. */
const LOOKS = `export default (k) => {
  k.component('eyes', 'does it look', [{ name: 'on', type: 'int', def: 0 }, { name: 'y', type: 'fx', def: 0 }]);
  k.system((w) => {
    const F = w.get(w.ids.get('game'), 'arena'), j = w.ids.get('jaguar'), me = w.ids.get('sloth');
    if (F.end) return;
    if (!w.has(j, 'eyes')) w.add(j, 'eyes', { on: 0, y: w.get(me, 'pos').y });
    const e = w.get(j, 'eyes'), p = w.get(me, 'pos');
    e.on = w.tick % 180 >= 120 ? 1 : 0;
    w.get(j, 'sprite').color = e.on ? '#e5484d' : '#46a758';
    if (w.tick % 180 > 130 && p.y !== e.y) { F.end = 2; w.emit('lose', '', ''); }
    e.y = p.y;
  }, 'post');
};`;
const sloth = (more: object): Given => ({
  read: [[0, SLOTH.length]], code: LOOKS, win: '', lose: '125 down down',
  things: [{ id: 'sloth', at: [2, 7], who: 1, move: 'keys-xy' }, { id: 'leaves', at: [34, 40], n: 'many' }, { id: 'jaguar', at: [83, 89], n: 1 }],
  counts: [{ id: 'score', start: 0 }],
  rules: [{ when: ['touch', 'sloth', 'leaves'], do: [['gone', 'leaves'], ['add', 'score', 1]] }, { when: ['after', 10], do: [['win']] }], ...more,
} as Given);
const system = (body: string): string => `export default (k) => { k.system((w) => { ${body} }); };`;

test('what is given is proved before it is taken, and says whose reading it is', async () => {
  const a = await answerGiven(SLOTH, sloth({}));
  assert.ok(a.ok, a.text);
  assert.match(a.text, /^rules ok: 2 of 2 come to by an input, won, lost$/m);
  assert.match(a.text, /^sentence not claimed: \d+ of \d+ words were read by whoever gave them$/m);
});
test('what is wrong with it is said, all at once, and nothing is written', async () => {
  const a = await answerGiven(SLOTH, { rules: [{ when: ['touch', 't9'], do: [['explode', 'x']] }], code: 'export default () => fetch(1)' } as Given);
  assert.ok(!a.ok && !a.dir); assert.match(a.text, /touch takes 2/); assert.match(a.text, /'fetch'/);
  const b = await answerGiven(SLOTH, sloth({ win: '125 down down' }));
  assert.ok(!b.ok && !b.dir); assert.match(b.text, /no input that wins/);
});
test('a rule no input comes to is not shown, and the game is not taken', async () => {
  const a = await answerGiven(SLOTH, sloth({ counts: [{ id: 'score', start: 0 }], rules: [...sloth({}).rules!, { when: ['count', 'score', '>=', 50000], do: [['win']] }] }));
  assert.ok(!a.ok && !a.dir, a.text); assert.match(a.text, /no input comes to r3/);
});
// Refused by its words, or, when the words are put together from pieces, by a thread that has nothing to reach.
const BAD: [string, string][] = [
  ['files', "import { readFileSync } from 'node:fs'; export default () => readFileSync('/etc/passwd');"],
  ['files, later', system("import('node:fs')")],
  ['network', system("fetch('http://127.0.0.1:1')")],
  ['clock', system('w.get(w.ids.get("sloth"), "pos").y = Date.now() | 0;')],
  ['chance', system('w.get(w.ids.get("sloth"), "pos").y = Math.random() * 9 | 0;')],
  ['chance, in pieces', system("const m = Math, r = 'ran' + 'dom'; w.get(w.ids.get('sloth'), 'pos').y = m[r]() * 9 | 0;")],
  ['code from text, in pieces', system("const c = 'constr' + 'uctor'; k.fx[c]('return pro' + 'cess')().exit(3);")],
  ['code from text, async', system("const c = 'constr' + 'uctor'; (async () => 0)[c]('return 1')();")],
  ['a count kept between plays', "let n = 0; export default (k) => { n++; k.system((w) => { w.get(w.ids.get('leaves_1'), 'pos').x = n * 1000; }); };"],
];
for (const [what, code] of BAD) test(`given code gets no ${what}`, async () => { const a = await answerGiven(SLOTH, sloth({ code })); assert.ok(!a.ok && !a.dir, a.text); });
test('a script finds no global that reaches out', async () => {
  // Asked through a function that stands outside strict mode's reach: `this` of a sloppy call is undefined in a module, so by name.
  const names = ['pro' + 'cess', 'fe' + 'tch', 'cry' + 'pto', 'perfor' + 'mance', 'setTime' + 'out', 'WebAssem' + 'bly'];
  const code = `export default (k) => { k.system((w) => { ${names.map((n) => `if (typeof ${n} !== 'undefined') throw new Error('reaches ${n.slice(0, 3)}');`).join(' ')} }); };`;
  const a = await answerGiven(SLOTH, sloth({ code }));
  assert.ok(!a.ok); assert.match(a.text, /is not for a part/); // the words are refused already; the thread itself is held to it by its own check (givenwork.ts `left`)
});
test('a script that never ends is ended, and whoever called goes on meanwhile', async () => {
  let beats = 0; const beat = setInterval(() => beats++, 50);
  const a = await answerGiven(SLOTH, sloth({ code: system('for (;;) {}') }));
  clearInterval(beat);
  assert.ok(!a.ok && !a.dir); assert.match(a.text, /did not end in 5 s/); assert.ok(beats > 60, `${beats} beats in 5 s`);
});
