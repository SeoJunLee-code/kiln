// Three things the reference games of the three-way comparison (bench/versus3) worked around (2026-12-23), each by its smallest scene:
//   - a box in 3D that is not drawn: sprite color=transparent (it was painted black, and round the eye the whole view was);
//   - which sprite is drawn over which in 2D: the rule, and sprite layer=N;
//   - the sine and cosine of an angle in a script, the same integers on every machine: k.sinCos.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build, usedParts } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { ONE, fx } from '../src/fx.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { at, boundsOf, hit, screenOf } from '../src/screen.ts';
import { agree } from './screenpic.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-order-'));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  return dir;
};
const check = async (sprite: string): Promise<string> => (await command('check', { scene: `entity a\n  pos 0 0\n  box 1 1\n  ${sprite}\nexpect at 1 a.pos.x == 0\n` })).text;

// ---- 3D: a box that is not drawn ----

/** The eye is a thing of its own inside the player's box, 0.1 behind its middle, and looks at an orange crate. (Of an eye inside its own box that box is never drawn: tests/screen.test.ts.) */
const FIRST = (player: string): string => `world hz=60
entity player
  pos -0.5 -1.5 -0.5
  box 1 1 1
  ${player}
entity head
  pos 0 -1 0
  eye 0 0 0.1
entity crate
  pos -2 -2 -6
  box 4 2 1
  sprite color=orange
`;
const HIDDEN = ['sprite color=transparent', 'sprite color=#ff000000', 'sprite color=red alpha=0'];

test('paint: in 3D what has no colour, or alpha 0, is not in the list a check reads, and hides nothing', () => {
  const seen = (player: string): [string[], string | undefined] => {
    const w = parseScene(FIRST(player)).world, s = screenOf(w, boundsOf(w), { width: 600, height: 400 });
    return [s.items.map((i) => w.names[i.id]!), hit(s, 300, 200)?.color];
  };
  for (const p of HIDDEN) assert.deepEqual(seen(p), [['crate'], '#ffa500'], p);
  assert.deepEqual(seen('sprite color=red')[0], ['player', 'crate']);
});

test('paint: in 3D what has no colour is not drawn, by either renderer, nor a tile painted so', { skip }, async () => {
  const middle = async (text: string, renderer: 'webgl2' | 'webgpu'): Promise<number[]> => {
    const r = await look(join(folder({ 'a.kiln': text }), 'a.kiln'), { browser, renderer, closePage: true }), p = r.picture, i = ((p.height >> 1) * p.width + (p.width >> 1)) * 4;
    return [...p.rgba.slice(i, i + 3)];
  };
  const orange = ([r, g, b]: number[]): boolean => r > 80 && r > g * 1.2 && g > b * 2;
  for (const renderer of ['webgl2', 'webgpu'] as const) {
    for (const p of HIDDEN) { const c = await middle(FIRST(p), renderer); assert.ok(orange(c), `${renderer} ${p}: ${c}`); }
    assert.ok(!orange(await middle(FIRST('sprite color=blue'), renderer)), 'a box with a colour is drawn as before');
    const wall = (paint: string): string => `${FIRST(HIDDEN[0])}entity wall\n  pos -3 -3 -3\n  tiles size=6 paint=#:${paint}\n    #\n`;
    assert.ok(orange(await middle(wall('transparent'), renderer)), `${renderer}: a tile of no colour`);
    assert.ok(!orange(await middle(wall('blue'), renderer)), `${renderer}: a tile with one`);
  }
});

// ---- 2D: which is over which ----

/** A frog that stands still on a log that moves, and what `more` adds. */
const POND = (frog: string, more = ''): string => `world hz=60
entity frog
  pos 1 1
  box 1 1
  sprite color=#00ff00${frog}
entity log
  pos 0 1
  box 3 1
  vel 0.1
  sprite color=#ff9900
${more}`;
const top = (text: string): string | undefined => { const w = parseScene(text).world, s = screenOf(w, boundsOf(w), { width: 600, height: 400 }), i = at(s, 300, 200); return i && (w.names[i.id] ?? 'tile'); };

