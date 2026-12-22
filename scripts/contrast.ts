// Whether what matters stands apart from what is behind it: every text, and every hero, foe and pickup, of a scene drawn
// by the player, as WCAG 2 contrast ratios read from the picture (docs/FIRST-SCREEN-2026-12-22.ko.md). It is held beside
// scripts/firstscreen.ts, so that a busier screen that hides the game does not count as a better one.
//
//   node scripts/contrast.ts LABEL=LIST [LABEL=LIST ...] [--each]     LIST: a line each, NAME SCENE
//   node scripts/contrast.ts --boxes FILE DIR     DIR: NAME.png of games with no scene to ask; FILE: what is where in them (scripts/contrast-human.boxes)
//
// wide  a text's letters against what is 4 to 9 pixels off them; a thing's body against the 10 pixels around its box
// edge  a text's letters against what touches them, their outline too; a thing's body or its rim against what is around it
// In a 3D scene a thing is its box as the camera sees it, lit and shaded as it is drawn.
// A board (forty cells or more of one size) is told by its lines instead: how much they differ from the cells, and how alike they are.
// Enough is 4.5 for a text and 3 for a thing (WCAG 2.2, 1.4.3 and 1.4.11, which take an outline as the edge it is).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../src/chrome.ts';
import { loadMods } from '../src/load.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import { decodePng } from '../src/png.ts';
import type { Picture } from '../src/png.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { at, boundsOf, rgbOf, screenOf } from '../src/screen.ts';
import { median } from './firstscreen.ts';

export const ENOUGH = { text: 4.5, thing: 3 };
const lum = (c: number[]): number => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a: number[], b: number[]): number => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export interface Rect { x: number; y: number; w: number; h: number }
/** The middle colour of the pixels `keep` takes in a rectangle, or null when it takes none. */
function middle(p: Picture, r: Rect, keep: (x: number, y: number, c: number[]) => boolean): number[] | null {
  const ch: number[][] = [[], [], []];
  for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(p.height, r.y + r.h); y++) for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(p.width, r.x + r.w); x++) {
    const o = (y * p.width + x) * 4, c = [p.rgba[o], p.rgba[o + 1], p.rgba[o + 2]];
    if (keep(x, y, c)) c.forEach((v, i) => ch[i].push(v));
  }
  return ch[0].length ? ch.map(median) : null;
}
const near = (a: number[], b: number[]): boolean => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) < 28;
const inside = (r: Rect, x: number, y: number, by = 0): boolean => x >= r.x - by && x < r.x + r.w + by && y >= r.y - by && y < r.y + r.h + by;
const grown = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/**
 * A text written in `color` in the box `r`: `wide`, its letters against what is 4 to 9 pixels off them (past any outline
 * drawn on them), and `edge`, against what touches them. Null when it is not on the picture.
 */
export function ofText(p: Picture, r: Rect, color: number[]): { wide: number; edge: number } | null {
  const all = grown(r, 9), x0 = Math.floor(all.x), y0 = Math.floor(all.y), w = Math.ceil(all.w) + 1, h = Math.ceil(all.h) + 1, far = new Uint8Array(w * h).fill(99);
  let n = 0;
  middle(p, r, (x, y, c) => { if (near(c, color)) { far[(y - y0) * w + x - x0] = 0; n++; } return false; });
  if (n < 8) return null;
  // How far each pixel is from the nearest one of the letters, in steps of eight ways.
  for (const [a, b, d] of [[0, w * h, 1], [w * h - 1, -1, -1]]) for (let i = a; i !== b; i += d) for (const o of [d, w * d, (w + 1) * d, (w - 1) * d]) if (i - o >= 0 && i - o < w * h) far[i] = Math.min(far[i], far[i - o] + 1);
  const at = (lo: number, hi: number): number[] | null => middle(p, all, (x, y) => { const d = far[(y - y0) * w + x - x0]; return d >= lo && d <= hi; });
  const off = at(4, 9), by = at(2, 2);
  return off && by && { wide: ratio(color, off), edge: ratio(color, by) };
}

/**
 * A thing in the box `r`: its body against what is around it, and the most of body, rim and surroundings against one another across its edge.
 * `over`: the words of the screen that lie over it. Their letters, edge and shade are not the thing: what is within 13 pixels of them is left out,
 * and with less than a quarter of its body or of its surroundings left it cannot be told (null).
 */
