// Holding the display list (src/screen.ts) to the picture the player draws (look): shared by
// tests/screen.test.ts and the bench that reports the agreement over the pilot games.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from '../src/chrome.ts';
import { look } from '../src/look.ts';
import type { Picture } from '../src/png.ts';
import { Game, Player } from '../src/prove.ts';
import { at, behindAt, hit, rgbOf } from '../src/screen.ts';
import type { Item } from '../src/screen.ts';

export interface Agreement {
  scene: string; tick: number; renderer: string; size: string;
  /** shapes whose middle pixel has the colour the list says (2D), or points whose nearest listed colour is the one predicted (3D) */
  shapes: { ok: number; of: number; bad: string[]; strict?: number };
  /** texts the list says are drawn: some pixel of the text's colour inside its box */
  texts: { ok: number; of: number; bad: string[] };
  /** points the list says show nothing: the background is there */
  empty: { ok: number; of: number };
}

const sizes = new Map<string, { width: number; height: number }>();
const px = (p: Picture, x: number, y: number): [number, number, number] => {
  const i = (Math.min(p.height - 1, Math.max(0, Math.round(y))) * p.width + Math.min(p.width - 1, Math.max(0, Math.round(x)))) * 4;
  return [p.rgba[i], p.rgba[i + 1], p.rgba[i + 2]];
};
const dist = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Play `act` on a fresh program (headless), then draw the same tick in the player and compare.
 * Single-scene stretches only (look draws one scene).
 */
