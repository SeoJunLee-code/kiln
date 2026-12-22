// Where src/screen.ts and the player's real picture part (found 2026-12-22): a sprite with parallax
// below 100 is drawn behind everything (web/player.ts `layer`), and the list has it over the floor.
//   node lab/sentence-proof/limits/screen.ts      (needs a browser)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from '../../../src/chrome.ts';
import { GPU_SWITCHES, look } from '../../../src/look.ts';
import { imageLook } from '../../../src/prove.ts';
import { loadMods } from '../../../src/load.ts';
import { parseScene } from '../../../src/scene.ts';
import { at, boundsOf, screenOf } from '../../../src/screen.ts';
import { step } from '../../../src/sim.ts';
import { drawn, paint } from '../draw.ts';

const dir = fileURLToPath(new URL('../../../templates/runner/', import.meta.url)), file = dir + 'run.kiln', text = readFileSync(file, 'utf8');
const mods = await loadMods(text, file), w = parseScene(text, 'run.kiln').world, b = boundsOf(w);
w.pre = mods.pre; w.post = mods.post;
for (let i = 0; i < 60; i++) step(w);
const browser = await launch({ args: GPU_SWITCHES }), pic = (await look(file, { tick: 60, browser, width: 960, height: 540 })).picture;
await browser.close();
const view = { width: pic.width, height: pic.height }, pics = (p: string): ReturnType<typeof imageLook> => imageLook(dir + p), engine = screenOf(w, b, view, undefined, pics), ours = drawn(w, b, view, pics), p = paint(ours);
const floor = engine.items.find((i) => w.names[i.id] === 'floor')!, x = Math.round(pic.width * 0.02), y = Math.round(floor.y + floor.h / 2), k = (y * pic.width + x) * 4;
const name = (id?: number): string => (id === undefined ? 'nothing' : w.names[id] ?? 'tile');
console.log(`at ${x},${y}, the middle of the floor (${floor.color}):`);
console.log(`  the real picture     #${[0, 1, 2].map((i) => pic.rgba[k + i].toString(16).padStart(2, '0')).join('')}`);
console.log(`  src/screen.ts        ${name(at(engine, x, y)?.id)}`);
console.log(`  lab draw.ts          ${name(ours.items[p.top[Math.floor(y / p.cell) * p.cols + Math.floor(x / p.cell)]]?.id)}`);