test('paint: in 2D solids are under the rest and what has vel is over it, as guide view says; layer=N goes before that', async () => {
  assert.equal(top(POND('')), 'log');
  assert.equal(top(POND(' layer=1')), 'frog');
  assert.equal(top(POND('').replace('#ff9900', '#ff9900 layer=-1')), 'frog');
  // Over by the larger number; a solid too, which nothing else brings over what moves.
  const roof = 'entity roof\n  pos 0 0\n  box 3 3\n  solid\n  sprite color=#888888';
  assert.equal(top(POND(' layer=1', roof)), 'frog');
  assert.equal(top(POND(' layer=1', `${roof} layer=2`)), 'roof');
  // Below 0 it is under the level's tiles; above, over them; and what is pinned is over every layer of the world.
  const map = 'entity map\n  pos 1 1\n  tiles\n    #\n';
  assert.equal(top(`${map}entity a\n  pos 1 1\n  box 1 1\n  sprite color=red layer=-1\n`), 'tile');
  assert.equal(top(`${map}entity a\n  pos 1 1\n  box 1 1\n  sprite color=red layer=1\n`), 'a');
  assert.equal(top(POND(' layer=9', 'entity cover\n  pin center\n  box 3 3\n  sprite color=black\n')), 'cover');
  const pins = (n: number): string => `entity a\n  pin center\n  box 3 3\n  sprite color=black layer=${n}\nentity b\n  pin center\n  box 3 3\n  sprite color=red\n`;
  assert.deepEqual([top(pins(0)), top(pins(1))], ['b', 'a']);
  const said = (await command('guide', { topic: 'view' })).text;
  assert.match(said, /^Drawing order \(2D\): solids, the rest, what has vel/m);
  assert.match((await command('guide', {})).text, /^sprite .*\[layer=0\].*layer \(2D\): 1 over the rest, -1 under/m);
});

test('paint: the picture has the order the list has', { skip }, async () => {
  const roof = 'entity roof\n  pos 2 0\n  box 1 3\n  solid\n  sprite color=#888888 layer=2\nentity sky\n  pos 0 0\n  box 3 3\n  sprite color=#203040 layer=-1\n';
  const a = await agree(folder({ 'a.kiln': POND(' layer=1', roof) }), (p) => p.wait(0.1), browser);
  assert.ok(a.shapes.of >= 3 && a.shapes.ok === a.shapes.of, JSON.stringify(a));
});

test('paint: layer is a part of its own, and at 0 it is not written: a scene without it keeps its hash', () => {
  assert.deepEqual(usedParts('a.kiln', POND(' layer=1')).filter((p) => p === 'layer'), ['layer']);
  assert.deepEqual(usedParts('a.ts', `export default (k) => k.system((w) => { w.get(1, 'sprite').layer = 2; });`).filter((p) => p === 'layer'), ['layer']);
  assert.doesNotMatch(usedParts('a.kiln', POND('')).join(), /layer/);
  assert.doesNotMatch(serialize(parseScene(POND(' layer=0')).world), /layer/);
  assert.match(serialize(parseScene(POND(' layer=1')).world), /layer=1/);
  const js = (text: string): string => { const out = mkdtempSync(join(tmpdir(), 'kiln-order-out-')); return build(join(folder({ 'a.kiln': text }), 'a.kiln'), out).written.filter((f) => /^engine\/.*view2/.test(f)).map((f) => readFileSync(join(out, f), 'utf8')).join(); };
  assert.doesNotMatch(js(POND('')), /\.layer\b/);
  assert.match(js(POND(' layer=1')), /\.layer\b/);
});