export async function agree(dir: string, act: (p: Player) => void, browser: Browser, shift = 0): Promise<Agreement> {
  const game = await Game.open(dir);
  // The picture's size is the player page's canvas: ask look once for it, then lay the list out at that size.
  const size = sizes.get(dir) ?? (await look(join(dir, game.entry), { browser, closePage: true })).picture;
  sizes.set(dir, { width: size.width, height: size.height });
  const p = Player.open(game, { width: size.width, height: size.height });
  act(p);
  const seg = p.evidence().segments.at(-1)!;
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-screen-'));
  const input = join(tmp, 'x.input');
  writeFileSync(input, seg.input);
  const shot = await look(join(dir, seg.scene), { tick: seg.ticks, inputFile: input, browser, closePage: true });
  const pic = shot.picture;
  const s = p.screen().raw;
  // A negative control: the list moved by `shift` pixels must stop agreeing.
  if (shift) for (const it of s.items) { it.x += shift; it.y += shift; }
  if (shift && s.camera) { const m = s.camera.vp; void m; s.camera = undefined; s.solids = undefined; s.mode = '2d'; }
  const out: Agreement = { scene: seg.scene, tick: seg.ticks, renderer: shot.renderer, size: `${pic.width}x${pic.height}`, shapes: { ok: 0, of: 0, bad: [] }, texts: { ok: 0, of: 0, bad: [] }, empty: { ok: 0, of: 0 } };
  if (shot.hash !== p.evidence().end.hash) throw new Error(`the player is at ${shot.hash}, headless at ${p.evidence().end.hash}`);
  const flat = s.items.filter((i) => i.depth === undefined && i.kind !== 'text');
  // Flat shapes (2D, and the screen layer over 3D): the middle pixel, where the list says that shape is on top.
  for (const it of flat) {
    if (it.kind === 'image' || it.w < 4 || it.h < 4) continue;
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    if (cx < 1 || cy < 1 || cx > pic.width - 2 || cy > pic.height - 2) continue;
    // A glyph or label may be drawn over the middle: then a point a quarter in. The point and the
    // pixels two around it must all be this shape's, away from text, so no edge is smoothed into it.
    const near = (x: number, y: number): boolean => s.items.some((t) => t.kind === 'text' && x >= t.x - 4 && x <= t.x + t.w + 4 && y >= t.y - 4 && y <= t.y + t.h + 4);
    const clean = (x: number, y: number): boolean => !near(x, y) && [-2, 0, 2].every((dx) => [-2, 0, 2].every((dy) => at(s, x + dx, y + dy) === it));
    const tries: [number, number][] = [[cx, cy], [it.x + it.w / 4, it.y + it.h / 4], [it.x + (3 * it.w) / 4, it.y + (3 * it.h) / 4], [it.x + it.w / 4, it.y + (3 * it.h) / 4], [it.x + (3 * it.w) / 4, it.y + it.h / 4]];
    const spot = tries.find(([x, y]) => clean(x, y));
    if (!spot) continue;
    const [tx, ty] = spot;
    out.shapes.of++;
    const d = dist(px(pic, tx, ty), rgbOf(it.color));
    if (d <= 24) out.shapes.ok++; else if (out.shapes.bad.length < 8) out.shapes.bad.push(`${it.kind} ${it.color} at ${tx.toFixed(0)},${ty.toFixed(0)} is ${px(pic, tx, ty).join(',')}`);
  }
  // 3D: at points on a grid, the box the ray hits. The renderer lights it (sun, shadow, fog), so
  // the pixel is held to the shade the list predicts for that box there, against the same shade
  // of every other colour on the screen: the list's box must be the nearest.
  if (s.mode === '3d') {
    const palette = [...new Set(s.items.filter((i) => i.depth !== undefined).map((i) => i.color))];
    for (let j = 1; j < 12; j++) for (let i = 1; i < 16; i++) {
      const x = (i * pic.width) / 16, y = (j * pic.height) / 12;
      if (flat.some((f) => f.color !== 'transparent' && x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) || s.items.some((t) => t.kind === 'text' && x >= t.x - 2 && x <= t.x + t.w + 2 && y >= t.y - 2 && y <= t.y + t.h + 2)) continue;
      const h = hit(s, x, y);
      if (!h) continue;
      const got = px(pic, x, y);
      // Distance from a pixel to the shades of a colour between shadowed and lit.
      const off = (lit: number[], dark: number[]): number => { let m = Infinity; for (let k = 0; k <= 10; k++) m = Math.min(m, dist(got, lit.map((v, c) => dark[c] + ((v - dark[c]) * k) / 10))); return m; };
      const mine = off(h.lit, h.shadowed);
      const others = palette.filter((c) => c !== h.item.color).map((c) => { const k = rgbOf(c).map((v, ch) => (rgbOf(h.item.color)[ch] ? v / rgbOf(h.item.color)[ch] : 1)); return off(h.lit.map((v, ch) => v * k[ch]), h.shadowed.map((v, ch) => v * k[ch])); });
      out.shapes.of++;
      if (mine <= 30) out.shapes.strict = (out.shapes.strict ?? 0) + 1;
      if (mine <= 30 || others.every((o) => mine <= o)) out.shapes.ok++;
      else if (out.shapes.bad.length < 8) out.shapes.bad.push(`3d ${h.item.color} at ${x.toFixed(0)},${y.toFixed(0)} is ${got.join(',')} (lit ${h.lit.join(',')})`);
    }
  }
  // Text: a pixel near the text's colour somewhere in its box.
  for (const t of s.items.filter((i) => i.kind === 'text' && i.text!.trim())) {
    if (t.x < 0 || t.y < 0 || t.x + t.w > pic.width || t.y + t.h > pic.height) continue;
    out.texts.of++;
    const want = rgbOf(t.color);
    let found = false;
    for (let y = t.y; y < t.y + t.h && !found; y += 1) for (let x = t.x; x < t.x + t.w && !found; x += 1) found = dist(px(pic, x, y), want) <= 60;
    if (found) out.texts.ok++; else if (out.texts.bad.length < 8) out.texts.bad.push(`"${t.text}" ${t.color} at ${t.x.toFixed(0)},${t.y.toFixed(0)}`);
  }
  // Empty points (2D): where the list has nothing, the background.
  if (s.mode === '2d') for (let j = 0; j < 12; j++) for (let i = 0; i < 16; i++) {
    const x = ((i + 0.5) * pic.width) / 16, y = ((j + 0.5) * pic.height) / 12;
    if (at(s, x, y) || s.items.some((t: Item) => t.kind === 'text' && x >= t.x - 2 && x <= t.x + t.w + 2 && y >= t.y - 2 && y <= t.y + t.h + 2)) continue;
    out.empty.of++;
    if (dist(px(pic, x, y), rgbOf(behindAt(s, y))) <= 24) out.empty.ok++;
  }
  return out;
}
