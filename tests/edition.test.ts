import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { command } from '../src/commands.ts';
import { axes, lowest, needs, why } from '../src/edition.ts';
import { lodOf } from '../src/lod.ts';
import { vramOf } from '../src/vram.ts';
import { parseScene, schemaText } from '../src/scene.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const editionOf = (text: string): string => lowest(needs(parseScene(text), text));
const BOX = 'entity a\n  pos 0 0\n  box 1 1\n';
/** What check calls a `rot` or `quat` on a box met turned (src/edition.ts). */
const MET = (c: string): string => `'${c}' on a box met turned (solid, a trigger, its target, round or poly: part turnbox, ~19 KB over the Lite 3D budget)`;

// The edition of every example, written down so that a change in where the line falls is a
// change someone made on purpose. Standard here is: Rapier, glTF, the WebGPU renderer's passes, or a box turned in 3D
// that something meets turned (2026-12-17: turned for show is Lite).
const STANDARD = ['avenue3d', 'boulders3d', 'crane3d', 'depot3d', 'diamond3d', 'fence3d', 'gallery3d', 'glow3d', 'lamps3d', 'lanterns3d', 'mill3d', 'nook3d', 'orchard3d', 'orrery3d', 'quarry3d', 'reach3d', 'rig3d', 'roll3d', 'tumble3d'];

test('edition: each example needs the edition written here', async () => {
  for (const f of readdirSync(root('examples')).filter((x) => x.endsWith('.kiln'))) {
    const r = await command('check', { file: root(`examples/${f}`) });
    const want = STANDARD.includes(f.replace('.kiln', '')) ? 'standard' : 'lite';
    assert.match(r.text, new RegExp(` edition=${want} `), `${f}:\n${r.text}`);
    // A Lite scene says nothing more; any other says why.
    assert.equal(/^(drawing|physics|world|network) /m.test(r.text), want !== 'lite', `${f}:\n${r.text}`);
  }
});

test('edition: what makes a scene Standard, and what does not', () => {
  assert.equal(editionOf(BOX), 'lite');
  assert.equal(editionOf(`${BOX}  rot 30 spin=90\n`), 'lite', 'turning in 2D is Lite');
  assert.equal(editionOf(`${BOX}  eye 0 -8 9\n  sprite mesh=gem.obj\n`), 'lite', '3D with an OBJ mesh is Lite');
  assert.equal(editionOf(`${BOX}  eye 0 -8 9\n  rot 30\n`), 'lite', 'turning in 3D for show is Lite (part turned)');
  assert.equal(editionOf(`${BOX}  quat 0 0 0 1\n`), 'lite');
  assert.equal(editionOf(`${BOX}  eye 0 -8 9\n  rot 30\n  solid\n`), 'standard', 'a turned box met turned in 3D is Standard (part turnbox)');
  assert.equal(editionOf(`${BOX}  quat 0 0 0 1\n  trigger b hit\n`), 'standard');
  assert.equal(editionOf(`${BOX}  sprite mesh=crate.glb\n`), 'standard');
  assert.equal(editionOf(`${BOX}  sprite mesh=totem.GLTF\n`), 'standard');
  assert.equal(editionOf(`world physics=rapier\n${BOX}`), 'standard');
  for (const c of ['rigid', 'impulse 1 0 0', 'force 1 0 0']) assert.equal(editionOf(`${BOX}  ${c}\n`), 'standard', c);
});

test('edition: check says why, with the line of each kind of use', async () => {
  const scene = `world physics=rapier\n${BOX}  rigid\nentity b\n  pos 3 0\n  box 1 1\n  rigid shape=ball\n  sprite mesh=crate.glb\nexpect at 1 a.pos.x == 0\n`;
  const r = await command('check', { scene });
  if (/^E K130 /m.test(r.text)) return; // the backend is optional on a developer's machine; CI installs it
  assert.equal(r.code, 0, r.text);
  // One line per axis above Lite, in the order of the axes; an axis at Lite is not mentioned.
  assert.deepEqual(r.text.trimEnd().split('\n'), [
    'drawing standard: a glTF mesh (line 10)',
    `physics standard: physics=rapier (line 1), 'rigid' (line 5, +1 more)`,
    'ok entities=2 expects=1 scripts=0 edition=standard warnings=0',
  ]);
});

test('edition: the axes are separate, so a game can be Lite in drawing and Standard in physics', () => {
  const list = needs(parseScene(`${BOX}  rigid\n  rot 30\n`), `${BOX}  rigid\n  rot 30\n`);
  assert.deepEqual(axes(list), { drawing: 'lite', physics: 'standard', world: 'lite', network: 'lite' });
  assert.deepEqual(why(list), [`physics standard: 'rigid' (line 4)`]);
  assert.deepEqual(axes(needs(parseScene(`${BOX}  quat 0 0 0 1\n  solid\n`), `${BOX}  quat 0 0 0 1\n  solid\n`)), { drawing: 'standard', physics: 'lite', world: 'lite', network: 'lite' });
  assert.deepEqual(axes([]), { drawing: 'lite', physics: 'lite', world: 'lite', network: 'lite' });
});

test('edition: a use above the ceiling is an error with its line; at or under it, nothing changes', async () => {
  const scene = `${BOX}  quat 0 0 0 1\n  solid\nentity b\n  pos 3 0\n  box 1 1\n  quat 0 0 0 1\n  sprite mesh=crate.glb\nexpect at 1 a.pos.x == 0\n`;
  const lite = await command('check', { scene, edition: 'lite' });
  assert.equal(lite.code, 2);
  // a's quat is met turned (solid); b's is for show, so only its mesh is above Lite.
  assert.deepEqual(lite.text.trimEnd().split('\n'), [
    `E K140 scene:4 ${MET('quat')} needs drawing standard; the ceiling is lite`,
    `E K140 scene:10 a glTF mesh needs drawing standard; the ceiling is lite`,
    'fail errors=2',
  ]);
  const open = await command('check', { scene });
  assert.equal((await command('check', { scene, edition: 'standard' })).text, open.text);
  assert.equal((await command('check', { scene: `${BOX}expect at 1 a.pos.x == 0\n`, edition: 'lite' })).code, 0);
  const bad = await command('check', { scene, edition: 'max' });
  assert.equal(bad.code, 2);
  assert.match(bad.text, /^E K002 edition must be one of: lite standard$/m);
});

test('edition: an entity spawned from a prefab points at the prefab line', async () => {
  const scene = 'prefab ball\n  box 1 1\n  quat 0 0 0 1\n  solid\nentity map\n  pos 0 0\n  tiles spawn=o:ball\n    o.o\n';
  const r = await command('check', { scene, edition: 'lite' });
  assert.match(r.text, /^E K140 scene:3 'quat' on a box met turned .* needs drawing standard/m);
  assert.match(r.text, /^fail errors=2$/m);
});

test('edition: a folder is a game, and needs the largest edition of its scenes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-edition-'));
  writeFileSync(join(dir, 'one.kiln'), `${BOX}expect at 1 a.pos.x == 0\n`);
  writeFileSync(join(dir, 'two.kiln'), `${BOX}  quat 0 0 0 1\n  solid\nexpect at 1 a.pos.x == 0\n`);
  const r = await command('check', { file: dir });
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(r.text.trimEnd().split('\n'), [
    'one.kiln ok entities=1 expects=1 scripts=0 edition=lite warnings=0',
    `two.kiln drawing standard: ${MET('quat')} (line 4)`,
    'two.kiln ok entities=1 expects=1 scripts=0 edition=standard warnings=0',
    'ok scenes=2 passed=2 failed=0 edition=standard',
  ]);
  const capped = await command('check', { file: dir, edition: 'lite' });
  assert.equal(capped.code, 2);
  assert.match(capped.text, /^two\.kiln E K140 .*two\.kiln:4 'quat' on a box met turned .* needs drawing standard; the ceiling is lite$/m);
  assert.match(capped.text, /^fail scenes=2 passed=1 failed=1$/m);
});

test('edition: the component reference marks what is not Lite', () => {
  const marked = schemaText().split('\n').filter((l) => l.includes('[standard]')).map((l) => l.split(' ')[0]);
  assert.deepEqual(marked.sort(), ['clip', 'drive', 'force', 'ik', 'impulse', 'joint', 'light', 'nav', 'navcost', 'navlink', 'quat', 'rigid']);
});

// Rule 6 of docs/EDITIONS.md: a Lite feature is drawn by both renderers. The picture check
// keeps a WebGPU-only reference ('own') for the scenes WebGL2 cannot draw, so those and
// the scenes that are Standard in drawing must be the same set.
test('edition: the scenes only WebGPU draws are exactly the ones whose drawing is Standard', async () => {
  const cases = [...readFileSync(root('scripts/images.ts'), 'utf8').matchAll(/\['(\w+)', \d+(?:, '(\w+)'(?:, '(own)')?)?\]/g)];
  assert.ok(cases.length >= 15, 'the list of pictures was not found');
  const own = new Set(cases.filter((c) => c[3]).map((c) => c[1]));
  assert.ok(own.size > 0);
  for (const name of new Set(cases.map((c) => c[1]))) {
    const r = await command('check', { file: root(`examples/${name}.kiln`) });
    assert.equal(/^drawing standard: /m.test(r.text), own.has(name), `${name}:\n${r.text}`);
  }
});