export function ofThing(p: Picture, r: Rect, over: Rect[] = []): { wide: number; edge: number } | null {
  const free = (x: number, y: number): boolean => !over.some((t) => inside(t, x, y, 13)), mid = { x: r.x + r.w * 0.25, y: r.y + r.h * 0.25, w: r.w / 2, h: r.h / 2 }, ring = (x: number, y: number): boolean => !inside(r, x, y, 3);
  const share = (at: Rect, of: (x: number, y: number) => boolean): number => { let n = 0, k = 0; for (let y = Math.ceil(at.y); y < at.y + at.h; y++) for (let x = Math.ceil(at.x); x < at.x + at.w; x++) if (of(x, y)) { n++; if (free(x, y)) k++; } return k / n; };
  if (over.length && (share(mid, () => true) < 0.25 || share(grown(r, 10), ring) < 0.25)) return null;
  const body = middle(p, mid, free), around = middle(p, grown(r, 10), (x, y) => ring(x, y) && free(x, y));
  if (!body || !around) return null;
  // Its rim: walking in from each side at mid height, the pixel furthest from the surroundings within a fifth of the box.
  const rims: number[] = [], rows = [0.35, 0.5, 0.65];
  for (const k of rows) for (const side of [0, 1]) {
    let most = 1;
    for (let i = -2; i < Math.max(3, r.w * 0.2); i++) { const x = Math.round(side ? r.x + r.w - 1 - i : r.x + i), y = Math.round(r.y + r.h * k); if (x < 0 || y < 0 || x >= p.width || y >= p.height) continue; const o = (y * p.width + x) * 4; most = Math.max(most, ratio([p.rgba[o], p.rgba[o + 1], p.rgba[o + 2]], around)); }
    rims.push(most);
  }
  const wide = ratio(body, around);
  return { wide, edge: Math.max(wide, median(rims)) };
}

/**
 * The lines of a board: between each cell and the next in its row, the pixel furthest from the cell's colour, as a ratio to
 * it. `line`: the middle of them; `even`: the 5th in a hundred over the 95th, 1 when all lines are alike. Null with fewer than 40 cells.
 */
