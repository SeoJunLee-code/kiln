// node --test lab/sentence-make/make.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { make, prove, unreadLines } from './make.ts';
import { PRACTICE } from './practice.ts';
import { counted } from './read.ts';
import type { Table } from './table.ts';

const shape = (t: Table): string[] => t.rules.map((r) => `${r.when.join(' ')}${r.if ? ` if ${r.if.join(' ')}` : ''} > ${r.do.map((d) => d.join(' ')).sort().join(', ')}`).sort();
test('the practice sentences come to a game that is won and lost, and replays to the same hash', () => {
  for (const p of PRACTICE) { const m = make(p.text); assert.ok(m.game, p.text); const { proof } = prove(m.table); assert.ok(proof.win && proof.lose && proof.replayed, p.text); }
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