// Rule 4: a game ships only what it uses. Rule 5: the engine's bytes in a built game stay
// under a budget. The numbers were set from the first measurement (2026-11-26: 90,703 /
// 128,480 / 4,537,594) with about 3% of room, and tightened on 2026-11-27 when `build`
// began to squeeze engine files (measured 61,108 / 90,484 / 4,491,655). The 2D number
// keeps about 11,000 bytes for the Lite rows still to come (animation, gamepad, audio,
// UI); raise one only on purpose, in the same change that says what the bytes bought.
// 3D Lite went from 102,000 to 104,000 on 2026-11-28: the WebGPU renderer, which a 3D Lite
// game ships, learned point lights and to take posed vertices from a model.
// 2D Lite went from 72,000 to 74,000 and 3D Lite to 109,000 the same day (measured 67,021 ->
// 72,576 and 102,307 -> 107,862): rules as scene lines
// (`timer`, `when`, `reset:`, a tally's `then`), the screen layer over a 3D view, and the
// reference lines of the new physics fields, which every build carries in world.ts.
// With the particle part, which arrived from another session the same day, a 2D game that
// uses everything is 77,038 bytes: 78,000. The rules could become a part a game brings only
// when it uses them, as `nav` is; that would give most of this back and is not done yet.
// Done later that day: `timer`, `when` and `reset:` are the part `rules` (2,468 bytes, src/rules.ts),
// and `build` leaves out of world.ts the sentence that says what each component is for,
// which only `guide` reads. Measured 67,556 (2D), 102,842 (3D), 71,093 (2D with particles
// and sound): the budgets are back at 72,000 and 104,000.
// A body's `step` (walking up stairs, in the mover's sweep in sim.ts) is in every build: about
// 930 bytes. Measured 68,490 (2D), 103,776 (3D), 72,027 (2D with particles and sound): the 2D
// budget is 73,000, the 3D one stays.
// Circles (`round`) are a part (src/round.ts, about 1,900 bytes); what every build carries of
// them is the places sim.ts calls it from and the circle the 2D player draws: about 700 bytes.
// Measured 69,248 (2D), 104,534 (3D), 72,785 (2D with particles and sound): 74,000 and 105,000.
// The 2D player draws a `poly` as its polygon, with its glyph in the middle of its corners
// (2026-11-30): 319 bytes in every build. Measured 70,484 (2D), 104,435 (3D), 74,021 (2D with
// particles): the 2D budget is 74,500. Boxes are still drawn by fillRect: a path rect is a few
// bytes shorter but is not drawn pixel for pixel the same, and every reference picture moved.
// Polygons that move, sliding along a slanted wall, `friction`, turned solids (`poly turned`) and the 3D
// meshes of outlines (2026-12-01) are in the part `round`; every build carries 354 bytes of them in 2D
// and 396 in 3D. Measured 70,838 (2D), 104,831 (3D), 74,375 (2D with particles): the budgets stay.
// The player's hook for `set` from the panel (2026-11-30, merged 2026-12-02) is 146 bytes in every 2D
// build: 74,521 with particles, so the 2D budget is 75,000. 3D measured 104,977 against 105,000.
// Lifts and 3D characters (2026-12-02): every build carries about 3,060 bytes in 2D and 3,240 in 3D
// for moving solids that go first, carry and push (lifts that can be walked and jumped on), the
// overlap rule, a blocked pacer turning back, diagonal walking at speed and `face` (sim.ts +2,230),
// `like` and the plane check (scene.ts +614), reading scene and expect errors together (run.ts
// +545), and `sky` in both renderers (+180). Measured 74,045 (2D, gzip 26,075), 108,218 (3D, gzip
// 38,233), 77,582 (2D with particles): 78,000 and 109,000, and the 2D transfer budget 27,000.
// The 3D camera (2026-12-03): `eye turn` (the offset swung round the entity), `drag` (a pointer
// drag swings it further), the arrow keys going by the view (the player's hook, 166 bytes in every
// build), `wall` (the camera stops short of a solid) and `sky fog` (the fade's distance), paid for
// in part by both renderers taking the frame's camera matrices and canvas size from one place
// (mesh.ts `frameOf`, `fit`). Measured on top of main's changes of the same day (`build` leaving out
// what only `play` runs, 284 bytes back in every build; sim.ts +401 from the lifts, outlines and
// turned zones): 74,418 (2D, gzip 26,165), 108,930 (3D, gzip 38,585), 77,955 (2D with particles):
// the budgets stay.
// PR #26 merged on top (2026-12-03): what src/scene.ts keeps for lint (the prefab warnings) is
// left out of a build too (marked /*play*/ like web/player.ts, which src/build.ts drops).
// Measured 74,234 (2D, gzip 26,210), 108,728 (3D, gzip 38,624), 77,771 (2D with
// particles, gzip 27,943): the budgets stay.
// A solid is stopped by what it cannot push (2026-12-03, tests/carry.test.ts): it goes back to where
// the two touch, a pacer turns round, plain vel loses that axis; inline in sim.ts's step for a box, in
// the part `round` for other outlines. 100 bytes in every build: 74,334 (2D, gzip 26,246), 108,828 (3D,
// gzip 38,660), 77,871 (2D with particles, gzip 27,979). The budgets stay.
// PR #37 (2026-12-03: the index across ticks, the trigger grid, turned movers and sweeps, culling and
// drawing between ticks, the right stick): 79,325 (2D, gzip 27,771), 118,279 (3D, gzip 41,940), 82,830
// (2D with particles, gzip 29,487). Raised to what was measured; docs/EDITIONS.md says where it went.
// 2026-12-04 (the index looks only at what a step moves, BORROW 46 to 49): 79,998 (2D, gzip 27,976),
// 120,454 (3D, gzip 42,737), 83,503 (2D with particles, gzip 29,692). The budgets stay.
// 2026-12-08 (N8, the scene's `kiln N` line and a script's `export const api = N`, read in every
// build): 82,573 (2D, gzip 28,999), 123,029 (3D, gzip 43,760), 86,078 (2D with particles, gzip
// 30,715), against 80,793 / 121,249 / 84,298 (gzip 28,237 / 42,998 / 29,953) before. Raised to
// what was measured; docs/EDITIONS.md says where it went.
// 2026-12-08 (post effects): the glow chain is the part `post`; what every 3D build carries is the
// WebGPU renderer's hook for it and its main pipeline's explicit layout: 130,706 (gzip 46,592).
// The field `sky bloom` is in every build: 2D with particles 86,120.
// 2026-12-08 (the environment map as the backdrop, the part `env`): the hook that loads it, 145
// bytes in every 3D build: 130,851 (gzip 46,645).
// 2026-12-08 (ambient occlusion, `sky ao`, in the part `post`): 130,875 (gzip 46,651); 2D with particles 86,138.
// 2026-12-08 (temporal upscaling, `sky taa`, in the part `post`): the hook (canvas share, the jitter's frame, the
// frames a picture takes, settling after the camera stops) and the field: 131,034 (gzip 46,707).
// 2026-12-08 (occlusion of the ambient light only): the main pass's targets come from the part: 131,021 (gzip 46,704).
// 2026-12-08 (temporal upscaling follows things that move: each instance's matrix of the frame before): the
// hooks that hand the part each box's instance and the main pass, and the camera's matrix of the frame before: 131,203 (gzip 46,754).
// 2026-12-08 (cascaded sun shadows, `sky cascades`, in the part `cascade`): what every 3D build carries is the main
// shader's choice of cascade by distance, the frame's four sun matrices and their ends, the shadow map as layers, and
// the hook that loads the part: 132,502 (gzip 47,216). The fitting and the layered shadow pass are the part's (web/cascade.js).
// 2026-12-08 (clustered lighting, `sky lamps`, in the part `cluster`): what every 3D build carries is the hook that
// loads the part and the main pass's call to it; the binning and the clustered shader are the part's (web/cluster.js).
// The same change takes the indentation out of the renderers' shaders in a build (src/squeeze.ts, `shader`), so the
// 3D build is smaller than before: 132,388 (gzip 47,247). The field `sky lamps` is in every build: 2D with particles
// 86,204, over by 4: the 2D budget is 86,300. Standard, with every part and the part `cluster` too: 4,630,383, budget 4,640,000.
// 2026-12-08 (GPU culling, `sky cull`, in the part `cull`): the hook in gpu.js and view3.js is 243 bytes (gzip 149); the
// same change has a build take out a space that has punctuation on one side where no token needs it (src/squeeze.ts):
// 2D 72,517 (gzip 27,731), 2D with particles 75,584, 3D 117,609 (gzip 45,425), Standard 4,605,452. The budgets stay.
// 2026-12-08 (offline levels of detail, `sky lod`): the bands on the renderer's meshes, the choice in the CPU loop and the
// model's re-load when the sky first asks are in every 3D build: 3D 118,130 (gzip 45,679), 2D 72,534. The budgets stay.
// 2026-12-08 (compressed textures, `sky vram`): the renderer's upload of a packed image, the features it asks for, and
// the 3D view's fetch of a model's `.bc` / `.etc2` are marked /*vram*/ and go only to a game with the part `vram` (3D
// with it 118,969, without 118,157, gzip 45,689); the field is in every build: 2D 72,552. The budgets stay.
// 2026-12-09 (the move stage, PR #119): a stopped mover's speed set by axis name, and the rest speed worked out once a tick,
// 271 bytes in every build (2D 73,211, gzip 27,990); the faster shares and rides are in the part `crowd`. The budgets stay.
// 2026-12-09 (mission B, the columnar store, docs/RUNTIME-2026-12-09.ko.md): components in typed-array columns
// (src/store.ts) and the tick's loops, the expects' distance and the timers reading them (sim.js, expect.js, rules.js).
// 2D 86,160 (gzip 32,520), 3D 131,765 (gzip 50,468), 2D with particles 89,227. The store is every build's core,
// not a part: the 2D budget and both transfer budgets are raised by what it costs, with the room they had.
// 2026-12-16 (named clips of a sheet, `anim clips=`, the part `clips`): what every build carries is the
// action `anim:`, the step's and the frame's hooks, the check's hook and the player's sheet of rows:
// 2D 89,680 (gzip 33,884) against 88,974 (gzip 33,642); 2D with particles and sound 92,747 against 92,041;
// 3D 135,285 (gzip 51,832) against 134,579. The 2D and 3D budgets are raised by what it cost, with the
// room they had (docs/EDITIONS.md). With main's parents (src/kin.ts, the hook in every build) merged in: 2D 89,938
// (gzip 33,952), 2D with particles and sound 93,005, 3D 135,543 (gzip 51,900), Standard with every part 4,641,494:
// raised again by the same rule.
// 2026-12-16 (`car` and `race`, TTVG S2): their fields, the step's calls into the part and the label's hook in every build, and
// in 3D the eye that turns the keys only for ctrl and drive. With clips and parents: 2D 91,160 (gzip 34,316), 3D 136,856
// (gzip 52,305). Raised by what it cost, with the room the budgets had.
// 2026-12-16 (particles in full: `to`, `grow`, `image`, `add`, `hit`, drawn in 3D): that code is marked `sparks` in
// web/particles.ts and goes only to a game that names one of those fields or has particles in 3D; a build takes the
// spaces round a division out (src/squeeze.ts). 2D 91,124 (gzip 34,324), 2D with particles and sound 94,356 (gzip 36,040),
// with `sparks` too 97,370, 3D 136,715 (gzip 52,313). The budgets stay.
// 2026-12-16 (navigation: side view, mesh, navcost, navlink): the components of path finding go with the part `nav`
// (world.ts, marked), so a game without it carries none of them: 2D 90,891 (gzip 34,261) against 91,160 before. The budgets stay.
// 2026-12-16 (audio in full: each sample's volume, pitch, spread, bus and place, tracks on events, fades, the track handed
// over): that code is marked `mix` in web/audio.ts and the player. 2D 91,013 (gzip 34,268), 2D with particles and sound
// 94,548 (gzip 36,150), with `mix` too 98,053, 3D 136,604 (gzip 52,257). The budgets stay.
// 2026-12-16 (gamepads in full, the part `pad`: analog stick and triggers, remapping, rumble, a pad per player): src/pad.ts
// and what is marked `pad` in world.ts, sim.ts and the player, 4,492 bytes, only with a `pad`; every build 118 bytes fewer
// (one place drops what lies ahead after a rewind). 2D 90,615 (gzip 34,217), 2D with particles and sound 94,150 (gzip 36,099),
// with `pad` too 98,642, 3D 136,247 (gzip 52,231). The budgets stay.
// 2026-12-17 (glTF vertex colours, points and lines): both are parts, `tint` and `lines`, brought only by a model that
// has them (src/build.ts `modelParts`): Standard 4,649,472 → 4,649,448, a game with a model (rig3d) 157,738 → 157,689.
// Standard's budget 4,650,000 → 4,660,000 by the user's decision of 2026-12-16 (room for the rest of ⑤a); 2D and 3D stay.
// 2026-12-22 (Rapier's WebAssembly as a file, not as base64 text): Standard 4,659,548 → 3,624,377, which is the number without
// the 1,035,299 bytes that carrying it as base64 added. The budget comes down with it, 4,660,000 → 3,685,000 (about 60,000
// of room for what is to come), so that the room is not filled again unseen. 2D and 3D are the same bytes and stay.
// 2026-12-23: 2D +1,400, 3D +2,000 for the default look (src/dress.ts; slabs and what moves, src/still.ts, now in every 3D game).
const BUDGET = { lite2d: 96_600, lite3d: 139_200, standard: 3_685_000 };
// What a player waits for is the transfer, not the bytes on disk: a static host compresses each
// file. `build` adds up gzip level 9 of each engine file (2026-11-29). Measured 24,524 (2D) and
// 37,257 (3D), about 35% of the size on disk; the transfer budgets leave the same room as above.
// 2026-12-09: +1,000 gzip (2D and 3D; CI measured 33,607 for 2D) and +2,300 bytes (2D and 3D) for the player (keys by name, the pointer and mouse button, a click held for a tick): input every game can read.
// 2026-12-23: 2D +1,350, 3D +2,950 for how a scene is drawn that says nothing of its look (src/dress.ts: cells, shade, round corners, edges of walls):
// measured 34,6xx -> 35,9xx in 2D. docs/LOOK-DEFAULT-2026-12-23.ko.md.
const GZIP = { lite2d: 36_400, lite3d: 55_600 };