export function ofBoard(p: Picture, cells: Rect[]): { line: number; even: number } | null {
  const rows = new Map<number, Rect[]>(), got: number[] = [], px = (x: number, y: number): number[] => { const o = (Math.round(y) * p.width + Math.round(x)) * 4; return [p.rgba[o], p.rgba[o + 1], p.rgba[o + 2]]; };
  for (const c of cells) { const k = Math.round(c.y); if (!rows.has(k)) rows.set(k, []); rows.get(k)!.push(c); }
  if (cells.length < 40) return null;
  for (const r of rows.values()) {
    r.sort((a, b) => a.x - b.x);
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1], b = r[i], y = a.y + a.h / 2, own = px(a.x + a.w / 2, y);
      if (b.x - a.x > a.w * 1.5) continue;
      let most = 1;
      for (let x = Math.floor(a.x + a.w) - 1; x <= Math.ceil(b.x) + 1; x++) most = Math.max(most, ratio(px(x, y), own));
      got.push(most);
    }
  }
  got.sort((a, b) => a - b);
  return got.length ? { line: got[got.length >> 1], even: got[Math.floor(got.length * 0.05)] / got[Math.floor(got.length * 0.95)] } : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), each = args.includes('--each'), sets = args.filter((a) => a.includes('='));
  // Pictures of games with no list of their things: where each is, by a file of `screen thing x y w h`.
  if (args[0] === '--boxes') {
    const got: { wide: number; edge: number }[] = [];
    for (const l of readFileSync(args[1], 'utf8').split(/\r?\n/)) {
      const [name, thing, ...n] = l.split(' ');
      if (!thing || name === '#') continue;
      const [x, y, w, h] = n.map(Number), r = ofThing(decodePng(readFileSync(join(args[2], `${name}.png`))), { x, y, w, h })!;
      got.push(r);
      console.log(`${name} ${thing} wide=${r.wide.toFixed(1)} edge=${r.edge.toFixed(1)}`);
    }
    console.log(`thing n=${got.length} wide=${median(got.map((x) => x.wide)).toFixed(2)} edge=${median(got.map((x) => x.edge)).toFixed(2)}`);
    process.exit(0);
  }
  if (!sets.length) { console.log('usage: node scripts/contrast.ts LABEL=LIST [LABEL=LIST ...] [--each]'); process.exit(2); }
  const browser = await launch({ args: GPU_SWITCHES });
  try {
    for (const s of sets) {
      const [label, list] = s.split('='), got: Record<'text' | 'thing', { wide: number; edge: number }[]> = { text: [], thing: [] };
      for (const line of readFileSync(list, 'utf8').trim().split('\n')) {
        const [name, file] = line.split(' '), source = readFileSync(file, 'utf8');
        let picture: Picture, world, bounds;
        try {
          picture = (await look(file, { tick: 60, browser, closePage: true, width: 1100, height: 600 })).picture;
          bounds = boundsOf(parseScene(source, file).world);
          world = run(source, { ticks: 60, file, mods: await loadMods(source, file) }).world;
        } catch (e) { console.log(`skipped ${name}: ${(e as Error).message.split('\n')[0]}`); continue; }
        const scr = screenOf(world, bounds, picture), sizes = new Map<string, Rect[]>();
        for (const i of scr.items) if (i.id >= 0 && i.kind !== 'text' && !i.pinned && i.depth === undefined) { const k = `${i.w.toFixed(2)} ${i.h.toFixed(2)}`; if (!sizes.has(k)) sizes.set(k, []); sizes.get(k)!.push(i); }
        for (const cells of sizes.values()) { const b = ofBoard(picture, cells); if (b) console.log(`${label} ${name} board cells=${cells.length} line=${b.line.toFixed(2)} even=${b.even.toFixed(2)}`); }
        const words = scr.items.filter((t) => t.kind === 'text' && t.pinned && t.text!.trim());
        for (const i of scr.items) {
          if (i.x < 0 || i.y < 0 || i.x + i.w > picture.width || i.y + i.h > picture.height) continue;
          // In 3D: the box its corners reach on the screen, when it is what is seen at its middle.
          if (i.depth !== undefined && at(scr, i.x + i.w / 2, i.y + i.h / 2) !== i) continue;
          // A glyph is part of the thing it is on; a thing is what moves or can be touched, not a wall, a panel or a button.
          const what = i.kind === 'text' ? (world.has(i.id, 'label') && i.text === scr.items.findLast((t) => t.id === i.id && t.kind === 'text')?.text ? 'text' : null) : i.id >= 0 && !i.pinned && !i.button && i.w >= 6 && i.w < picture.width / 4 && !world.has(i.id, 'solid') && ['vel', 'trigger', 'rigid', 'car'].some((c) => world.has(i.id, c)) ? 'thing' : null;
          // The list takes every character for 0.6 of the size wide, and a proportional face is narrower: the middle 0.8 of the
          // box is read, or its first or last when the text begins or ends at an edge of the screen.
          const pin = String(world.get(i.id, 'pin')?.where ?? ''), cut = { x: i.x + i.w * (pin.includes('left') ? 0 : pin.includes('right') ? 0.2 : 0.1), y: i.y, w: i.w * 0.8, h: i.h };
          const r = what === 'text' && i.text!.trim() ? ofText(picture, cut, rgbOf(i.color)) : what === 'thing' ? ofThing(picture, i, words) : null;
          if (!r && what === 'thing' && each) console.log(`${label} ${name} covered ${world.names[i.id]}`);
          if (!what || !r) continue;
          got[what].push(r);
          if (each) console.log(`${label} ${name} ${what} ${world.names[i.id]} wide=${r.wide.toFixed(1)} edge=${r.edge.toFixed(1)}`);
        }
      }
      for (const k of ['text', 'thing'] as const) { const v = got[k]; if (v.length) console.log(`${label} ${k} n=${v.length} wide=${median(v.map((x) => x.wide)).toFixed(1)} edge=${median(v.map((x) => x.edge)).toFixed(1)} least=${Math.min(...v.map((x) => x.edge)).toFixed(1)} enough: wide ${v.filter((x) => x.wide >= ENOUGH[k]).length}, edge ${v.filter((x) => x.edge >= ENOUGH[k]).length}`); }
    }
  } finally { await browser.close(); }
}
