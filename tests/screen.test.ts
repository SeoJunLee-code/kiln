// The display list kiln prove judges by (src/screen.ts) against the picture the player draws.
// "The state says Paused but the screen does not show it" must not pass, so the list a check
// reads has to be the picture: for sample frames of the archived pilot games (a 2D board of
// buttons, a 2D runner, a 3D race with its screen layer), the colour at the middle of each
// shape, the text in each text box, the background where nothing is listed, and in 3D the box
// a ray through each grid point hits, lit and fogged as the renderer does, are held to the
// picture. A list moved by a few pixels must fail the same test. Skipped without Chrome.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { Game, Player } from '../src/prove.ts';
import { at, boundsOf, colorAt, rgbOf, screenOf } from '../src/screen.ts';
import { imageLook } from '../src/imagelook.ts';
import { loadMods } from '../src/load.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { agreed } from '../bench/screenagree.ts';
import { agree } from './screenpic.ts';
import type { Agreement } from './screenpic.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
const game = (name: string): string => fileURLToPath(new URL(`../proof/compare/runs-2026-12-03/${name}/game`, import.meta.url));
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const share = (x: { ok: number; of: number }): number => (x.of ? x.ok / x.of : 1);
function held(a: Agreement, minShapes: number): void {
  const said = JSON.stringify(a);
  assert.ok(a.shapes.of >= minShapes, `too few shapes compared: ${said}`);
  assert.ok(share(a.shapes) >= 0.98, `shapes: ${said}`);
  assert.equal(a.texts.ok, a.texts.of, `texts: ${said}`);
  assert.ok(share(a.empty) >= 0.98, `background: ${said}`);
}

const SAMPLES: [string, string, (p: Player) => void, number][] = [
  ['a 2D board of buttons as it opens', 'S4-1', (p) => p.wait(0.1), 500],
  ['the board after clicks and a stamp', 'S4-3', (p) => { const b = p.screen().lattice()!; p.click(...b.middle(3, 3)); p.click('Glider').wait(0.1); p.click(...b.middle(10, 10)).wait(0.2); }, 500],
  ['a 2D runner, running', 'S1-2', (p) => { p.wait(0.2); p.tap('Enter'); p.wait(1.5); p.hold('Space', 0.5); }, 3],
  ['a 3D race and its screen layer', 'S2-3', (p) => { p.wait(0.2); p.tap('Enter'); p.wait(5); p.hold('ArrowUp', 2); }, 60],
  ['a 3D race, turning', 'S2-1', (p) => { p.wait(0.2); p.tap('Enter'); p.wait(4.5); p.keyDown('ArrowUp'); p.wait(2); p.keyDown('ArrowLeft'); p.wait(0.7); }, 60],
];

for (const [what, name, act, min] of SAMPLES) {
  test(`screen: the display list is the picture: ${what}`, { skip }, async () => {
    held(await agree(game(name), act, browser), min);
  });
}

// A panel of buttons laid out by a grid (one on the screen's layer, one in the world with a grid in a cell), text wrapped and in another size.
const PANEL = `world hz=60

entity board
  pos 0 0
  box 12 6
  sprite color=#203040
entity tools
  pin top-left 0.5 0.5
  grid cols=2 gap=0.3 pad=0.2
  box 1 1
  sprite color=#402020
entity play
  in tools
  box 3 1
  label Play
  sprite color=#206040
  button play key=space
entity step
  in tools
  box 2 1.4
  label Step
  button step
entity lit
  in tools
  box 2 1
  label Lit
  sprite color=#604020
  theme hover=#00aa44 press=#aa0044
  button lit
entity note
  in tools
  label Generation_12
  font 0.6
entity help
  pin bottom-right -0.5 -0.5
  box 5 2
  wrap 4.5
  sprite color=#101040
  label Click_a_cell_to_turn_it_over_and_drag_to_paint
expect at 1 play.label.text == Play
`;
test('screen: the display list is the picture: buttons a grid lays out, wrapped and larger text', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-screen-grid-'));
  writeFileSync(join(dir, 'panel.kiln'), PANEL);
  held(await agree(dir, (p) => p.wait(0.1), browser), 4);
  const p = Player.open(await Game.open(dir));
  p.wait(0.1);
  // Read by its words, and a click on it reaches it.
  assert.deepEqual(p.screen().buttons().map((b) => b.label).sort(), ['Lit', 'Play', 'Step']);
  p.click('Step').wait(0.1);
  assert.ok(p.world.events.some((e) => e.name === 'step'));
});