// Spaces that must stay: two tokens would become another, or a `/` or a `.` is next to them.
const close = 'const x = a - -b + +c - --d + ++e, y = a < !b, z = a-- > b, u = 1 .toString(), v = [... k, ...k], q = x / /re/.source .length, w = typeof x === "s" ? .5 : `t`, o = k[0] .toFixed(1) + k .length + x1 .toString();\n';
test('squeeze: comments, indentation and blank lines go; strings, templates and regular expressions stay', async () => {
  const { squeeze } = await import('../src/squeeze.ts');
  const { stripTypeScriptTypes } = await import('node:module');
  const { execFileSync } = await import('node:child_process');
  const src = [
    '/** doc */',
    'const a = 1;   // note',
    '',
    '  const s = "  // not a comment  ",  t = \'/* nor   this */\';',
    '  const re = /[/"]  \\/ `/g, q = a / 2 / 1;',
    '  const w = `line',
    '    // kept   ${ a  +  /* gone */ `in ${ { b: 1 }.b }  ner` }',
    '  end`;',
    '  if (a) { /* x */ b() }',
  ].join('\n');
  assert.equal(squeeze(src), [
    'const a=1;',
    'const s="  // not a comment  ",t=\'/* nor   this */\';',
    'const re= /[/"]  \\/ `/g,q=a/2/1;',
    'const w=`line',
    '    // kept   ${a+`in ${{b:1}.b}  ner`}',
    '  end`;',
    'if(a){b()}',
    '',
  ].join('\n'));
  // A space next to punctuation goes, but not where two tokens would become another, nor next to a `/` or a `.`.
  assert.equal(squeeze(close), 'const x=a- -b+ +c- --d+ ++e,y=a< !b,z=a-- >b,u=1 .toString(),v=[... k,...k],q=x/ /re/.source.length,w=typeof x==="s"? .5:`t`,o=k[0].toFixed(1)+k.length+x1.toString();\n');
  // A template after the comment `shader` (WGSL, GLSL) also loses each line's indentation, in its text and after a `${}`; the next template keeps its own.
  assert.equal(squeeze('const S = /*shader*/ `\n  fn f() {\n    ${x}\n    return;\n  }`, T = `\n  kept`;\n'), 'const S=`\nfn f() {\n${x}\nreturn;\n}`,T=`\n  kept`;\n');
  // A division loses its spaces, but not one that would make a comment with a `/` beside it.
  assert.equal(squeeze('x = a / b / /re/.lastIndex / 2, y = (a) / [b][0] /* c */ / 3;\n'), 'x=a/b/ /re/.lastIndex/2,y=(a)/[b][0]/3;\n');
  assert.equal(squeeze(squeeze(src)), squeeze(src));

  // Every module of the engine still parses after squeezing. That it still behaves the
  // same is held by the browser tests, which run built games against headless hashes.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-squeeze-'));
  const files = [...readdirSync(root('src')).map((f) => `src/${f}`), ...readdirSync(root('web')).map((f) => `web/${f}`), 'backends/rapier/index.ts'].filter((f) => f.endsWith('.ts'));
  for (const f of files) {
    const js = stripTypeScriptTypes(readFileSync(root(f), 'utf8'));
    const out = squeeze(js);
    assert.ok(out.length < js.length, f);
    assert.ok(!/^\s|[ \t]$|\n\n/m.test(out.replace(/`[^`]*`/g, '``')) , `${f}: a blank line or an indented line outside a template is left`);
    writeFileSync(join(dir, `${f.replace(/\W/g, '_')}.mjs`), out);
  }
  for (const f of readdirSync(dir)) execFileSync(process.execPath, ['--check', join(dir, f)], { stdio: 'pipe' });
});

test('squeeze: the space a stripped type leaves before , ) and ; goes, but not inside a string, template or regular expression', async () => {
  const { squeeze } = await import('../src/squeeze.ts');
  const { stripTypeScriptTypes } = await import('node:module');
  const ts = [
    'function f(a: number, b?: string): void { let n: number; g(a as number, b!); }',
    'const s = "a , b ) c ;", r = /x ,y [ )]z ;/g, t = `p , q ${ f(1 , 2 ) } r ;`;',
    'for (let i = 0 ; i < 2 ; i++) h(i , /a [ )]/ );',
  ].join('\n');
  const { execFileSync } = await import('node:child_process');
  const js = stripTypeScriptTypes(ts);
  assert.match(js, / [,);]/, 'the stripped types leave such spaces');
  assert.equal(squeeze(js), [
    'function f(a,b){let n;g(a,b);}',
    'const s="a , b ) c ;",r= /x ,y [ )]z ;/g,t=`p , q ${f(1,2)} r ;`;',
    'for(let i=0;i<2;i++)h(i, /a [ )]/);',
    '',
  ].join('\n'));
  assert.equal(squeeze(squeeze(js)), squeeze(js));
  // What squeeze leaves runs as what it was given.
  const run = (code: string): string => execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  const probe = `const seen = [], h = (...x) => seen.push(x.map(String));\n${js}\nfunction g(...x) { return x; }\nlet a = 3, b = 4, c = 5, d = 6, e = 7, k = [8], x1 = 9;\n${close}console.log(JSON.stringify([s, r.source, t, seen, x, y, z, u, v, q, w, o]));`;
  assert.equal(run(squeeze(probe)), run(probe));
});

test('edition: a built game carries only the parts it uses, within the byte budget', async () => {
  const { build, usedParts } = await import('../src/build.ts');
  const { copyFileSync, existsSync } = await import('node:fs');
  const game = (files: string[], extra: Record<string, string> = {}): string => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    for (const f of files) copyFileSync(root(`examples/${f}`), join(dir, f));
    for (const [f, text] of Object.entries(extra)) writeFileSync(join(dir, f), text);
    return dir;
  };
  const built = (dir: string, scene: string) => {
    const out = mkdtempSync(join(tmpdir(), 'kiln-out-'));
    const b = build(join(dir, scene), out);
    const sum = b.written.filter((f) => f.startsWith('engine/')).reduce((n, f) => n + readFileSync(join(out, f)).length, 0);
    assert.equal(b.engineBytes, sum, 'the reported size is the size on disk');
    return { ...b, web: b.written.filter((f) => f.startsWith('engine/web/')).map((f) => f.slice(11)).sort(), out };
  };

  const flat = built(game(['maze.kiln', 'platformer.kiln', 'hero.svg']), 'maze.kiln');
  assert.deepEqual([flat.parts, flat.web], [[], ['player.js']]);
  assert.ok(flat.engineBytes <= BUDGET.lite2d, `2D Lite engine is ${flat.engineBytes} bytes, budget ${BUDGET.lite2d}`);
  assert.ok(flat.engineGzip > 0 && flat.engineGzip < flat.engineBytes / 2, `2D Lite transfer is ${flat.engineGzip} of ${flat.engineBytes} bytes`);
  assert.ok(flat.engineGzip <= GZIP.lite2d, `2D Lite engine sends ${flat.engineGzip} bytes gzipped, budget ${GZIP.lite2d}`);
  // The player asks for its parts by the names a static host will have. inspect.js is the panel
  // of `play`: the player's code for it (and for the changes made from it) is marked /*play*/
  // and left out of a build, so a built game neither names nor carries it.
  // nav.js, kin.js, rules.js and netplay.js are asked for only by games that use them.
  assert.ok(!flat.written.includes('engine/src/rules.js') && !flat.written.includes('engine/src/round.js') && !flat.written.includes('engine/src/kin.js'));
  // Named clips of a sheet are a part: a game that names one carries src/clips.js, and one that does not, not.
  assert.ok(!flat.written.includes('engine/src/clips.js'));
  const robot = built(game(['robot.kiln', 'robot.svg', 'crate.svg']), 'robot.kiln');
  assert.ok(robot.parts.includes('clips') && robot.written.includes('engine/src/clips.js'), `robot: ${robot.parts}`);
  assert.ok(JSON.parse(readFileSync(join(robot.out, 'config.json'), 'utf8')).clips && !JSON.parse(readFileSync(join(flat.out, 'config.json'), 'utf8')).clips);
  // Crossfades between a model's clips (`clip fade=`) are a part too: src/pose.js and the clip's fields it adds,
  // with its hook in the step and its import in the player, which a game without it does not carry.
  const rig = built(game(['rig3d.kiln', 'bend.glb']), 'rig3d.kiln');
  assert.ok(rig.parts.includes('pose') && rig.written.includes('engine/src/pose.js') && !flat.written.includes('engine/src/pose.js'), `rig3d: ${rig.parts}`);
  assert.deepEqual([rig, flat].map((b) => ['web/player.js', 'src/sim.js'].map((f) => /pose\.js'\)|kin\.pose/.test(readFileSync(join(b.out, `engine/${f}`), 'utf8')))), [[true, true], [false, false]]);
  // So are blending by weight and reaching (`clip mix=`, `ik`); the 3D view's side of `ik` ships only with them.
  const reach = built(game(['reach3d.kiln', 'bend.glb']), 'reach3d.kiln'), solo = (line: string): string[] => {
    const dir = game(['reach3d.kiln', 'bend.glb']);
    writeFileSync(join(dir, 'reach3d.kiln'), readFileSync(join(dir, 'reach3d.kiln'), 'utf8').replace(/^\s+ik .*\n/m, '').replace(/ mix=wave w=0\.5/, '') + line);
    return built(dir, 'reach3d.kiln').parts;
  };
  assert.ok(reach.parts.includes('pose') && /'ik'/.test(readFileSync(join(reach.out, 'engine/web/view3.js'), 'utf8')), `reach3d: ${reach.parts}`);
  assert.deepEqual([solo(''), solo('entity c\n  pos 0 0 0\n  box 1 1 1\n  sprite mesh=bend.glb\n  clip bend mix=wave w=1\n'), solo('entity c\n  pos 0 0 0\n  box 1 1 1\n  ik bone=high to=lantern\n')].map((p) => p.includes('pose')), [false, true, true]);
  // What each component is for is said in the source for `guide`; a built game does not carry the words.
  const defs = [...readFileSync(join(flat.out, 'engine/src/world.js'), 'utf8').matchAll(/^defineComponent\('[\w-]+',\s*(''|.)/gm)];
  assert.ok(defs.length > 20 && defs.every((m) => m[1] === "''"), 'a component still carries its description');
  // A component the game does not name is not defined in it (src/world.ts, marked); one it names is, without its part's module.
  // The 3D ones stay in every build (a 3D scene in a build without `3d` still runs).
  const defines = (b: { out: string }, n: string): boolean => readFileSync(join(b.out, 'engine/src/world.js'), 'utf8').includes(`defineComponent('${n}'`);
  const named = built(game([], { 'a.kiln': 'entity a\n  pos 0 0\n  box 1 1\n  impulse\n' }), 'a.kiln');
  assert.deepEqual([['eye', 'rigid', 'timer', 'car', 'parent'].map((n) => defines(flat, n)), defines(named, 'force'), named.parts, named.web], [[true, false, false, false, false], true, [], ['player.js']]);
  // The components of path finding go with the part `nav`: a game without it does not carry them, one with it does,
  // and a scene that names only a navlink or a navcost brings the part.
  const navDefs = (dir: string) => [...readFileSync(join(dir, 'engine/src/world.js'), 'utf8').matchAll(/^defineComponent\('(nav\w*)'/gm)].map((m) => m[1]);
  assert.deepEqual(navDefs(flat.out), []);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  pos 0 0\n  box 1 1\n  navlink b\n`), ['nav']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  pos 0 0\n  box 1 1\n  navcost 2\n`), ['nav']);
  const walker = built(game([], { 'walk.kiln': `entity w\n  pos 0 0\n  vel\n  box 1 1\n  nav goal 4\nentity goal\n  pos 8 8\n` }), 'walk.kiln');
  assert.ok(walker.parts.includes('nav') && walker.written.includes('engine/src/nav.js'), `walker: ${walker.parts}`);
  assert.deepEqual(navDefs(walker.out), ['nav', 'navcost', 'navlink']);
  // A part's line in the player goes with the part: a game without it does not ask for it, one with it does, and the
  // whole engine (a shared game's page runs on it) asks for every one.
  const player = readFileSync(join(flat.out, 'engine/web/player.js'), 'utf8');
  const asks = (dir: string): string[] => [...readFileSync(join(dir, 'engine/web/player.js'), 'utf8').matchAll(/import\('(\.[^']+)'\)/g)].map((m) => m[1]).sort();
  const always = ['../src/round.js', './audio.js', './particles.js', './view3.js'], parted = ['../src/car.js', '../src/clips.js', '../src/kin.js', '../src/nav.js', '../src/rules.js', './netplay.js'];
  assert.deepEqual(asks(flat.out), always);
  assert.deepEqual([asks(walker.out), asks(robot.out)].map((l) => parted.filter((f) => l.includes(f))), [['../src/nav.js'], robot.parts.includes('rules') ? ['../src/clips.js', '../src/rules.js'] : ['../src/clips.js']]);
  const whole = mkdtempSync(join(tmpdir(), 'kiln-whole-'));
  build(join(game([], { 'none.kiln': 'world hz=60\n' }), 'none.kiln'), whole, { edition: 'standard' });
  assert.deepEqual([...always, ...parted].filter((f) => !asks(whole).includes(f)), []);
  assert.ok(!/\bchanges\b|\bpanel\?\.|play\*\//.test(player), 'a built player carries the code only `play` runs');
  assert.match(readFileSync(root('web/player.ts'), 'utf8'), /\/\*play\*\/[^]*\/\*\/play\*\//, 'the source still has it');
  // The player without that code still parses.
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['--check', '--input-type=module'], { input: player, stdio: ['pipe', 'pipe', 'pipe'] });
  // What src/scene.ts keeps for lint (the prefab warnings) is marked /*play*/, which `build` drops the same way.
  assert.doesNotMatch(readFileSync(join(flat.out, 'engine/src/scene.js'), 'utf8'), /\btook\b|\.prefabs\b|play\*\//);

  const solid = built(game(['arena3d.kiln', 'gem.obj']), 'arena3d.kiln');
  assert.deepEqual([solid.parts, solid.web], [['3d'], ['gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.ok(solid.engineBytes <= BUDGET.lite3d, `3D Lite engine is ${solid.engineBytes} bytes, budget ${BUDGET.lite3d}`);
  assert.ok(solid.engineGzip <= GZIP.lite3d, `3D Lite engine sends ${solid.engineGzip} bytes gzipped, budget ${GZIP.lite3d}`);
  // 2026-12-22: what only a model or an environment map needs is left out of a game without: 3D Lite with a turned box went from
  // 52,636 to 51,220 gzipped. The budgets stay. (The reader of input files stays too: the tests replay in built pages.)
  const says = (b: { out: string }, f: string, what: RegExp): boolean => what.test(readFileSync(join(b.out, 'engine', f), 'utf8'));
  assert.deepEqual([says(solid, 'web/gpu.js', /addModel|mipLevelCount|environment/), says(solid, 'web/view3.js', /loadGltf|environment/)], [false, false]);
  // The camera's arm (2026-12-17): keeping clear of walls, easing, pointer lock and the keys' walk by a view turned off a quarter
  // are the part `arm` (web/arm.ts and what is marked /*arm*/), brought by an eye that names them.
  const arm = (line: string): boolean => usedParts('a.kiln', `entity a\n  pos 0 0 0\n  ${line}\n`).includes('arm');
  assert.deepEqual(['eye 0 -3 6', 'eye 0 -3 6 turn=90', 'eye 0 -3 6 drag=0', 'eye 0 -3 6 turn=45', 'eye 0 -3 6 wall=1', 'eye 0 -3 6 drag=2', 'eye 0 -3 6 ease=0.5'].map(arm), [false, false, false, true, true, true, true]);
  const mist = built(game(['mist3d.kiln']), 'mist3d.kiln');
  assert.ok(mist.parts.includes('arm') && mist.written.includes('engine/web/arm.js') && !solid.written.includes('engine/web/arm.js'), `mist3d: ${mist.parts}`);
  assert.deepEqual([solid, mist].map((b) => /requestPointerLock|walk /.test(readFileSync(join(b.out, 'engine/web/view3.js'), 'utf8') + readFileSync(join(b.out, 'engine/web/player.js'), 'utf8'))), [false, true]);

  const sparks = built(game(['level1.kiln', 'level2.kiln']), 'level1.kiln');
  assert.ok(!sparks.written.includes('engine/web/particles.js'), 'no particles, no particle part');
  const dusty = game(['level1.kiln', 'level2.kiln']);
  appendFileSync(join(dusty, 'level2.kiln'), 'entity dust\n  pos 1 1\n  particles rate=5\n');
  const spark = built(dusty, 'level1.kiln');
  assert.deepEqual([spark.parts.includes('particles'), spark.web.includes('particles.js')], [true, true]);
  assert.ok(spark.engineBytes <= BUDGET.lite2d, `2D Lite engine with particles is ${spark.engineBytes} bytes`);
  // What particles do beyond a coloured square (`to`, `grow`, `image`, `add`, `hit`, a 3D view) is marked `sparks` in
  // web/particles.ts: a game whose particles name none of them, in 2D, does not carry it; one that does carries it,
  // and is measured here for what it is.
  const plainDots = readFileSync(join(spark.out, 'engine/web/particles.js'), 'utf8');
  assert.ok(!spark.parts.includes('sparks') && !/sparks|lighter|drawImage|tileRows|boxes/.test(plainDots), 'plain particles carry no sparks');
  for (const more of ['to=red', 'grow=2', 'image=a.png', 'add=1', 'hit=0.5']) {
    const fancy = game(['level1.kiln', 'level2.kiln']);
    appendFileSync(join(fancy, 'level2.kiln'), `entity dust\n  pos 1 1\n  particles rate=5 ${more}\n`);
    assert.ok(built(fancy, 'level1.kiln').parts.includes('sparks'), more);
  }
  const lit = game(['level1.kiln', 'level2.kiln']);
  appendFileSync(join(lit, 'level2.kiln'), 'entity dust\n  pos 1 1\n  particles rate=5 to=red grow=2 image=sprite add=1 hit=0.5\n  sprite @ white a.png\n');
  const shown = built(lit, 'level1.kiln'), fancyDots = readFileSync(join(shown.out, 'engine/web/particles.js'), 'utf8');
  assert.ok(shown.parts.includes('sparks') && /lighter/.test(fancyDots) && /drawImage/.test(fancyDots) && /tileRows/.test(fancyDots) && /boxes/.test(fancyDots) && !/\/\*\/?sparks/.test(fancyDots));
  assert.ok(shown.engineBytes - spark.engineBytes < 3300, `the part sparks is ${shown.engineBytes - spark.engineBytes} bytes (2D with sparks and sound: ${shown.engineBytes})`);
  for (const f of [plainDots, fancyDots]) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: f, stdio: ['pipe', 'pipe', 'pipe'] });
  // Particles in a 3D view are drawn by it too.
  assert.ok(built(game(['arena3d.kiln', 'gem.obj'], { 'dots.kiln': 'entity tap\n  pos 0 0\n  particles rate=5\n' }), 'arena3d.kiln').parts.includes('sparks'));

  // Saves, globals and going back to a scene left (`save`, `global`, `stay`) are the part `stay`: src/stay.js and the
  // player's hooks into it (marked), which a game without them does not carry.
  assert.deepEqual(['save tally', 'global', 'stay'].map((c) => usedParts('a.kiln', `entity a\n  tally coin\n  ${c}\n`)), [['stay'], ['stay'], ['stay']]);
  assert.deepEqual(usedParts('a.ts', `export const pre = (w) => w.add(0, 'save', { what: 'pos' });`), ['stay']);
  assert.ok(!flat.parts.includes('stay') && !flat.written.includes('engine/src/stay.js') && !/stay\.|localStorage/.test(player), 'a game without them carries none of it');
  const kept = built(game(['level1.kiln'], { 'level2.kiln': readFileSync(root('examples/level2.kiln'), 'utf8').replace('  keep tally\n', '  keep tally\n  save tally on=win\n  global\n') }), 'level1.kiln');
  const stayJs = readFileSync(join(kept.out, 'engine/src/stay.js'), 'utf8'), stayPlayer = readFileSync(join(kept.out, 'engine/web/player.js'), 'utf8');
  assert.ok(kept.parts.includes('stay') && /localStorage/.test(stayPlayer) && /stay\.js'\)/.test(stayPlayer) && !/\/\*\/?stay\*\//.test(stayPlayer), `with them: ${kept.parts}`);
  for (const f of [stayJs, stayPlayer]) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: f, stdio: ['pipe', 'pipe', 'pipe'] });
  assert.ok(stayJs.includes("defineComponent('save',''"), 'its components go without their words too');
  // 2026-12-16: the part is 3,094 bytes (gzip 1,326): 2D with it 93,767 (gzip 35,520) against 90,673 (34,194) without,
  // inside the 2D byte budget; its transfer is above the 2D gzip budget, which is for a game without parts. The budgets stay.
  const quiet = built(game([], { 'a.kiln': 'entity hud\n  tally coin\n  global\n' }), 'a.kiln');
  assert.ok(quiet.engineBytes <= BUDGET.lite2d && quiet.engineGzip <= GZIP.lite2d + 1_300, `2D Lite with stay is ${quiet.engineBytes} bytes (gzip ${quiet.engineGzip})`);
  assert.ok(kept.engineBytes - built(game(['level1.kiln', 'level2.kiln']), 'level1.kiln').engineBytes < 3_400, 'the part stay');

  // Menus (src/ui.ts: grids, wrapped text, focus, sliders, fields, themes) are the part `ui`, and the light and dark edge of a
  // control under the pointer or held down is the part `hover` (marked in the player), which a button brings alone.
  // A field brings its caret too (`caret`, marked in src/ui.ts, 2026-12-17).
  assert.deepEqual(['grid', 'in menu', 'wrap 3', 'focus', 'slider', 'field', 'theme hover=red'].map((c) => usedParts('a.kiln', `entity a\n  ${c}\n`)), [...Array(5).fill(['ui', 'hover']), ['ui', 'caret', 'hover'], ['ui', 'hover']]);
  assert.deepEqual([usedParts('a.kiln', 'entity a\n  button go\n'), usedParts('a.ts', "w.add(id, 'focus', {})"), usedParts('a.kiln', 'entity a\n  label in_the_grid\n')], [['hover'], ['ui', 'hover'], []]);
  assert.ok(!flat.parts.includes('ui') && !flat.written.includes('engine/src/ui.js') && !/ui\.js|\bhx\b|strokeRect/.test(player), 'a game without them carries none of it');
  const tapped = built(game(['title.kiln']), 'title.kiln'), tappedPlayer = readFileSync(join(tapped.out, 'engine/web/player.js'), 'utf8');
  assert.ok(tapped.parts.join() === 'hover' && /\bhx\b/.test(tappedPlayer) && !/ui\.js|\/\*\/?(ui|hover)\*\//.test(tappedPlayer), `a button: ${tapped.parts}`);
  const menu = built(game([], { 'm.kiln': 'entity m\n  pin center\n  grid\nentity a\n  in m\n  box 4 1\n  label Go\n  button go\n  focus\n' }), 'm.kiln');
  const uiJs = readFileSync(join(menu.out, 'engine/src/ui.js'), 'utf8'), menuPlayer = readFileSync(join(menu.out, 'engine/web/player.js'), 'utf8'), menuSim = readFileSync(join(menu.out, 'engine/src/sim.js'), 'utf8');
  assert.deepEqual(menu.parts, ['hover', 'ui']);
  assert.ok(/ui\.js'\)/.test(menuPlayer) && /ui\.step/.test(menuSim) && !/ui\.step/.test(readFileSync(join(flat.out, 'engine/src/sim.js'), 'utf8')) && uiJs.includes("defineComponent('grid',''"));
  for (const f of [uiJs, menuPlayer, menuSim, tappedPlayer]) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: f, stdio: ['pipe', 'pipe', 'pipe'] });
  // 2026-12-16: `hover` was 880 bytes (797 after 2026-12-17) (2D with a button 91,613 against 90,733), `ui` with it 13,596 (2D 104,329, gzip 39,220):
  // above the 2D budget, which is for a game without parts; the Standard build of the examples (none has a menu) carries `hover` only.
  assert.ok(tapped.engineBytes - flat.engineBytes < 1_000, `the part hover is ${tapped.engineBytes - flat.engineBytes} bytes`);
  assert.ok(menu.engineBytes - flat.engineBytes < 14_000, `the parts ui and hover are ${menu.engineBytes - flat.engineBytes} bytes`);
  // Capsules (`round` on a box that is not square) and polygons by their corners that a `rot` turns are the part `capsule`
  // (2026-12-16): what in src/round.ts and the player (marked) cuts an outline into circles, boxes and convex pieces. A game
  // with circles, boxes, `poly turned` and unturned polygons carries round.js without it. 2026-12-16: the part is 6,394
  // bytes (gzip 2,201): 126,867 with it against 120,473 for a game with a ball; the 2D build without outlines is 90,719.
  // 2026-12-17: 6,597, with what joins round.ts to turnbox.ts (the hooks it fills in `ext`).
  assert.deepEqual(['box 2 2\n  round', 'box 2 1\n  round', 'box 2 1\n  poly 0,0,2,0,0,1\n  rot 30', 'box 2 1\n  poly turned\n  rot 30', 'box 2 1\n  poly 0,0,2,0,0,1\nentity b\n  rot 30']
    .map((c) => usedParts('a.kiln', `entity a\n  ${c}\n`)), [['round'], ['round', 'capsule'], ['round', 'capsule'], ['round'], ['round']]);
  const ball = built(game([], { 'a.kiln': 'entity a\n  pos 0 0\n  box 1 1\n  vel 1 0\nentity b\n  pos 3 0\n  box 1 1\n  round\n' }), 'a.kiln');
  const pill = built(game([], { 'a.kiln': 'entity a\n  pos 0 0\n  box 1 1\n  vel 1 0\nentity b\n  pos 3 0\n  box 2 1\n  round\n' }), 'a.kiln');
  const js = (b: typeof ball, f: string): string => readFileSync(join(b.out, `engine/${f}`), 'utf8');
  assert.deepEqual([ball.parts, pill.parts], [['round', 'turnbox'], ['capsule', 'round', 'turnbox']]);
  assert.deepEqual([/partStop|roundRect|capsule\*/.test(js(ball, 'src/round.js') + js(ball, 'src/turnbox.js') + js(ball, 'web/player.js')), /partStop/.test(js(pill, 'src/round.js')), /roundRect/.test(js(pill, 'web/player.js'))], [false, true, true]);
  assert.ok(!/roundRect/.test(player), 'a game without outlines does not carry it either');
  for (const b of [ball, pill]) for (const f of ['src/round.js', 'src/turnbox.js', 'web/player.js']) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: js(b, f), stdio: ['pipe', 'pipe', 'pipe'] });
  assert.ok(pill.engineBytes - ball.engineBytes < 6_600, `the part capsule is ${pill.engineBytes - ball.engineBytes} bytes`);
  // Not the part `shapes` (rigid bodies shaped by a model): the two once shared the name, and a capsule carried the OBJ reader.
  assert.ok(!existsSync(join(pill.out, 'engine/src/shapes.js')), 'a capsule does not bring src/shapes.ts');

  // Samples and music are a part too: a scene with `sound` brings it, and its files go along.
  const loud = built(game(['level1.kiln', 'level2.kiln', 'coin.wav', 'door.wav', 'tune.wav']), 'level1.kiln');
  assert.deepEqual([loud.parts, loud.web], [['audio'], ['audio.js', 'player.js']]);
  assert.ok(loud.written.includes('game/tune.wav'));
  assert.ok(loud.engineBytes - flat.engineBytes < 1500, `the audio part is ${loud.engineBytes - flat.engineBytes} bytes`);
  // What sound does beyond a sample per event and one looping track (a sample's own volume, pitch, spread, bus and place,
  // tracks changed on events, fades, the track handed to the next scene) is marked `mix` in web/audio.ts and the player:
  // a game whose sound line names none of it does not carry it; one that does carries it, and is measured here with particles.
  const plainAudio = readFileSync(join(loud.out, 'engine/web/audio.js'), 'utf8'), plainPlayer = readFileSync(join(loud.out, 'engine/web/player.js'), 'utf8');
  assert.ok(!loud.parts.includes('mix') && !/mix\*|noise|StereoPanner|linearRamp|playbackRate|buses/.test(plainAudio) && !/music\(\)|\.leave\(|\.place\(/.test(plainPlayer), 'plain sound carries no mix');
  const mixed = (more: string, extra: Record<string, string> = {}) => {
    const dir = game(['level1.kiln', 'level2.kiln', 'coin.wav', 'door.wav', 'tune.wav'], extra);
    appendFileSync(join(dir, 'level2.kiln'), `entity dust\n  pos 1 1\n  particles rate=5\nentity loud\n  sound ${more}\n`);
    return built(dir, 'level1.kiln');
  };
  for (const more of ['coin:coin.wav@0.5', 'coin:coin.wav^1.5', 'coin:coin.wav~0.1', 'coin:coin.wav#ui buses=ui:1', 'coin:coin.wav!', 'tracks=boss:tune.wav', 'buses=ui:0.5', 'coin:coin.wav fade=1']) {
    assert.ok(mixed(more).parts.includes('mix'), more);
  }
  assert.ok(!mixed('coin:coin.wav music=tune.wav vol=0.5 mvol=0.4').parts.includes('mix'), 'volumes of the whole and a track are not mix');
  assert.ok(mixed('coin:coin.wav', { 'loud.ts': `export default (k) => k.system('post', (w) => w.set(0, 'sound', 'fade', 1));\n` }).parts.includes('mix'), 'a script that names sound may set its fields');
  const dots = mixed(''), full = mixed('coin:coin.wav@0.5^1.5~0.1#ui! tracks=boss:tune.wav,over:- buses=ui:0.5 fade=1');
  assert.ok(dots.parts.includes('audio') && !dots.parts.includes('mix') && dots.engineBytes <= BUDGET.lite2d, `2D with particles and sound: ${dots.engineBytes}`);
  const fullAudio = readFileSync(join(full.out, 'engine/web/audio.js'), 'utf8'), fullPlayer = readFileSync(join(full.out, 'engine/web/player.js'), 'utf8');
  assert.ok(full.parts.includes('mix') && [/noise/, /StereoPanner/, /linearRamp/, /playbackRate/, /buses/].every((re) => re.test(fullAudio)) && /music\(\)/.test(fullPlayer) && /\.leave\(/.test(fullPlayer) && /\.place\(/.test(fullPlayer) && !/\/\*\/?mix/.test(fullAudio + fullPlayer));
  assert.ok(full.engineBytes - dots.engineBytes < 3700, `the part mix is ${full.engineBytes - dots.engineBytes} bytes (2D with particles, sound and mix: ${full.engineBytes})`);
  for (const f of [plainAudio, plainPlayer, fullAudio, fullPlayer]) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: f, stdio: ['pipe', 'pipe', 'pipe'] });

  // Gamepads in full (analog values, remapping, rumble, a pad per player, the page's buttons) are the part `pad`:
  // src/pad.ts, and what is marked in world.ts, sim.ts and the player. A game without a `pad` carries none of it.
  const padless = ['player.js', 'sim.js', 'world.js'].map((f) => readFileSync(join(dots.out, `engine/${f === 'player.js' ? 'web' : 'src'}/${f}`), 'utf8'));
  assert.ok(!dots.parts.includes('pad') && !dots.written.includes('engine/src/pad.js') && !/makePad|rumble|'~'|\/\*\/?pad/.test(padless.join('')), 'no pad, no pad part');
  const padded = mixed('', { 'pad.kiln': 'entity hero\n  pos 1 1\n  box 1 1\n  vel\n  ctrl 4\n  pad map=a:2,pause:9 rumble=coin:0.8:0.3\n' });
  const withPad = ['web/player.js', 'src/sim.js', 'src/world.js', 'src/pad.js'].map((f) => readFileSync(join(padded.out, `engine/${f}`), 'utf8'));
  assert.ok(padded.parts.includes('pad') && /makePad/.test(withPad[0]) && /'~'/.test(withPad[1]) && /'pad'/.test(withPad[2]) && /dual-rumble/.test(withPad[3]) && !/\/\*\/?pad/.test(withPad.join('')));
  assert.ok(mixed('', { 'p.ts': `export default (k) => k.system('post', (w) => { for (const id of w.query('pad')) w.get(id, 'pad').map = 'a:3'; });\n` }).parts.includes('pad'), 'a script that names pad');
  assert.ok(padded.engineBytes - dots.engineBytes < 4600, `the part pad is ${padded.engineBytes - dots.engineBytes} bytes (2D with particles, sound and pad: ${padded.engineBytes})`);
  for (const f of withPad) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: f, stdio: ['pipe', 'pipe', 'pipe'] });

  // A script can add `eye` while the game runs, so naming it in a script is enough; a model file is enough for the reader.
  const scripted = built(game(['maze.kiln', 'crate.glb'], { 'cam.ts': `export default (k) => k.system('post', (w) => w.add(0, 'eye', { x: 0, y: 0, z: 0, fov: 55 }));\n` }), 'maze.kiln');
  assert.deepEqual([scripted.parts, scripted.web], [['3d', 'gltf'], ['gl.js', 'gltf.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.ok(!scripted.written.some((f) => f.startsWith('engine/backends/')));

  // Glow (`sky bloom=`) is the part `post`; a 3D game without it does not carry it.
  const glow = built(game(['glow3d.kiln', 'orbs.glb']), 'glow3d.kiln');
  assert.deepEqual([glow.parts, glow.web], [['3d', 'gltf', 'post'], ['gl.js', 'gltf.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'post.js', 'view3.js']]);
  assert.ok(!solid.web.includes('post.js'));
  // So is the occlusion (`sky ao=`), in the same part.
  const shade = built(game(['nook3d.kiln']), 'nook3d.kiln');
  assert.deepEqual([shade.parts, shade.web], [['3d', 'post'], ['gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'post.js', 'view3.js']]);
  // And temporal upscaling (`sky taa=`).
  const fence = built(game(['fence3d.kiln']), 'fence3d.kiln');
  assert.deepEqual([fence.parts, fence.web], [['3d', 'post'], ['gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'post.js', 'view3.js']]);
  // The environment map's backdrop (`sky env=`) is the part `env`.
  const studio = built(game(['gallery3d.kiln', 'studio.env.png', 'crate.glb']), 'gallery3d.kiln');
  assert.ok(studio.parts.includes('env') && studio.web.includes('sky.js') && !solid.web.includes('sky.js') && !glow.web.includes('sky.js'));
  // Cascaded sun shadows (`sky cascades=`, 2 or more) are the part `cascade`; cascades=1 is the one map every 3D game has.
  const avenue = built(game(['avenue3d.kiln']), 'avenue3d.kiln');
  assert.deepEqual([avenue.parts, avenue.web], [['3d', 'cascade'], ['cascade.js', 'gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.ok(!solid.web.includes('cascade.js') && !glow.web.includes('cascade.js'));
  // Clustered lighting (`sky lamps=`, 1 or more) is the part `cluster`.
  const square = built(game(['lanterns3d.kiln']), 'lanterns3d.kiln');
  assert.deepEqual([square.parts, square.web], [['3d', 'cluster'], ['cluster.js', 'gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.ok(!solid.web.includes('cluster.js') && !avenue.web.includes('cluster.js'));
  // Culling on the GPU (`sky cull=1`) is the part `cull`.
  const orchard = built(game(['orchard3d.kiln']), 'orchard3d.kiln');
  assert.deepEqual([orchard.parts, orchard.web], [['3d', 'cull'], ['cull.js', 'gl.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.ok(!solid.web.includes('cull.js') && !square.web.includes('cull.js'));
  // Levels of detail (`sky lod=`) are no module: each model goes with its `.lod`, made by build (src/lod.ts).
  const field = built(game(['boulders3d.kiln', 'rock.glb', 'crate.glb']), 'boulders3d.kiln');
  assert.deepEqual([field.parts, field.web], [['3d', 'cull', 'gltf', 'lod'], ['cull.js', 'gl.js', 'gltf.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.deepEqual(field.written.filter((f) => f.endsWith('.lod')).sort(), ['game/crate.glb.lod', 'game/rock.glb.lod']);
  assert.deepEqual(new Uint8Array(readFileSync(join(field.out, 'game/rock.glb.lod'))), lodOf(root('examples/rock.glb')));
  assert.ok(!studio.written.some((f) => f.endsWith('.lod')), 'without sky lod no model has levels');
  // Compressed textures (`sky vram=`) are no module either: each model goes with a `.bc` and an `.etc2` (src/vram.ts), and
  // what the renderer and the 3D view do with them (marked /*vram*/) goes only to a game that has them.
  const depot = built(game(['depot3d.kiln', 'crate.glb', 'totem.gltf', 'totem.bin', 'totem.png', 'totem_n.png', 'ball.glb']), 'depot3d.kiln');
  assert.deepEqual([depot.parts, depot.web], [['3d', 'gltf', 'vram'], ['gl.js', 'gltf.js', 'gpu.js', 'graph.js', 'mesh.js', 'player.js', 'view3.js']]);
  assert.deepEqual(depot.written.filter((f) => /\.(bc|etc2)$/.test(f)).sort(), ['bc', 'etc2'].flatMap((e) => ['ball.glb', 'crate.glb', 'totem.gltf'].map((m) => `game/${m}.${e}`)).sort());
  for (const e of ['bc', 'etc2'] as const) assert.deepEqual(new Uint8Array(readFileSync(join(depot.out, `game/totem.gltf.${e}`))), vramOf(root('examples/totem.gltf'), e));
  const has = (b: typeof depot, f: string, s: string): boolean => readFileSync(join(b.out, `engine/web/${f}`), 'utf8').includes(s);
  assert.deepEqual([has(depot, 'gpu.js', 'texture-compression-bc'), has(depot, 'gpu.js', 'image.packed'), has(depot, 'view3.js', 'addVram'), has(depot, 'gltf.js', 'addVram')], [true, true, true, true]);
  for (const b of [solid, studio]) assert.deepEqual([has(b, 'gpu.js', 'texture-compression'), has(b, 'gpu.js', '.packed'), has(b, 'view3.js', 'addVram'), has(b, 'view3.js', 'vram*')], [false, false, false, false], 'without sky vram');
  assert.ok(!has(studio, 'gltf.js', 'addVram') && !studio.written.some((f) => /\.(bc|etc2)$/.test(f)));
  const { execFileSync: run } = await import('node:child_process');
  for (const b of [depot, studio]) for (const f of ['gpu.js', 'view3.js', 'gltf.js']) run(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(b.out, `engine/web/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
  // Compressed buffer views (EXT_/KHR_meshopt_compression) are the part `meshopt`, brought by a model that says it uses them:
  // its decoder (web/meshopt.ts) and what fetches it in the glTF reader (marked /*meshopt*/) go only to such a game.
  const { modelParts } = await import('../src/build.ts');
  const khr = new TextEncoder().encode('{"asset":{"version":"2.0"},"extensionsUsed":["KHR_meshopt_compression"]}');
  assert.deepEqual([...['rock.meshopt.glb', 'rock.glb', 'totem.gltf'].map((f) => modelParts(readFileSync(root(`examples/${f}`)))), modelParts(khr), modelParts(new Uint8Array(3))],
    [['gltf', 'meshopt'], ['gltf'], ['gltf'], ['gltf', 'meshopt'], ['gltf']]);
  const packed = built(game(['gallery3d.kiln', 'studio.env.png', 'crate.glb', 'rock.meshopt.glb']), 'gallery3d.kiln');
  assert.deepEqual([packed.parts.includes('meshopt'), packed.web.includes('meshopt.js'), has(packed, 'gltf.js', "import('./meshopt.js')")], [true, true, true]);
  for (const b of [solid, studio, field, depot]) assert.deepEqual([b.parts.includes('meshopt'), b.web.includes('meshopt.js'), b.web.includes('gltf.js') && has(b, 'gltf.js', 'meshopt')], [false, false, false], 'no model with compressed views');
  for (const f of ['gltf.js', 'meshopt.js']) run(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(packed.out, `engine/web/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
  // Vertex colours (`tint`) and points and lines (`lines`) are left out of a game whose models have none.
  assert.deepEqual([packed.parts.includes('tint'), packed.parts.includes('lines'), has(packed, 'gltf.js', 'COLOR_0'), has(packed, 'gltf.js', 'thicken'), has(packed, 'gpu.js', 'tint')], [false, false, false, false, false]);
  for (const f of ['gltf.js', 'gpu.js']) run(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(packed.out, `engine/web/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });

  if (!existsSync(root('backends/rapier/node_modules'))) return; // the optional backend is not installed
  const all = built(root('examples'), 'tumble3d.kiln');
  assert.deepEqual(all.parts, ['3d', 'arm', 'audio', 'cascade', 'clips', 'cluster', 'cull', 'env', 'gltf', 'hover', 'lod', 'meshopt', 'parent', 'pose', 'post', 'rapier', 'round', 'rules', 'turnbox', 'turned', 'vram']);
  assert.ok(all.engineBytes <= BUDGET.standard, `Standard engine is ${all.engineBytes} bytes, budget ${BUDGET.standard}`);
});

// 2026-12-17: a box that rot or quat turns brings round.ts only where something meets it as turned (sim.ts `outlined`,
// build.ts `turnedMet`): it stands still or is carried and is solid, a trigger, or what a trigger looks for. Since #206 every
// game that turned a box carried the part; reach3d (a reed turned for show) and tumble3d (rigid bodies, the backend's) do not.
test('build: a box turned for show does not bring round; one something meets as turned does', async () => {
  const { build, turnedMet } = await import('../src/build.ts');
  const { parseScene } = await import('../src/scene.ts');
  const { outlined } = await import('../src/sim.ts');
  const { copyFileSync, existsSync } = await import('node:fs');
  const head = 'world hz=60 gravity=0,30\nentity pilot\n  pos 0 -2 0\n  box 1 2 1\n  vel\n  body\n  ctrl 5 0 xz\n  eye 0 -7 9\nentity floor\n  pos -5 0 -5\n  box 20 1 20\n  solid\n';
  const turned = (lines: string, name = 'slab'): string => `entity ${name}\n  pos 4 -1 1\n  box 2 0.4 1.6\n  ${lines.trim().split('\n').join('\n  ')}\n`;
  const cases: [scene: string, script: string, round: boolean][] = [
    [turned('rot 25 axis=y') + turned('quat sx=40 sy=70', 'tumbler') + turned('rot spin=120 axis=y', 'top'), '', false],
    [turned('rot 25 axis=y\nsolid'), '', true],
    [turned('quat sy=180\ntrigger pilot got'), '', true],
    [turned('rot 25 axis=y') + 'entity gate\n  pos 9 -1 0\n  box 1 1 1\n  trigger slab hit\n', '', true],
    [turned('rot 25 axis=y\ntag plank') + 'entity gate\n  pos 9 -1 0\n  box 1 1 1\n  trigger #plank hit\n', '', true],
    [turned('rot 25 axis=y') + 'entity gate\n  pos 9 -1 0\n  box 1 1 1\n  trigger pilot hit\n', '', false],
    [turned('rot 25 axis=y\nsolid\nvel'), '', false],
    [turned('rot 25 axis=y\nsolid\nvel'), "export const pre = (w) => w.remove(1, 'vel');", true],
    [turned('quat 0.2 0.1 0 0.97\nsolid\nrigid'), '', false],
    ['', "export const pre = (w) => w.add(0, 'rot', { angle: 30 });", true],
    [turned('rot 25 axis=y'), "export const pre = (w) => w.add(2, 'solid', {});", true],
  ];
  const got = cases.map(([scene, script]) => turnedMet([['a.kiln', head + scene], ...(script ? [['a.ts', script] as [string, string]] : [])]));
  assert.deepEqual(got, cases.map((c) => c[2]));
  // The step reads the same from the world: round.ts is asked only where the folder brings it.
  assert.deepEqual(cases.filter(([, s]) => !s).map(([scene]) => outlined(parseScene(head + scene).world)), cases.filter(([, s]) => !s).map((c) => c[2]));

  // Built, with the 3D renderer: the box turned for show goes without src/turnbox.js, and the turned solid brings it
  // (without src/round.js: nothing is round, 2026-12-17).
  const make = (text: string): { parts: string[]; engineBytes: number } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    writeFileSync(join(dir, 'a.kiln'), text);
    return build(join(dir, 'a.kiln'), mkdtempSync(join(tmpdir(), 'kiln-out-')));
  };
  const show = make(head + cases[0][0]), met = make(head + cases[1][0]);
  assert.deepEqual([show.parts, met.parts], [['3d', 'turned'], ['3d', 'turnbox', 'turned']]);
  assert.ok(met.engineBytes - show.engineBytes > 20_000, `turnbox is ${met.engineBytes - show.engineBytes} bytes`);
  const example = (scene: string, files: string[]): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    for (const f of [scene, ...files]) copyFileSync(root(`examples/${f}`), join(dir, f));
    return build(join(dir, scene), mkdtempSync(join(tmpdir(), 'kiln-out-'))).parts;
  };
  assert.ok(!example('reach3d.kiln', ['bend.glb']).includes('turnbox'), 'reach3d turns a reed nothing meets');
  // orrery3d's gem is a trigger a quat spins: it is met turned, so the game keeps the part.
  assert.ok(example('orrery3d.kiln', []).includes('turnbox'));
  if (existsSync(root('backends/rapier/node_modules'))) assert.ok(!example('tumble3d.kiln', ['crate.glb', 'ball.glb']).includes('turnbox'), 'tumble3d turns only rigid bodies');
});

// 2026-12-17: turned boxes are src/turnbox.ts, apart from circles and polygons (src/round.ts, which builds on it). A game
// whose turned boxes are met but that has nothing round and no polygon carries turnbox.js alone: crane3d and orrery3d (a
// gem a quat spins, a trigger), gallery3d (a solid crate rot 25), roll3d (a solid ramp rot -20; its balls are rigid). One
// with a round ball as well carries both. Before, all of them carried round.js (about 30,000 bytes).
test('build: turned boxes without anything round carry turnbox.js, not round.js', async () => {
  const { build } = await import('../src/build.ts');
  const { copyFileSync, existsSync } = await import('node:fs');
  const make = (files: string[], extra: Record<string, string> = {}): { parts: string[]; written: string[]; engineBytes: number } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    for (const f of files) copyFileSync(root(`examples/${f}`), join(dir, f));
    for (const [f, text] of Object.entries(extra)) writeFileSync(join(dir, f), text);
    return build(join(dir, files[0] ?? Object.keys(extra)[0]), mkdtempSync(join(tmpdir(), 'kiln-out-')));
  };
  const games: [string, string[]][] = [['crane3d.kiln', ['gem.obj']], ['orrery3d.kiln', ['gem.obj', 'spire.obj']], ['gallery3d.kiln', ['studio.env.png', 'crate.glb']]];
  if (existsSync(root('backends/rapier/node_modules'))) games.push(['roll3d.kiln', []]);
  for (const [scene, files] of games) {
    const b = make([scene, ...files]);
    assert.deepEqual([b.parts.includes('round'), b.written.includes('engine/src/round.js'), b.written.includes('engine/src/turnbox.js')], [false, false, true], `${scene}: ${b.parts}`);
  }
  const head = 'world hz=60 gravity=0,30\nentity pilot\n  pos 0 -2 0\n  box 1 2 1\n  vel\n  body\n  ctrl 5 0 xz\n  eye 0 -7 9\nentity slab\n  pos 4 -1 1\n  box 2 0.4 1.6\n  rot 25 axis=y\n  solid\n';
  const alone = make([], { 'a.kiln': head }), ball = make([], { 'a.kiln': head + 'entity ball\n  pos 8 -1 0\n  box 1 1 1\n  round\n  solid\n' });
  assert.deepEqual([alone.parts, ball.parts], [['3d', 'turnbox', 'turned'], ['3d', 'round', 'turnbox', 'turned']]);
  assert.deepEqual(['src/round.js', 'src/turnbox.js'].map((f) => [alone, ball].map((b) => b.written.includes(`engine/${f}`))), [[false, true], [true, true]]);
  assert.ok(ball.engineBytes - alone.engineBytes > 6_000, `round on turnbox is ${ball.engineBytes - alone.engineBytes} bytes`);
});