test('paint: a field a sprite does not have is an error that names the one meant, not a glyph of that text', async () => {
  for (const z of ['z=2', 'z-index=2', 'zindex=2', 'z_index=2', 'depth=1']) assert.match(await check(`sprite color=red ${z}`), /^E K103 .*on 'sprite' \(hint: layer=N \(2D\): 1 is drawn over/m, z);
  for (const v of ['visible=0', 'hidden=1']) assert.match(await check(`sprite color=red ${v}`), /^E K103 .*\(hint: color=transparent is not drawn\)/m, v);
  assert.match(await check('sprite color=red opacity=50'), /^E K103 .*\(hint: alpha=N/m);
  assert.match(await check('sprite color=red layr=1'), /^E K103 .*did you mean 'layer'/m);
  // What is a glyph, or an address with a question in it, stays one.
  for (const ok of ['sprite =', 'sprite @ red', 'sprite @ white https://a.example/x.png?v=2']) assert.doesNotMatch(await check(ok), /K103/, ok);
});

// ---- Scripts: the way something faces ----

/** First person by the keys, as guide 3d tells it: no table of sines in the script. */
const WALK = `world hz=60
use ./walk.ts
entity player
  pos -0.5 -1.6 -0.5
  box 1 1.6 1
  vel
  sprite color=transparent
entity head
  parent player 0 -0.6 0
  eye 0 0 0.1
entity west
  pos -8 -1 -0.5
  box 1 1 1
  sprite color=blue
expect reach player west by 300
`;
const TURN = `export default (k) => { k.system((w) => {
  const eye = w.get(w.ids.get('head'), 'eye'), v = w.get(w.ids.get('player'), 'vel');
  eye.turn += k.fx(1.5) * ((w.on('left') ? 1 : 0) - (w.on('right') ? 1 : 0));
  const [sin, cos] = k.sinCos(eye.turn), speed = w.on('up') ? k.fx(3) : 0;
  v.x = k.mul(-sin, speed); v.z = k.mul(-cos, speed);
}); };
`;

test('sinCos: a script walks the way the eye looks, to the same hash on every machine', async () => {
  // A quarter turn to the left (60 ticks of 1.5 degrees), then ahead: exactly west.
  const file = join(folder({ 'walk.kiln': WALK, 'walk.ts': TURN }), 'walk.kiln'), input = '1 left down\n61 left up\n70 up down\n';
  const r = await command('test', { file, input });
  assert.equal(r.code, 0, r.text);
  // Pinned: CI holds it on Linux, macOS and Windows. A turn of 30 degrees, where neither is whole.
  const turned = await command('run', { file, input: '1 left down\n21 left up\n30 up down\n', ticks: 200 });
  assert.match(turned.text, /hash=6b46d5d5/, turned.text);
  const { makeApi } = await import('../src/api.ts');
  const k = makeApi({ pre: [], post: [] });
  assert.deepEqual(k.sinCos(k.fx(30)), [32768, 56756]);
  assert.deepEqual(k.sinCos(-fx(90)), [-ONE, 0]);
});

test('sinCos: a built game has it when a script names it, and not else', () => {
  const js = (script: string): string => { const out = mkdtempSync(join(tmpdir(), 'kiln-sin-out-')); return build(join(folder({ 'walk.kiln': WALK, 'walk.ts': script }), 'walk.kiln'), out).written.filter((f) => f.startsWith('engine/')).map((f) => readFileSync(join(out, f), 'utf8')).join('\n'); };
  assert.match(js(TURN), /\bsinCos\b/);
  assert.doesNotMatch(js('export default (k) => { k.system((w) => {}); };\n'), /\bsinCos\b/);
});

test('sinCos: check names it where a script asks Math, or k, for a sine', async () => {
  const says = async (line: string): Promise<string> => (await command('check', { file: join(folder({ 'walk.kiln': WALK, 'walk.ts': `export default (k) => { k.system((w) => {\n${line}\n}); };\n` }), 'walk.kiln') })).text;
  assert.match(await says('const a = Math.floor(Math.sin(1) * k.ONE);'), /^W K121 walk\.ts:2 'Math\.sin' may differ .*k\.sinCos\(deg\)/m);
  assert.match(await says('const a = Math.floor(Math.atan2(1, 2));'), /^W K121 /m);
  assert.match(await says('const a = k.sin(3);'), /^E K126 .*\[sin, cos\] = k\.sinCos\(deg\)/m);
  assert.doesNotMatch(await says('const a = Math.floor(Math.sqrt(2)); // not Math.sin'), /K121/);
});
