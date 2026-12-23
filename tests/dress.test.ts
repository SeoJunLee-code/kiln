// The look of a scene that says nothing of it (docs/LOOK-DEFAULT-2026-12-23.ko.md): what is only a place is not drawn, what moves ends at a
// `crop`'s edge, a board of cells shows them, and the page and the display list say the same of each.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { usedParts } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import type { Picture } from '../src/png.ts';
import { parseScene } from '../src/scene.ts';
import { boundsOf, screenOf } from '../src/screen.ts';
import type { Item } from '../src/screen.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const EYE = 'entity eye\n  pos 12 6.75\n  camera 24 13.5\n';
const list = (text: string): Item[] => { const w = parseScene(text, 'a.kiln').world; return screenOf(w, boundsOf(w), { width: 960, height: 540 }).items; };
const shot = async (text: string): Promise<Picture> => { const f = join(mkdtempSync(join(tmpdir(), 'kiln-dress-')), 'a.kiln'); writeFileSync(f, text); return (await look(f, { browser, closePage: true, width: 960, height: 540 })).picture; };
/** The pixel at a place of the world as EYE shows it. */
const px = (p: Picture, x: number, y: number): number[] => { const u = Math.min(p.width / 24, p.height / 13.5), o = (Math.round(p.height / 2 + (y - 6.75) * u) * p.width + Math.round(p.width / 2 + (x - 12) * u)) * 4; return [...p.rgba.subarray(o, o + 3)]; };

test('dress: a box that is only a place is not drawn, in 2D and 3D; one that is part of the game is', () => {
  const boxes = (what: string, eye = EYE): number => list(`${eye}entity a\n  pos 3 3\n  box 1 1\n${what}`).filter((i) => i.kind !== 'text').length;
  for (const what of ['', '  label Pinball\n', '  camera 24 13.5\n', '  tally n\n']) assert.equal(boxes(what), 0, what);
  for (const what of ['  solid\n', '  vel\n', '  trigger look hit\n', '  tag coin\n', '  round\n', '  sprite\n', '  label Go\n  button go\n']) assert.equal(boxes(what), 1, what);
  const three = (what: string): number => { const w = parseScene(`entity e\n  pos 0 0 0\n  eye 0 -4 9\nentity a\n  pos 0 0 0\n  box 1 1 1\n${what}`, 'a.kiln').world; return screenOf(w, boundsOf(w), { width: 960, height: 540 }).solids!.length; };
  assert.deepEqual([three(''), three('  solid\n'), three('  sprite\n')], [0, 1, 1]);
});

const BOARD = `${EYE}entity board\n  pos 2 1.25\n  box 20 10\n  crop\n  sprite color=#23262d\nentity car\n  pos 0.5 4\n  box 3 0.8\n  vel\n  sprite color=#ff2020\nentity gone\n  pos 22.5 6\n  box 1 0.8\n  vel\n  sprite color=#ff2020\nentity life\n  pos 0.5 0.3\n  box 0.5 0.5\n  sprite color=#3050ff\n`;
test('dress: what has vel is drawn only inside a crop, on the page and in the list; what stands still is anywhere', { skip }, async () => {
  const p = await shot(BOARD);
  assert.deepEqual([px(p, 3, 4.4), px(p, 0.75, 0.55)], [[255, 32, 32], [48, 80, 255]]);
  for (const x of [1, 1.8, 23]) assert.ok(px(p, x, x > 20 ? 6.4 : 4.4)[0] < 40, `something red at ${x}`);
  const red = list(BOARD).filter((i) => i.color === '#ff2020');
  assert.deepEqual(red.map((i) => [Math.round(i.x), Math.round(i.w)]), [[80, 60]]);
  assert.deepEqual([BOARD, EYE].map((t) => usedParts('a.kiln', t).includes('crop')), [true, false]);
});

test('dress: a dull board shows its cells, in its colour; a bright one, one with words on it and one of no whole cells do not', { skip }, async () => {
  const two = async (color: string, box = '20 10', more = ''): Promise<number[][]> => { const p = await shot(`${EYE}entity board\n  pos 2 1.25\n  box ${box}\n  sprite color=${color}\n${more}`); return [px(p, 3.5, 1.75), px(p, 2.5, 1.75)]; };
  const [a, b] = await two('#23262d');
  assert.deepEqual(a, [0x23, 0x26, 0x2d]);
  assert.ok(b[0] - a[0] > 4 && b[0] - a[0] < 16, `${a} and ${b}`);
  for (const got of [await two('#20d0ff'), await two('#23262d', '20.5 10'), await two('#23262d', '20 10', 'entity t\n  pos 12 6\n  label Title\n')]) assert.deepEqual(got[0], got[1]);
});