test('build: a part named only in a script comment is not shipped; one named in code or a scene is', async () => {
  const { usedParts } = await import('../src/build.ts');
  assert.deepEqual(['cascades=1', 'cascades=0', 'cascades=4', 'cascades=02', 'cascades=10'].map((c) => usedParts('a.kiln', `entity s\n  sky ${c}\n`)), [[], [], ['cascade'], ['cascade'], ['cascade']]);
  // Named clips: a clip on an anim line, written by name or in its place, or the action anim:.
  assert.deepEqual(['anim 4', 'anim 4 clips=run:0-3', 'anim 4 8 0 1 0 run:0-3', 'anim 4\n  timer 1 go anim:hit'].map((a) => usedParts('a.kiln', `entity s\n  ${a}\n`)), [[], ['clips'], ['clips'], ['rules', 'clips']]);
  assert.deepEqual([usedParts('a.ts', "w.set(id, 'anim', { clips: 'x:0' })"), usedParts('a.ts', "w.get(id, 'anim')")], [['clips'], []]);
  // Crossfades: fade= on a clip line, or a script that names fade.
  assert.deepEqual(['clip bend', 'clip bend fade=0.3', 'clip bend 1 0 1 0.3'].map((c) => usedParts('a.kiln', `entity s\n  ${c}\n`)), [[], ['pose'], ['pose']]);
  assert.deepEqual([usedParts('a.ts', "w.get(id, 'clip').fade = 0.3"), usedParts('a.ts', "w.get(id, 'clip').name = 'run'")], [['pose'], []]);
  assert.deepEqual(['lamps=0', 'lamps=1', 'lamps=0256'].map((c) => usedParts('a.kiln', `entity s\n  sky ${c}\n`)), [[], ['cluster'], ['cluster']]);
  assert.deepEqual(['lod=0', 'lod=1', 'lod=02'].map((c) => usedParts('a.kiln', `entity s\n  sky ${c}\n`)), [[], ['lod'], ['lod']]);
  assert.deepEqual(['vram=0', 'vram=1', 'vram=01'].map((c) => usedParts('a.kiln', `entity s\n  sky ${c}\n`)), [[], ['vram'], ['vram']]);
  assert.deepEqual(usedParts('cam.ts', `// one day: w.add(0, 'eye', {})\n/* 'sound' too */\nexport default (k) => {};\n`), []);
  assert.deepEqual(usedParts('cam.ts', `export default (k) => k.system('post', (w) => w.add(0, 'eye', { x: 0 }));\n`), ['3d']);
  assert.deepEqual(usedParts('cam.ts', `const s = "// 'nav' in a string is code";\nexport default (k) => {};\n`), ['nav']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  pos 0 0\n  sound coin.wav\n  timer 5\n`), ['audio', 'rules']);
  assert.deepEqual(['coin:a.wav music=b.wav vol=0.5', 'coin:a.wav!', 'coin:a.wav@0.5,hit:b.ogg', 'on=coin:a.wav^2', 'coin:a.wav fade=0.5', 'tracks=x:b.ogg'].map((o) => usedParts('a.kiln', `entity a\n  sound ${o}\n`)), [['audio'], ['audio', 'mix'], ['audio', 'mix'], ['audio', 'mix'], ['audio', 'mix'], ['audio', 'mix']]);
  assert.deepEqual(usedParts('a.ts', "w.get(0, 'sound')"), ['audio', 'mix']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  pos 0 0\n  trigger door reset:here\n`), ['rules']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  sky #000 bloom=1.5\n`), ['post']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  sky #000 bloom=0\n`), []);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  sky #000 ao=1\n`), ['post']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  sky #000 ao=0 bloom=0\n`), []);
  assert.deepEqual(usedParts('shade.ts', `export default (k) => k.system('post', (w) => w.set(0, 'sky', 'ao', 1));\n`), ['post']);
  assert.deepEqual(usedParts('a.kiln', `entity a\n  sky env=studio.env.png\n`), ['env']);
  assert.deepEqual(usedParts('glow.ts', `export default (k) => k.system('post', (w) => w.set(0, 'sky', 'bloom', 1));\n`), ['post']);
});

