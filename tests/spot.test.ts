// Spot lights (`light cone=`, the part `spot`): the scene says them and writes them back, the cone
// reaches the shader as four numbers worked out by hand here, a lamp is packed in 12 numbers, check
// says what is wrong with one, and a game that names no cone carries none of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { aimOf, frameOf } from '../web/mesh.ts';
import { bin } from '../web/cluster.ts';
import { build, turnedMet, turnsBox, usedParts } from '../src/build.ts';

const ONE = 65536;
const near = (a: number[], b: number[], eps = 1e-3): void => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `${a} is not ${b}`));

test('spot: a light says its cone and its soft edge, and is written back as it was said', () => {
  const s = parseScene('entity lamp\n  pos 0 -4 0\n  light gold range=8 cone=40 soft=0.5\nentity bulb\n  pos 2 -4 0\n  light red 6 1 30\n');
  const lamp = s.world.get(s.world.ids.get('lamp')!, 'light')!, bulb = s.world.get(s.world.ids.get('bulb')!, 'light')!;
  assert.deepEqual([lamp.cone, lamp.soft, bulb.cone, bulb.soft], [40 * ONE, ONE / 2, 30 * ONE, 13107]);
  // Written by position, as a line with every value up to the last that is not as it goes without saying.
  const text = serialize(s.world);
  assert.match(text, /^ {2}light gold 8 1 40 0\.5$/m);
  assert.match(text, /^ {2}light red 6 1 30$/m);
  assert.deepEqual(serialize(parseScene(text).world), text);
  // A point light writes none of it.
  assert.match(serialize(parseScene('entity a\n  pos 0 0 0\n  light red\n').world), /^ {2}light red$/m);
});

test('spot: the cone as the shader reads it, against values worked by hand', () => {
  // Unturned, 90 across, soft 0.5: half 45 degrees, cos 0.70711; the inner cone 22.5, cos 0.92388; k = 1 / 0.21677 = 4.61313.
  // It points down: -y in the GPU's axes.
  const a = aimOf([0, 0, 0, 1], 90, 0.5);
  near(a, [0, -4.61313, 0, 3.26197]);
  const at = (d: number[]): number => d[0] * a[0] + d[1] * a[1] + d[2] * a[2] - a[3];
  assert.ok(Math.abs(at([0, -1, 0]) - 1.35116) < 1e-3, 'on its axis: past 1, full light');
  assert.ok(Math.abs(at([Math.SQRT1_2, -Math.SQRT1_2, 0])) < 1e-4, 'on the edge, 45 degrees out: 0');
  const inner = Math.PI / 8;
  assert.ok(Math.abs(at([Math.sin(inner), -Math.cos(inner), 0]) - 1) < 1e-4, 'where the soft edge ends, 22.5 degrees out: 1');
  // A quarter turn about z (x y z w = 0 0 0.70711 0.70711) takes down (+y) to -x; the y of the GPU is the other way, which leaves x as it is.
  // 60 across, soft 1: half 30, cos 0.86603; the inner cone 0, cos 1; k = 1 / 0.13397 = 7.46410.
  near(aimOf([0, 0, Math.SQRT1_2, Math.SQRT1_2], 60, 1), [-7.46410, 0, 0, 6.46410]);
  // rot 90 axis=x: down (+y) to +z.
  near(aimOf([Math.SQRT1_2, 0, 0, Math.SQRT1_2], 60, 1), [0, 0, 7.46410, 6.46410]);
  // A quaternion that is not of length 1 is taken as the turn it means.
  near(aimOf([0, 0, 2, 2], 60, 1), [-7.46410, 0, 0, 6.46410]);
  // Not a spot: light all round (0 - -1 = 1 whatever the way).
  assert.deepEqual(aimOf([0, 0, 0, 1], 0, 0.2), [0, 0, 0, -1]);
  // A hard edge (soft 0) is a step a ten-thousandth of a cosine wide, not a division by nothing.
  assert.ok(aimOf([0, 0, 0, 1], 40, 0).every(Number.isFinite));
});

test('spot: a lamp is packed in 12 numbers, the cone last', () => {
  const target = [0, -1, 0], [e, , , vp] = frameOf([0, -3, 8, 50], target, 55, 1, true);
  const b = bin([{ p: [1, -2, 0], color: [1, 0.5, 0], range: 4, a: aimOf([0, 0, 0, 1], 90, 0.5) }, { p: [-1, -2, 0], color: [0, 0, 1], range: 3 }], vp, e[3], 1024, target);
  assert.equal(b.lights.length, 24);
  near([...b.lights.subarray(0, 12)], [1, 2, 0, 4, 1, 0.5, 0, 0, 0, -4.61313, 0, 3.26197]);
  // A lamp made without a cone (a glTF model's, say) lights all round.
  assert.deepEqual([...b.lights.subarray(12, 24)], [-1, 2, 0, 3, 0, 0, 1, 0, 0, 0, 0, -1]);
  // The renderer's uniform buffer packs them the same way, and the shader reads the fourth vector.
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  assert.match(gpu, /struct Lamp \{ at: vec4f, color: vec4f\/\*spot\*\/, aim: vec4f\/\*\/spot\*\/ \};/);
  assert.match(gpu, /\.\.\.\(l\.a \?\? \[0, 0, 0, -1\]\)\/\*\/spot\*\/\], 100 \+ i \* 8\/\*spot\*\/ \* 1\.5\/\*\/spot\*\/\)/);
  assert.match(gpu, /clamp\(dot\(lamp\.aim\.xyz, -normalize\(to\)\) - lamp\.aim\.w, 0\.0, 1\.0\)/);
});