test('screen: the display list is the picture: a title made large by `art`, over a grid of buttons', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-screen-title-'));
  const scene = PANEL.replace('entity help\n', 'entity look\n  art cave\nentity name\n  pin top 0 1.6\n  label Paint_Box\nentity go\n  pin center 0 -1\n  label Press_Enter\nentity help\n');
  writeFileSync(join(dir, 'panel.kiln'), scene);
  const p = Player.open(await Game.open(dir)), size = (s: string): number => { const i = p.screen().texts().find((x) => x.text === s)!; assert.ok(i, s); return i.h; };
  assert.ok(size('Paint Box') > 1.5 * size('Press Enter'), 'the title is larger than the other words');
  assert.deepEqual(p.screen().buttons().map((b) => b.label).sort(), ['Lit', 'Play', 'Step']);
  const a = await agree(dir, (q) => q.wait(0.1), browser);
  // `art` shades what it draws, so a shape's colour is not held to the list here: where the words are is.
  assert.ok(a.texts.of >= 6 && a.texts.ok === a.texts.of, JSON.stringify(a));
  const player = await openPlayer(join(dir, 'panel.kiln'), { browser, width: 960, height: 540 });
  try {
    const [w, h] = await player.page.eval<number[]>('(() => { const v = document.getElementById("view"); return [v.clientWidth, v.clientHeight]; })()'), q = Player.open(await Game.open(dir), { width: w, height: h });
    q.wait(0.1);
    const b = q.screen().buttons().find((x) => x.label === 'Play')!, x = b.x + b.w / 4, y = b.y + b.h / 2;
    assert.equal(q.move(x, y).screen().buttons().find((i) => i.label === 'Play')!.edge, 'light');
    const [was, over] = await player.page.eval<number[]>(`(() => {
      const v = document.getElementById('view'), r = v.getBoundingClientRect(), k = v.width / v.clientWidth;
      const at = (x, y, t) => { v.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + x, clientY: r.top + y })); kiln.runTo(t); const d = v.getContext('2d').getImageData(Math.round(${b.x + 1} * k), Math.round(${y} * k), 1, 1).data; return d[0] + d[1] + d[2]; };
      return [at(1, ${h - 2}, 6), at(${x}, ${y}, 7)];
    })()`);
    assert.ok(over > was + 60, `the edge was ${was} and is ${over} with the pointer over it`);
  } finally { await player.close(); }
});

