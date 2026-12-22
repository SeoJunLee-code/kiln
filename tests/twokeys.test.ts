// Keys a person holds in the browser, and what the game is given: two players on one keyboard, two keys for one way,
// Shift, and a keyboard set to letters that are not Latin. The page (web/player.ts) and its model (src/prove.ts) agree.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { Game, Player } from '../src/prove.ts';
import { run } from '../src/run.ts';

const skip = findChrome() ? false : 'no Chrome or Chromium found';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { await browser?.close(); });

const ONE = 65536;
/** Two paddles moved by a script: `one` by the names P gives, `two` by the arrows. */
const DUEL = (p: string): string => `const P = ${p}, Q = { up: 'up', down: 'down', left: 'left', right: 'right' };
export default (k) => { k.system((w) => {
  for (const [name, by] of [['one', P], ['two', Q]]) {
    const at = w.get(w.ids.get(name), 'pos');
    at.x += (+w.on(by.right) - +w.on(by.left)) * 6554;
    at.y += (+w.on(by.down) - +w.on(by.up)) * 6554;
  }
}); };\n`;
const TWO = 'world hz=60\nuse ./duel.ts\nentity one\n  pos -4 0\n  box 1 1\n  sprite\nentity two\n  pos 4 0\n  box 1 1\n  sprite\n';

type Act = [key: string, down: boolean, code?: string, shift?: boolean];
/** The same keys at the same ticks on the page and on its model: the input each recorded, and how far each entity moved from its place. */
async function both(files: Record<string, string>, turns: [number, Act[]][], end: number, names: string[]): Promise<{ log: string; moved: Record<string, number[]> }> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-keys-')), main = Object.keys(files)[0], file = join(dir, main);
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  const player = await openPlayer(file, { browser });
  try {
    const at = `(${String((n: string[], ONE: number) => { const w = (globalThis as any).kiln.world; return n.map((e) => { const p = w.get(w.ids.get(e), 'pos'); return [p.x / ONE, p.y / ONE]; }); })})(${JSON.stringify(names)}, ${ONE})`;
    const r = await player.page.eval<{ log: string; from: number[][]; to: number[][]; hash: string }>(`(() => {
      const from = ${at};
      for (const [t, acts] of ${JSON.stringify(turns)}) { kiln.runTo(t); for (const [key, down, code = '', shiftKey = false] of acts) dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key, code, shiftKey })); }
      kiln.runTo(${end});
      return { log: kiln.inputLog(), from, to: ${at}, hash: kiln.hash() };
    })()`);
    const p = Player.open(await Game.open(dir));
    for (const [t, acts] of turns) { while (p.world.tick < t) p.frame(); for (const [key, down, code] of acts) { if (down) p.keyDown(key, code); else p.keyUp(key, code); } }
    while (p.world.tick < end) p.frame();
    assert.equal(p.evidence().segments.at(-1)!.input.trimEnd(), r.log, 'the model of the page presses something else');
    assert.equal(p.evidence().segments.at(-1)!.hash, r.hash);
    return { log: r.log, moved: Object.fromEntries(names.map((n, i) => [n, r.to[i].map((v, k) => Math.round((v - r.from[i][k]) * 10) / 10)])) };
  } finally { await player.close(); }
}
const hold = (key: string, code: string, from = 2, to = 12): [number, Act[]][] => [[from, [[key, true, code]]], [to, [[key, false, code]]]];

test('browser: two on one keyboard: W and S move the one who asks for them, not the one on the arrows', { skip }, async () => {
  const files = { 'duel.kiln': TWO, 'duel.ts': DUEL("{ up: 'w', down: 's', left: 'j', right: 'l' }") };
  assert.deepEqual((await both(files, hold('w', 'KeyW'), 20, ['one', 'two'])).moved, { one: [0, -1], two: [0, 0] });
  assert.deepEqual((await both(files, hold('ArrowUp', 'ArrowUp'), 20, ['one', 'two'])).moved, { one: [0, 0], two: [0, -1] });
});

test('browser: W A S D for one and the arrows for the other: A is the first one\'s, Space is only itself once asked for', { skip }, async () => {
  const files = { 'duel.kiln': TWO, 'duel.ts': DUEL("{ up: 'w', down: 's', left: 'a', right: 'd' }").replace('k.system((w) => {', "k.system((w) => { if (w.on('space')) w.emit('shot');") };
  const turns = [...hold('a', 'KeyA'), ...hold('s', 'KeyS', 14, 34), ...hold(' ', 'Space', 40, 50), ...hold('ArrowRight', 'ArrowRight', 52, 62)];
  const { moved, log } = await both(files, turns, 70, ['one', 'two']);
  assert.deepEqual(moved, { one: [-1, 2], two: [1, 0] });
  assert.equal(log, '2 a down\n12 a up\n14 s down\n34 s up\n40 space down\n50 space up\n52 right down\n62 right up');
});