// 2026-12-17: turning in 3D (`quat`, and `rot` in a scene with an eye) is Lite where it needs only the part `turned`: a box
// turned for show (arena3d with a spinner: 132,935 bytes against 132,363 without, budget 137,200). A turned box that
// something meets turned (solid, a trigger or what one looks for) needs the part `turnbox` as well (156,305 on arena3d,
// 19,105 over the budget), so it stays Standard, and `check --edition lite` says why. Edition and build read the game
// the same way (build.ts `turnedRead`).
test('edition: turning in 3D for show is Lite and fits the Lite 3D budget; a turned box met turned is Standard', async () => {
  const { build, turnedMet } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { copyFileSync } = await import('node:fs');
  const arena = readFileSync(root('examples/arena3d.kiln'), 'utf8');
  const make = (scene: string): { dir: string; b: { parts: string[]; engineBytes: number; engineGzip: number } } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-rot3d-'));
    for (const f of ['gem.obj', 'spire.obj']) copyFileSync(root(`examples/${f}`), join(dir, f));
    writeFileSync(join(dir, 'arena3d.kiln'), scene);
    return { dir, b: build(join(dir, 'arena3d.kiln'), mkdtempSync(join(tmpdir(), 'kiln-out-'))) };
  };
  const entity = (lines: string): string => `entity spinner\n  pos 2 -3 2\n  box 1 1 1\n  ${lines.split('\n').join('\n  ')}\n  sprite color=orchid\n`;
  const base = make(arena).b;
  for (const turn of ['quat sx=40 sy=70 sz=15', 'quat 0.25882 0 0 0.96593', 'rot spin=120 axis=y']) {
    const scene = arena + entity(turn), { dir, b } = make(scene);
    const r = await command('check', { file: join(dir, 'arena3d.kiln'), edition: 'lite' });
    assert.equal(r.code, 0, `${turn}:\n${r.text}`);
    assert.match(r.text, / edition=lite /);
    assert.deepEqual([base.parts, b.parts], [['3d'], ['3d', 'turned']], turn);
    assert.ok(b.engineBytes <= BUDGET.lite3d && b.engineGzip <= GZIP.lite3d, `${turn}: ${b.engineBytes} bytes (gzip ${b.engineGzip}), budget ${BUDGET.lite3d} (${GZIP.lite3d})`);
    // A quat brings the sines and the turning by a quaternion too, which every game carried until 2026-12-22 (the mark `quat`).
    assert.ok(b.engineBytes - base.engineBytes < (turn.startsWith('quat') ? 3_000 : 1_000), `${turn}: turning is ${b.engineBytes - base.engineBytes} bytes`);
  }
  // Met turned: Standard, with why, and the build carries turnbox (over the Lite 3D budget).
  for (const [turn, line] of [['quat 0.25882 0 0 0.96593\nsolid', 'quat'], ['quat sy=90\ntrigger hero hit', 'quat'], ['rot 25 axis=y\nsolid', 'rot']]) {
    const scene = arena + entity(turn), { dir, b } = make(scene);
    const r = await command('check', { file: join(dir, 'arena3d.kiln'), edition: 'lite' });
    assert.equal(r.code, 2, `${turn}:\n${r.text}`);
    assert.deepEqual(r.text.trimEnd().split('\n'), [`E K140 ${join(dir, 'arena3d.kiln')}:${arena.split('\n').length + 3} ${MET(line)} needs drawing standard; the ceiling is lite`, 'fail errors=1'], turn);
    assert.deepEqual(b.parts, ['3d', 'turnbox', 'turned'], turn);
    assert.ok(b.engineBytes > BUDGET.lite3d, `${turn}: ${b.engineBytes} bytes`);
  }
  // What a trigger looks for, by name: the spinner is met turned though it is neither solid nor a trigger.
  const target = arena + entity('rot spin=120 axis=y') + 'entity gate\n  pos 9 -1 0\n  box 1 1 1\n  trigger spinner hit\n';
  assert.equal(editionOf(target), 'standard');
  assert.equal(turnedMet([['a.kiln', target]]), true);

  // The same line as the build on the table of build.ts's cases: drawing is Lite exactly where turnbox does not come (a rigid
  // body is Standard in physics all the same).
  const head = 'world hz=60 gravity=0,30\nentity pilot\n  pos 0 -2 0\n  box 1 2 1\n  vel\n  body\n  ctrl 5 0 xz\n  eye 0 -7 9\nentity floor\n  pos -5 0 -5\n  box 20 1 20\n  solid\n';
  const slab = (lines: string, name = 'slab'): string => `entity ${name}\n  pos 4 -1 1\n  box 2 0.4 1.6\n  ${lines.split('\n').join('\n  ')}\n`;
  for (const s of [slab('rot 25 axis=y') + slab('quat sx=40 sy=70', 'tumbler'), slab('rot 25 axis=y\nsolid'), slab('quat sy=180\ntrigger pilot got'),
    slab('rot 25 axis=y\ntag plank') + 'entity gate\n  pos 9 -1 0\n  box 1 1 1\n  trigger #plank hit\n', slab('rot 25 axis=y\nsolid\nvel'), slab('quat 0.2 0.1 0 0.97\nsolid\nrigid')]) {
    assert.equal(axes(needs(parseScene(head + s), head + s)).drawing, turnedMet([['a.kiln', head + s]]) ? 'standard' : 'lite', s);
  }
  // A script that names the turned box's way to be met is read too: check reads the scene's scripts as build reads the folder.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-rot3d-'));
  writeFileSync(join(dir, 'a.kiln'), `use ./a.ts\n${head}${slab('rot 25 axis=y\nsolid\nvel')}`);
  writeFileSync(join(dir, 'a.ts'), "export default (k) => k.system((w) => w.remove(2, 'vel'));\n");
  assert.match((await command('check', { file: join(dir, 'a.kiln'), edition: 'lite' })).text, /^E K140 .*'rot' on a box met turned/m);

  // Deterministic: the spinner turns, and the same run gives the same state hash (written down, so the three systems agree).
  const spin = arena + entity('quat sx=40 sy=70 sz=15');
  const one = run(spin, { ticks: 240 }), two = run(spin, { ticks: 240 });
  const id = one.world.ids.get('spinner')!;
  assert.notEqual(one.world.get(id, 'quat')!.w, 65536, 'the spinner turned');
  assert.equal(one.hash, two.hash);
  // Written down on Linux (2026-12-17); CI runs this on the three systems. A change to arena3d changes these on purpose.
  assert.deepEqual([one.hash, ['x', 'y', 'z', 'w'].map((k) => one.world.get(id, 'quat')![k])], ['ebb0c58a', [8806, 15409, 3300, -63001]]);
});