test('screen: a control under the pointer, and one held down, look as the page draws them', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-screen-hover-')), file = join(dir, 'panel.kiln');
  writeFileSync(file, PANEL);
  const player = await openPlayer(file, { browser, width: 960, height: 540 });
  try {
    const [w, h] = await player.page.eval<number[]>('(() => { const v = document.getElementById("view"); return [v.clientWidth, v.clientHeight]; })()'), g = await Game.open(dir);
    for (const [name, acts] of [['nothing', []], ['over', ['pointermove']], ['held', ['pointermove', 'pointerdown']], ['let go', ['pointermove', 'pointerdown', 'pointerup']]] as [string, string[]][]) for (const label of ['Play', 'Lit']) {
      const p = Player.open(g, { width: w, height: h });
      p.wait(0.1);
      const b = p.screen().buttons().find((x) => x.label === label)!, x = b.x + b.w / 4, y = b.y + b.h / 2;
      for (const a of acts) if (a === 'pointermove') p.move(x, y); else if (a === 'pointerdown') p.mouseDown(x, y); else p.mouseUp(x, y);
      const it = p.screen().buttons().find((q) => q.label === label)!;
      // One pixel in from its left edge, and well inside it.
      const [edge, inner, scale] = await player.page.eval<[number[], number[], number]>(`(() => {
        const v = document.getElementById('view'), r = v.getBoundingClientRect(), k = v.width / v.clientWidth, on = (type, x, y) => (type === 'pointerup' ? window : v).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.left + x, clientY: r.top + y }));
        on('pointerup', 0, 0); on('pointermove', 1, ${h - 2}); kiln.runTo(6);
        for (const a of ${JSON.stringify(acts)}) on(a, ${x}, ${y});
        kiln.runTo(7);
        const at = (x, y) => [...v.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3);
        return [at(${b.x + 1}, ${y}), at(${b.x + 8}, ${y}), k];
      })()`);
      const far = (a: number[], c: number[]): number => Math.hypot(...a.map((v, i) => v - c[i])), said = `${label}, ${name}: ${JSON.stringify({ edge, inner, scale, it })}`, bright = (c: number[]): number => c[0] + c[1] + c[2];
      assert.ok(far(inner, rgbOf(it.color)) <= 12, said);
      if (it.edge === 'light') assert.ok(bright(edge) > bright(inner) + 60, said);
      else if (it.edge === 'dark') assert.ok(bright(edge) < bright(inner) - 30, said);
      else assert.ok(far(edge, inner) <= 12, said);
      const want = label === 'Lit' ? undefined : { nothing: undefined, over: 'light', held: 'dark', 'let go': 'light' }[name];
      assert.equal(it.edge, want, said);
    }
  } finally { await player.close(); }
});

test('screen: a list a few pixels off does not pass', { skip }, async () => {
  const a = await agree(game('S4-1'), (p) => p.wait(0.1), browser, 37);
  assert.ok(share(a.shapes) < 0.8 && a.texts.ok < a.texts.of, JSON.stringify(a));
});

test('screen: the display list is the picture: a 3D trigger is seen with a sprite and not without', { skip }, async () => {
  // The pit under a level that takes a life, as wide as can be.
  for (const [more, min, empty] of [['', 5, 20], ['  sprite color=#2060a0\n', 40, 0]] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-pit-'));
    writeFileSync(join(dir, 'a.kiln'), `entity a\n  pos 0 0 0\n  box 4 1 4\n  solid\n  sprite color=#c04030\n  eye 0 -5 7\nentity pit\n  pos -50 6 -50\n  box 100 1 100\n  trigger a fell\n${more}`);
    held(await agree(dir, (p) => p.wait(0.1), browser), min);
  }
});

// ---- Where the list and the picture parted until 2026-12-22 (bench/screenagree.ts found them over the saved games) ----

test('screen: a far layer is under the level, so a runner\'s ground is seen', async () => {
  const file = fileURLToPath(new URL('../templates/runner/run.kiln', import.meta.url)), text = readFileSync(file, 'utf8'), w = run(text, { ticks: 30, file, mods: await loadMods(text, file) }).world;
  const s = screenOf(w, boundsOf(parseScene(text, file).world)), floor = s.items.find((i) => w.names[i.id] === 'floor')!;
  assert.equal(at(s, s.width / 2, floor.y + floor.h / 4)?.id, floor.id);
  // The same with a level of tiles: they go over a sprite with parallax below 100, and under one without.
  const level = (far: string): string => `entity map\n  pos 0 0\n  tiles size=1\n    |....\n    |####\nentity sky\n  pos 0 0\n  box 4 2\n  sprite color=#5aa9e6${far}\n`;
  for (const [far, kind] of [[' parallax=50', 'tile'], ['', 'box']]) { const v = parseScene(level(far)).world, q = screenOf(v, boundsOf(v)); assert.equal(at(q, q.width / 2, q.height * 0.65)?.kind, kind, far); }
});

