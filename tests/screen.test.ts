// The display list kiln prove judges by (src/screen.ts) against the picture the player draws.
// "The state says Paused but the screen does not show it" must not pass, so the list a check
// reads has to be the picture: for sample frames of the archived pilot games (a 2D board of
// buttons, a 2D runner, a 3D race with its screen layer), the colour at the middle of each
// shape, the text in each text box, the background where nothing is listed, and in 3D the box
// a ray through each grid point hits, lit and fogged as the renderer does, are held to the
// picture. A list moved by a few pixels must fail the same test. Skipped without Chrome.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import type { Player } from '../src/prove.ts';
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

test('screen: a list a few pixels off does not pass', { skip }, async () => {
  const a = await agree(game('S4-1'), (p) => p.wait(0.1), browser, 37);
  assert.ok(share(a.shapes) < 0.8 && a.texts.ok < a.texts.of, JSON.stringify(a));
});