const WALK = 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 6\n  sprite\n';
test('browser: a game that asks for no letter walks by W A S D as before, one that saves with S by the other three', { skip }, async () => {
  const walk = await both({ 'w.kiln': WALK }, [...hold('d', 'KeyD'), ...hold('s', 'KeyS', 14, 24)], 30, ['hero']);
  assert.equal(walk.log, '2 right down\n2 d down\n12 right up\n12 d up\n14 down down\n14 s down\n24 down up\n24 s up');
  assert.deepEqual(walk.moved, { hero: [1, 1] });
  const save = await both({ 'w.kiln': `${WALK}  button saved key=s\n` }, [...hold('a', 'KeyA'), ...hold('s', 'KeyS', 14, 24)], 30, ['hero']);
  assert.deepEqual(save.moved, { hero: [-1, 0] });
});

test('browser: two keys of one way: letting one go leaves the other held', { skip }, async () => {
  const r = await both({ 'w.kiln': WALK }, [[2, [['ArrowRight', true, 'ArrowRight']]], [6, [['d', true, 'KeyD']]], [10, [['d', false, 'KeyD']]], [22, [['ArrowRight', false, 'ArrowRight']]]], 30, ['hero']);
  assert.deepEqual(r.moved, { hero: [2, 0] });
});

const ASKS = (...keys: string[]): string => `export default (k) => { k.system((w) => { const at = w.get(w.ids.get('hero'), 'pos'); ${keys.map((x) => `if (w.on('${x}')) at.y += 6554;`).join(' ')} }); };\n`;
test('browser: a key is known by its place when its character says nothing (Hangul, Shift and a digit), and is let go whatever Shift did', { skip }, async () => {
  const files = { 'w.kiln': `use ./w.ts\n${WALK}`.replace(/^(use.*\n)(world.*\n)/, '$2$1'), 'w.ts': ASKS('1', 'comma', 'e') };
  const hangul = await both(files, [[2, [['ㅇ', true, 'KeyD']]], [12, [['ㅇ', false, 'KeyD']]], [14, [['ㄷ', true, 'KeyE']]], [24, [['ㄷ', false, 'KeyE']]]], 30, ['hero']);
  assert.deepEqual(hangul.moved, { hero: [1, 1] });
  // 1 and the comma held, then Shift: they come up as ! and <. The page of `play` steps by the comma, but not in a game that asks for it.
  const shift = await both(files, [[2, [['1', true, 'Digit1'], ['Shift', true, 'ShiftLeft']]], [12, [['!', false, 'Digit1'], ['Shift', false, 'ShiftLeft']]], [14, [[',', true, 'Comma'], ['Shift', true, 'ShiftLeft']]], [24, [['<', false, 'Comma'], ['Shift', false, 'ShiftLeft']]]], 40, ['hero']);
  assert.deepEqual(shift.moved, { hero: [0, 2] });
  const with_ = await both(files, [[2, [['Shift', true, 'ShiftLeft'], ['!', true, 'Digit1']]], [12, [['!', false, 'Digit1'], ['Shift', false, 'ShiftLeft']]]], 40, ['hero']);
  assert.deepEqual(with_.moved, { hero: [0, 1] });
});

test('browser: a key held since the scene before goes on in this one, as src/prove.ts has it', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-held-')), file = join(dir, 'w.kiln');
  writeFileSync(file, WALK);
  const player = await openPlayer(file, { browser });
  try {
    // A new page hears of it by its repeats only; those after the first change nothing.
    assert.equal(await player.page.eval<string>(`(() => {
      const key = (type, repeat) => dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', repeat }));
      kiln.runTo(3); key('keydown', true); kiln.runTo(5); key('keydown', true); kiln.runTo(9); key('keyup', false); kiln.runTo(12);
      return kiln.inputLog();
    })()`), '3 right down\n9 right up');
  } finally { await player.close(); }
});

for (const [what, end] of [['the window loses the focus', "dispatchEvent(new Event('blur'))"], ['Cmd comes up', "key('keyup', 'Meta', 'MetaLeft')"]]) test(`browser: keys held when ${what} are let go: their own letting go never comes`, { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-blur-')), file = join(dir, 'w.kiln');
  writeFileSync(file, WALK);
  const player = await openPlayer(file, { browser });
  try {
    const r = await player.page.eval<{ log: string; held: string[]; hash: string }>(`(() => {
      const key = (type, key, code) => dispatchEvent(new KeyboardEvent(type, { key, code }));
      kiln.runTo(2); key('keydown', 'd', 'KeyD'); kiln.runTo(6); ${end};
      kiln.runTo(10); key('keydown', 'ArrowRight', 'ArrowRight'); kiln.runTo(14); key('keyup', 'ArrowRight', 'ArrowRight');
      kiln.runTo(20);
      return { log: kiln.inputLog(), held: [...kiln.world.pressed], hash: kiln.hash() };
    })()`);
    // Before, the D left behind held the way right for ever, whatever the arrow did.
    assert.equal(r.log, '2 right down\n2 d down\n6 right up\n6 d up\n10 right down\n14 right up');
    assert.deepEqual(r.held, []);
    assert.equal(run(WALK, { input: `${r.log}\n`, ticks: 20 }).hash, r.hash);
  } finally { await player.close(); }
});
