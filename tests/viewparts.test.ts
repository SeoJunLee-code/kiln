// Three small parts of the 2D view (2026-12-17), from what the Godot 2D demos use (docs/DEMOS.md):
//   limit     the camera held inside the level (Camera2D limit_*): `camera W H limit=1` or `limit=L,T,R,B`
//   alpha     a sprite's opacity in percent (modulate.a), which a tween can ease: `sprite ... alpha=N`
//   parallax  a sprite moved by a share of the camera's motion (ParallaxLayer motion_scale): `sprite ... parallax=N`
// Each is marked code in world.ts and web/player.ts (src/build.ts MARKED), so a game that names none carries none of it.
// The camera's place is drawn only, as before: limit and parallax change no state. alpha is state (an int).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, usedParts } from '../src/build.ts';
import { run } from '../src/run.ts';
import { boundsOf, screenOf } from '../src/screen.ts';
import { parseScene, serialize } from '../src/scene.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const BASE = 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  camera 10 6\n  sprite color=red\n';
const built = (text: string, extra: Record<string, string> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-view-')), out = mkdtempSync(join(tmpdir(), 'kiln-view-out-'));
  writeFileSync(join(dir, 'a.kiln'), text);
  for (const [f, t] of Object.entries(extra)) writeFileSync(join(dir, f), t);
  const b = build(join(dir, 'a.kiln'), out);
  const js = b.written.filter((f) => f.startsWith('engine/')).map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
  return { ...b, js };
};

test('viewparts: each part is brought by what names it, in a scene or a script', () => {
  const parts = (text: string, file = 'a.kiln'): string[] => usedParts(file, text).filter((p) => ['limit', 'alpha', 'parallax'].includes(p));
  assert.deepEqual(parts(BASE), []);
  assert.deepEqual(parts(BASE.replace('camera 10 6', 'camera 10 6 limit=1')), ['limit']);
  assert.deepEqual(parts(BASE.replace('camera 10 6', 'camera 10 6 limit=0,0,40,20')), ['limit']);
  assert.deepEqual(parts(BASE.replace('color=red', 'color=red alpha=40')), ['alpha']);
  assert.deepEqual(parts(`${BASE}  tween sprite.alpha 0 1\n`), ['alpha']);
  assert.deepEqual(parts(BASE.replace('color=red', 'color=red parallax=30')), ['parallax']);
  assert.deepEqual(parts(`export const post = (w) => { w.get(1, 'camera').limit = '1'; };`, 'a.ts'), ['limit']);
  assert.deepEqual(parts(`export const post = (w) => { w.get(1, 'sprite').alpha = 5; w.get(1, 'sprite').parallax = 5; };`, 'a.ts'), ['alpha', 'parallax']);
  // A limit that is not the camera's, in a script, brings nothing.
  assert.deepEqual(parts(`export const post = (w) => { const limit = 3; };`, 'a.ts'), []);
});

test('viewparts: a game without them carries none of their code; each is its own few bytes', () => {
  const none = built(BASE);
  assert.deepEqual(none.parts, []);
  assert.doesNotMatch(none.js, /globalAlpha|parallax|limit|\/\*\/?(limit|alpha|parallax)\*\//);
  // Measured 2026-12-17 on this game: limit 241 bytes, alpha 74, parallax 129 (about 5% over, below).
  // 2026-12-21: parallax 214, as a far layer is now drawn under the level's tiles (templates).
  const sizes: Record<string, number> = {};
  for (const [part, text, bound] of [
    ['limit', BASE.replace('camera 10 6', 'camera 10 6 limit=1'), 253],
    ['alpha', BASE.replace('color=red', 'color=red alpha=50'), 78],
    ['parallax', BASE.replace('color=red', 'color=red parallax=50'), 225],
  ] as const) {
    const b = built(text);
    assert.deepEqual(b.parts, [part]);
    assert.doesNotMatch(b.js, /\/\*\/?(limit|alpha|parallax)\*\//, `${part}: its marks go`);
    sizes[part] = b.engineBytes - none.engineBytes;
    assert.ok(sizes[part] > 0 && sizes[part] <= bound, `the part ${part} is ${sizes[part]} bytes, bound ${bound}`);
  }
  // The other two stay out of a game with one.
  assert.doesNotMatch(built(BASE.replace('camera 10 6', 'camera 10 6 limit=1')).js, /globalAlpha|parallax/);
});

test('viewparts: a tween eases sprite.alpha in whole percents, the same on every run; its hash is pinned', () => {
  const text = `world hz=60
entity curtain
  pos 0 0
  box 4 4
  sprite color=black alpha=0
  tween sprite.alpha 100 0.5 linear wait=0.25
`;
  const seen: number[] = [];
  const r = run(text, { ticks: 60, each: (w) => seen.push(w.get(w.names.indexOf('curtain'), 'sprite')!.alpha as number) });
  assert.ok(seen.every((a) => Number.isInteger(a)), 'whole numbers');
  // By tick: still for the wait (15 ticks), then a thirtieth of the way each tick, there at tick 45.
  assert.deepEqual([seen[0], seen[15], seen[16], seen[30], seen[44], seen[45], seen[60]], [0, 0, 3, 50, 97, 100, 100]);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1], 'it only rises');
  assert.equal(run(text, { ticks: 60 }).hash, r.hash);
  assert.equal(r.hash, '667f3110');
  // A sprite at the default alpha and parallax writes neither: its state, and so its hash, reads as before the parts.
  assert.doesNotMatch(serialize(parseScene('entity a\n  pos 0 0\n  box 1 1\n  sprite color=red alpha=100 parallax=100\n').world), /alpha|parallax/);
});