const SVG = (body: string, box = '0 0 32 32'): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>`;
const PICTURES: Record<string, string> = {
  'dusk.svg': SVG('<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#103060"/><stop offset="1" stop-color="#f0a050"/></linearGradient></defs><rect width="32" height="32" fill="url(#g)"/>'),
  // A frame with a hole in it, by a path whose inside is cut out; nothing of it is filled in the middle.
  'frame.svg': SVG('<g fill="#c04030"><path fill-rule="evenodd" d="M0 0H32V32H0Z M8 8h16v16h-16z"/></g>'),
  // Two frames side by side: red, then blue.
  'walk.svg': SVG('<rect width="32" height="32" fill="#c03030"/><rect x="32" width="32" height="32" fill="#3050c0"/>', '0 0 64 32'),
};
const MANY = `world hz=60
entity map
  pos 0 0
  tiles size=1
    |................
    |................
    |................
    |................
    |................
    |................
    |................
    |................
    |................
    |################
entity dusk
  pos 0 0
  box 16 10
  sprite image=dusk.svg parallax=20
entity frame
  pos 1 1
  box 3 3
  sprite image=frame.svg
entity walker
  pos 5 1
  box 2 2
  sprite image=walk.svg
  anim frames=2 fps=6
entity ramp
  pos 1 6
  box 3 3
  poly 0,3,3,0,3,3
  solid
  sprite color=#70a040 glyph=A
entity pill
  pos 5 5
  box 4 1.5
  round
  sprite color=#a040a0
entity tilted
  pos 6 7.2
  box 3 0.8
  rot 30
  sprite color=#40a0a0
entity glass
  pos 10 1
  box 3 3
  sprite color=#00000080
entity sign
  pos 11.5 5
  box 3 1
  label Tall_words
  font 0.9
entity best
  pin top-right -0.5 0.4
  label Best_120
  font 1
`;
const folder = (name: string, text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `kiln-screen-${name}-`));
  for (const [f, body] of Object.entries(PICTURES)) writeFileSync(join(dir, f), body);
  writeFileSync(join(dir, `${name}.kiln`), text);
  return join(dir, `${name}.kiln`);
};

test('screen: the list is the picture point by point: far layers, holes and gradients of pictures, sheets, polygons, capsules, turned and see-through boxes, large words', { skip }, async () => {
  for (const a of await agreed(folder('many', MANY), browser, [2, 12])) {
    assert.ok(a.points > 2000 && a.texts >= 3, JSON.stringify(a));
    assert.deepEqual(a.parted, []);
  }
});

test('screen: the list is the picture: what the controls draw for themselves', { skip }, async () => {
  const PLAIN = `world hz=60
entity vol
  pin top 0 0.5
  box 4 0.8
  slider max=10 n=4
  label Volume_%
entity name
  pin top 0 1.8
  box 4 0.8
  field text=Mina
  label Your_name
entity life
  pin top 0 3
  box 4 0.6
  tally 3
  meter max=10
entity pages
  pin center 0 -1
  box 5 0.8
  tabs n=1
entity one
  in shelf
  page pages First
  label Page_one
entity two
  in shelf
  page pages Second
  label Page_two
entity shelf
  pin center 0 0.6
  grid cols=1
entity pick
  pin bottom 0 -0.5
  box 4 2.4
  list items=red|green|blue n=1
`;
  const [a] = await agreed(folder('controls', PLAIN), browser, [2]);
  assert.ok(a.texts >= 8, JSON.stringify(a));
  assert.deepEqual(a.parted, []);
  // Read by a check as a person reads them: the page shown and not the other, the field's text and not its hint.
  const p = Player.open(await Game.open(folder('controls2', PLAIN).replace(/[\\/][^\\/]*$/, '')));
  const read = p.wait(0.1).screen().read();
  for (const s of ['Volume 4', 'Mina', 'First', 'Second', 'Page two', 'red', 'green', 'blue']) assert.ok(read.includes(s), `${s} in ${read}`);
  for (const s of ['Page one', 'Your name']) assert.ok(!read.includes(s), `${s} in ${read}`);
});

test('screen: in 3D a poly and something round are their outline, not their box', { skip }, async () => {
  const [a] = await agreed(folder('solid', `entity ramp\n  pos -3 -1 0\n  box 4 2 2\n  poly 0,2,4,0,4,2\n  solid\n  sprite color=#cd853f\n  eye 0 -2 9\nentity barrel\n  pos 2 -1 0\n  box 2 2 2\n  round\n  sprite color=#4060c0\n`), browser, [2]);
  assert.ok(a.points > 100, JSON.stringify(a));
  assert.deepEqual(a.parted, []);
});