test('spot: check says when a cone, its soft edge or a shadow is not what it can be; a turned spot needs no box', async () => {
  const scene = (light: string, more = ''): string => `entity cam\n  pos 0 0 0\n  eye 0 -5 5\nentity lamp\n  pos 0 -4 0\n${more}  light ${light}\n`;
  const warns = async (light: string, more = ''): Promise<string[]> => (await command('check', { scene: scene(light, more) })).text.split('\n').filter((l) => /^W K3(54|10)/.test(l));
  assert.deepEqual(await warns('white cone=40 soft=0.3'), []);
  assert.match((await warns('white cone=200'))[0], /^W K354 scene light on 'lamp' has cone=200 soft=0\.2 shadow=0: cone is a spot's width in degrees, 0 \(none\) to below 180/);
  assert.match((await warns('white cone=40 soft=1.5'))[0], /^W K354 .* soft=1\.5 /);
  assert.match((await warns('white cone=-10'))[0], /^W K354 /);
  assert.deepEqual(await warns('white cone=40', '  rot 30 axis=x\n'), [], 'a spot turned by rot');
  assert.deepEqual(await warns('white cone=40', '  quat 0.2 0 0 0.98\n'), [], 'a spot turned by quat');
  assert.match((await warns('white', '  rot 30 axis=x\n'))[0], /^W K310 .*'rot' but no 'box'/, 'a point light is not turned');
});

test('spot: the part comes with a scene or script that names a cone, and a game without it carries none of its code', () => {
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light red cone=30\n'), ['spot']);
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light red 6 1 30\n'), ['spot']);
  // (A 2D scene's rigid body runs on box2d by default, which brings the part that keeps bodies on the plane.)
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light #ff8800 6 1\n  rigid shape=cone\n'), ['flat']);
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light red # a big lamp\n'), []);
  assert.deepEqual(usedParts('a.ts', "export default (w) => { w.get(1, 'light').cone = 30; };"), ['spot']);
  assert.deepEqual(usedParts('a.ts', "export default (w) => { w.add(1, 'light', { color: 'red', cone: 30 }); };"), ['spot']);
  assert.deepEqual(usedParts('a.ts', "export default (w) => { w.add(1, 'rigid', { shape: 'cone' }); };"), []);
  // A rot or quat that only aims a light with no box and no like turns no box: no `turned`, no `turnbox` (main's #217 and
  // #222 rule, folded with this one in build.ts `turnsBox`); a light on a turned box is a turned box like any other.
  assert.deepEqual(['  light red cone=30\n  rot 30 axis=x\n', '  quat 0.2 0 0 0.98\n  light red cone=30\n', '  light red cone=30\n  rot 30\n  box 1 1 1\n', '  like lamp\n  light red\n  rot 30\n', '  box 1 1 1\n  rot 30\n'].map((b) => turnsBox(`entity a\n${b}`)), [false, false, true, true, true]);
  assert.deepEqual([turnedMet([['a.kiln', 'entity a\n  light red cone=30\n  rot 30 axis=x\n  trigger b\nentity b\n']]), turnedMet([['a.kiln', 'entity a\n  light red\n  box 1 1 1\n  rot 30\n  solid\n']])], [false, true]);
  const built = (dir: string, scene: string) => {
    const out = mkdtempSync(join(tmpdir(), 'kiln-spot-'));
    const b = build(join(dir, scene), out);
    const read = (f: string): string => readFileSync(join(out, 'engine', f), 'utf8');
    return { parts: b.parts, gpu: read('web/gpu.js'), view: read('web/view3.js'), mesh: read('web/mesh.js'), world: read('src/world.js') };
  };
  const game = mkdtempSync(join(tmpdir(), 'kiln-spot-game-'));
  cpSync(new URL('./parts/spot', import.meta.url), game, { recursive: true });
  const spot = built(game, 'spot.kiln');
  assert.deepEqual(spot.parts, ['3d', 'spot']);
  assert.ok(spot.gpu.includes('aim: vec4f') && spot.gpu.includes('lamp.aim.w') && spot.view.includes('aimOf(') && spot.mesh.includes('function aimOf') && /f\('cone'/.test(spot.world));
  assert.ok(!spot.gpu.includes('shadowed') && !spot.world.includes("'shadow'"), 'nor what is shade\'s');
  const plain = mkdtempSync(join(tmpdir(), 'kiln-spot-plain-'));
  writeFileSync(join(plain, 'lamp.kiln'), readFileSync(join(game, 'spot.kiln'), 'utf8').replace(/ cone=\d+( soft=[\d.]+)?/g, ''));
  const none = built(plain, 'lamp.kiln');
  assert.deepEqual(none.parts, ['3d']);
  assert.ok(!/aim: vec4f|lamp\.aim|\*1\.5|0,0,0,-1/.test(none.gpu), 'web/gpu.js of a game without the part has its cone');
  assert.ok(!/aimOf|cone|soft/.test(none.view + none.mesh), 'web/view3.js or web/mesh.js of a game without the part has its cone');
  assert.ok(!/f\('(cone|soft)'/.test(none.world), 'src/world.js of a game without the part has its fields');
});