test('viewparts: the screen (what prove reads) holds the camera inside the level, moves a parallax sprite, and fades by alpha', () => {
  // A level 40 wide and 8 high; the camera, 10 by 6, on a hero at its left edge.
  const level = (cam: string, x: number) => `world hz=60
entity hero
  pos ${x} 4
  box 1 1
  ${cam}
entity floor
  pos 0 7
  box 40 1
  solid
entity corner
  pos 0 0
  box 1 1
  sprite
entity hills
  pos 6 2
  box 1 1
  sprite color=#ff00ff parallax=50
entity ghost
  pos 3 1
  box 1 1
  sprite color=red alpha=40
entity gone
  pos 4 1
  box 1 1
  sprite color=red alpha=0
`;
  const view = { width: 1000, height: 600 };
  const at = (text: string) => {
    const w = parseScene(text).world, s = screenOf(w, boundsOf(w), view);
    const item = (name: string) => s.items.find((i) => i.id === w.names.indexOf(name) && i.kind !== 'text');
    // The view's left and top edge in world units, from where the world's origin is drawn.
    return { left: -s.layout!.ox / s.layout!.scale + 0, top: -s.layout!.oy / s.layout!.scale + 0, item, scale: s.layout!.scale };
  };
  const free = at(level('camera 10 6', 1)), held = at(level('camera 10 6 limit=1', 1)), box = at(level('camera 10 6 limit=0,0,40,8', 1));
  assert.deepEqual([free.left, free.top], [1.5 - 5, 4.5 - 3]);
  // limit=1: what the scene spans at its start, x 0 to 40 and y 0 to 8; the view's top stays at 1.5 (inside).
  assert.deepEqual([held.left, held.top], [0, 1.5]);
  assert.deepEqual([box.left, box.top], [0, 1.5]);
  const right = at(level('camera 10 6 limit=1', 39)), low = at(level('camera 10 6 limit=0,0,40,6', 39));
  assert.deepEqual([right.left, low.left, low.top], [30, 30, 0]);
  // parallax=50: drawn at its x plus half of where the view's left is (here 15 - 5 = 10), so it moves half as far.
  const far = at(level('camera 10 6', 14.5));
  assert.equal(far.item('hills')!.x / far.scale + far.left, 6 + (15 - 5) / 2);
  assert.equal(far.item('ghost')!.alpha, 0.4);
  assert.equal(far.item('gone'), undefined, 'alpha=0: not seen');
  assert.equal(far.item('corner')!.alpha, undefined);
});

test('viewparts: a script that adds a sprite or a camera with the fields they had before is not told it left the new ones out', async () => {
  const { command } = await import('../src/commands.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-view-k129-'));
  writeFileSync(join(dir, 'a.kiln'), 'world hz=60\nuse ./a.ts\nentity hero\n  pos 0 0\n  box 1 1\n');
  writeFileSync(join(dir, 'a.ts'), `export default (k) => { k.system((w) => { if (w.tick === 1) { const id = w.spawn('dot'); w.add(id, 'sprite', { glyph: '', color: 'red', image: '', mesh: '' }); w.add(id, 'camera', { w: k.ONE, h: k.ONE }); } }); };\n`);
  const r = await command('check', { file: join(dir, 'a.kiln') });
  assert.doesNotMatch(r.text, /K129/, r.text);
  // A field that was always there is still asked for.
  writeFileSync(join(dir, 'a.ts'), `export default (k) => { k.system((w) => { if (w.tick === 1) { const id = w.spawn('dot'); w.add(id, 'sprite', { glyph: '', color: 'red' }); } }); };\n`);
  assert.match((await command('check', { file: join(dir, 'a.kiln') })).text, /K129 .*leaves out image, mesh \(hint: add needs every field: glyph color image mesh\)/);
});