test('screen: what an SVG looks like from afar: arcs, groups, transforms, strokes, a hole', () => {
  const at16 = (body: string, i: number, j: number): string => { const dir = mkdtempSync(join(tmpdir(), 'kiln-svg-')), f = join(dir, 'a.svg'); writeFileSync(f, SVG(body)); return imageLook(f)!.grid![j * 16 + i]; };
  // A half disc by an arc, moved by its group: there above its flat side, not below.
  const half = '<g transform="translate(16 16)" fill="#20a040"><path d="M-12 0A12 12 0 0 1 12 0Z"/></g>';
  assert.deepEqual([at16(half, 8, 4), at16(half, 8, 10), at16(half, 1, 1)], ['#20a040', 'transparent', 'transparent']);
  // A line has no inside; its stroke is as wide as it says. A path of lines with no area fills nothing.
  const line = '<path d="M0 16 H32" stroke="#ff0000" stroke-width="6"/>';
  assert.deepEqual([at16(line, 5, 8), at16(line, 5, 3)], ['#ff0000', 'transparent']);
  assert.equal(at16('<rect width="32" height="32" fill="#ffffff"/><rect width="32" height="32" style="fill:#000;opacity:.5"/>', 3, 3), '#808080');
});

test('screen: the colour at a point is mixed through what is see-through', () => {
  const w = parseScene('entity a\n  pos 0 0\n  box 4 4\n  sprite color=#ff0000\nentity b\n  pos 0 0\n  box 4 4\n  vel 0 0\n  sprite color=#0000ff alpha=40\n').world, s = screenOf(w, boundsOf(w));
  assert.equal(colorAt(s, s.width / 2, s.height / 2), '#990066');
  assert.equal(w.names[at(s, s.width / 2, s.height / 2)!.id], 'a', 'more of the red one is seen than of the blue over it');
});

test('screen: an eye inside its own box is first person: that box is not drawn, the view is level and goes by turn, in the list as in the picture', { skip }, async () => {
  const scene = (turn: number, eye: string): string => `entity hero\n  pos -0.3 -1.8 -0.3\n  box 0.6 1.8 0.6\n  sprite color=#ffe020\n  eye ${eye} fov=70 turn=${turn}\nentity floor\n  pos -10 0 -10\n  box 20 1 20\n  solid\n  sprite color=#404040\nentity north\n  pos -2 -3 -6\n  box 4 3 1\n  sprite color=#ff2020\nentity west\n  pos -6 -3 -2\n  box 1 3 4\n  sprite color=#2040ff\n`;
  for (const [turn, eye, kind] of [[0, '0 -0.7 0', 0], [90, '0 -0.7 0', 2], [0, '0.2 0.2 0.2', 0]] as const) {
    const dir = folder(`first${turn}${eye.length}`, scene(turn, eye)), [a] = await agreed(dir, browser, [2]);
    assert.ok(a.points > 100, JSON.stringify(a));
    assert.deepEqual(a.parted, [], `turn ${turn}, eye ${eye}`);
    const p = Player.open(await Game.open(dirname(dir)));
    const seen = rgbOf(p.wait(0.05).screen().colorAt(480, 270));
    assert.ok(seen[kind] > 150 && seen[2 - kind] < 100, `ahead at turn ${turn}, eye ${eye}: ${seen}`);
  }
  // Outside its box it looks at the thing, as ever.
  assert.ok(rgbOf(Player.open(await Game.open(dirname(folder('third', scene(0, '0 -0.7 6'))))).wait(0.05).screen().colorAt(480, 270))[1] > 150);
});