test('edition: whatever word a game uses, its build calls nothing that was left out of it', async () => {
  const { MARKS, build } = await import('../src/build.ts');
  const { registry } = await import('../src/world.ts');
  const seen = new Set<string>(), bad: string[] = [], known = new Map<string, string[]>();
  /** The names a source file declares at its top level inside a mark: a statement of its own, or one more on a line (`, B = 2`). */
  const marked = (f: string): string[] => {
    let names = known.get(f);
    if (!names) {
      const code = readFileSync(root(f), 'utf8').replace(/^(?:\/\/| ?\*|\/\*\*).*$/gm, '');
      const spans = [...code.matchAll(new RegExp(`^(.*)/\\*(${MARKS.join('|')})\\*/([^]*?)/\\*/\\2\\*/`, 'gm'))];
      names = spans.flatMap(([, before, , body]) => [
        ...[...body.matchAll(/^(?:export )?(?:const|let|function|class)\s+(\w+)/gm)].map((m) => m[1]),
        ...(/^(?:export )?(?:const|let)\s/.test(before) ? [...body.matchAll(/^,\s*(\w+)\s*[=:]/g)].map((m) => m[1]) : [])]);
      known.set(f, names);
    }
    return names;
  };
  const look = async (what: string, dir: string, scene: string): Promise<void> => {
    const out = mkdtempSync(join(tmpdir(), 'kiln-out-')), js = build(join(dir, scene), out).written.filter((f) => /^engine\/.*\.js$/.test(f));
    const is = js.map((f) => f + readFileSync(join(out, f), 'utf8')).join('\0');
    if (seen.has(is)) return;
    seen.add(is);
    for (const f of js) {
      const code = readFileSync(join(out, f), 'utf8');
      for (const n of marked(f.slice(7).replace(/\.js$/, '.ts'))) if (!new RegExp(`(?:\\b(?:const|let|function|class) |,)${n}\\b(?=[=(:;, {])`).test(code) && new RegExp(`(?<![.}\\w'"\`/])${n}(?![\\w'"\`:-])`).test(code)) bad.push(`${what}: ${f}: ${n} is used and was left out`);
      // Imports are matched to exports before a module runs; what a page's module then misses in Node is no matter here.
      await import(pathToFileURL(join(out, f)).href).catch((e: Error) => { if (/does not provide an export|Cannot find module/.test(e.message)) bad.push(`${what}: ${f}: ${e.message}`); });
    }
  };
  for (const name of registry.keys()) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-word-'));
    writeFileSync(join(dir, 'a.ts'), `export default (k) => { k.system((w) => { w.query('${name}'); }); };\n`);
    writeFileSync(join(dir, 'a.kiln'), 'use ./a.ts\nentity a\n  pos 0 0\n  box 1 1\n');
    await look(name, dir, 'a.kiln');
  }
  assert.ok(seen.size > 15, `${seen.size} different engines`);
  assert.deepEqual(bad, []);
});
