// Where the display list (src/screen.ts) and the picture the player draws part, over many scenes: the picture's pixels on a
// grid against the list's colour there, and each text the page writes (its fillText calls) against the list's text and box.
//
//   node bench/screenagree.ts [--ticks 2,90,600] [--out FILE.json] SCENE.kiln ...   (- : the scenes named on stdin)
//
// A scene is played with the .input of its name beside it, if there is one. Counted per scene and tick: things the list has
// with another colour under them, and texts that are missing, extra or of another place or size. With `art`, or a shader
// of the game's own, the picture has other colours, so there only the texts are held.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { loadMods } from '../src/load.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { decodePng } from '../src/png.ts';
import type { Picture } from '../src/png.ts';
import { imageLook } from '../src/imagelook.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { at, boundsOf, colorAt, hit, rgbOf, screenOf } from '../src/screen.ts';
import type { ImageLook, Item, Screen } from '../src/screen.ts';
import { hash } from '../src/sim.ts';
import { registry } from '../src/world.ts';
import type { World } from '../src/world.ts';

/** A text as the page wrote it: its box in pixels, by its font's size and its measured width. */
export interface Wrote { s: string; x: number; y: number; w: number; size: number; color: string; alpha: number }
export interface Parted { scene: string; tick: number; kind: string; what: string; points: number }
export interface Agreed { scene: string; tick: number; mode: string; art: boolean; points: number; bad: number; texts: number; badTexts: number; parted: Parted[]; error?: string }

const HOOK = `(() => { const v = document.getElementById('view'), P = CanvasRenderingContext2D.prototype, was = P.fillText; window.wrote = [];
  P.fillText = function (s, x, y) { if (this.canvas === v && String(s).trim()) { const m = this.getTransform(), k = v.width / v.clientWidth, size = parseFloat(/([\\d.]+)px/.exec(this.font)[1]), w = this.measureText(s).width, X = (m.a * x + m.c * y + m.e) / k, Y = (m.b * x + m.d * y + m.f) / k;
    window.wrote.push({ s: String(s), x: this.textAlign === 'left' ? X : this.textAlign === 'right' ? X - w : X - w / 2, y: this.textBaseline === 'top' ? Y : this.textBaseline === 'bottom' ? Y - size : Y - size / 2, w, size, color: String(this.fillStyle), alpha: this.globalAlpha }); } return was.apply(this, arguments); }; })()`;
const px = (p: Picture, x: number, y: number): number[] => { const i = (Math.min(p.height - 1, Math.max(0, Math.round(y))) * p.width + Math.min(p.width - 1, Math.max(0, Math.round(x)))) * 4; return [p.rgba[i], p.rgba[i + 1], p.rgba[i + 2]]; };
const dist = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** What there is about an entity that the picture may turn on, to tell one kind of parting from another. */
function traits(w: World, id: number): string {
  if (id < 0) return 'tile';
  const out = ['pin', 'grid', 'in', 'button', 'slider', 'field', 'meter', 'tabs', 'list', 'rich', 'font', 'wrap', 'menu', 'solid', 'vel', 'rigid', 'round', 'poly', 'quat', 'rot', 'anim', 'slice', 'trigger', 'label', 'theme', 'focus'].filter((c) => w.has(id, c));
  const sp = w.get(id, 'sprite');
  if (sp) for (const k of ['image', 'mesh', 'glyph']) if (sp[k]) out.push(k);
  if (sp && sp.parallax !== undefined && sp.parallax !== 100) out.push('parallax');
  if (sp && sp.alpha !== undefined && sp.alpha !== 100) out.push('alpha');
  return out.join(' ') || 'plain';
}

export function compare(scene: string, w: World, s: Screen, pic: Picture, wrote: Wrote[]): Agreed {
  const art = w.query('art').length > 0 || w.query('shader').length > 0, out: Agreed = { scene, tick: w.tick, mode: s.mode, art, points: 0, bad: 0, texts: 0, badTexts: 0, parted: [] };
  const by = new Map<string, Parted>(), part = (kind: string, id: number | string, what: string): void => { const k = `${kind} ${id}`, p = by.get(k); if (p) p.points++; else by.set(k, { scene, tick: w.tick, kind, what, points: 1 }); };
  const near = (x: number, y: number): boolean => s.items.some((t) => t.kind === 'text' && x >= t.x - 4 && x <= t.x + t.w + 4 && y >= t.y - 4 && y <= t.y + t.h + 4) || wrote.some((t) => x >= t.x - 4 && x <= t.x + t.w + 4 && y >= t.y - 4 && y <= t.y + t.size + 4);
  const NX = 96, NY = 60;
  if (!(art && s.mode === '2d') && !w.query('shader').length) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = ((i + 0.5) * pic.width) / NX, y = ((j + 0.5) * pic.height) / NY;
    if (near(x, y)) continue;
    const it = at(s, x, y);
    // Only a point whose neighbours are the same thing in the list and one colour in the picture: no edge is held.
    if (![-3, 3].every((d) => at(s, x + d, y) === it && at(s, x, y + d) === it && dist(px(pic, x + d, y), px(pic, x, y)) < 12 && dist(px(pic, x, y + d), px(pic, x, y)) < 12)) continue;
    const got = px(pic, x, y);
    if (it?.depth !== undefined) {
      const h = hit(s, x, y)!, off = Math.min(...Array.from({ length: 11 }, (_, k) => dist(got, h.lit.map((v, c) => h.shadowed[c] + ((v - h.shadowed[c]) * k) / 10))));
      out.points++;
      if (off > (it.kind === 'image' ? 90 : 40)) { out.bad++; part('3d thing', it.id, `[${traits(w, it.id)}] ${w.names[it.id] ?? 'tile'} ${it.color}: ${h.lit.join()}..${h.shadowed.join()}, drawn ${got.join()}`); }
      continue;
    }
    // Over a 3D world an empty point shows the sky, which the renderer makes.
    if (!it && s.mode === '3d') { out.points++; if (!w.query('sky').length && dist(got, rgbOf(s.background)) > 40) { out.bad++; part('3d empty', 0, `${got.join()} where nothing is listed`); } continue; }
    const want = rgbOf(colorAt(s, x, y));
    out.points++;
    // A picture is known by a 16 x 16 grid of its colours: held loosely.
    if (dist(got, want) <= (it?.kind === 'image' ? 90 : 24)) continue;
    out.bad++;
    if (it) part(it.kind, it.id, `[${traits(w, it.id)}] ${w.names[it.id] ?? 'tile'} ${it.color}, drawn ${got.join()}`); else part('empty', 0, `nothing listed at ${x.toFixed()},${y.toFixed()}, drawn ${got.join()}`);
  }
  // Texts: each line of the list's text is one the page wrote, there and of that size.
  const on = (x: number, y: number, w: number, h: number): boolean => x + w > 0 && y + h > 0 && x < s.width && y < s.height;
  const left = wrote.filter((q) => on(q.x, q.y, q.w, q.size) && q.alpha > 0), held = s.items.filter((i) => i.kind === 'text' && i.text!.trim() && on(i.x, i.y, i.w, i.h));
  for (const t of held as Item[]) {
    const size = (t as { size?: number }).size, flat = (v: string): string => v.replace(/\[\/?(b|i|u|color|url)(=[^\]]*)?\]/g, '').replace(/\s+/g, '');
    out.texts++;
    // One that stands in a 3D scene is in the renderer's picture, not among what the page wrote: its ink is looked for there.
    if (t.depth !== undefined) {
      if (t.alpha !== undefined) continue;
      const f = Math.min(t.depth / s.fog!, 0.6), sky = s.sky ?? rgbOf(s.background).map((v) => v / 255), ink = rgbOf(t.color).map((v, i) => v * (1 - f) + sky[i] * 255 * f), xs: number[] = [], ys: number[] = [], m = 0.35 * size!, x0 = Math.max(0, t.x - m), y0 = Math.max(0, t.y - m), x1 = Math.min(s.width, t.x + t.w + m), y1 = Math.min(s.height, t.y + t.h + m);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (dist(px(pic, x, y), ink) < 60) { xs.push(x); ys.push(y); }
      if (xs.length < 3) { part('text not drawn', `${t.id} ${t.order}`, `[${traits(w, t.id)}] '${t.text!.slice(0, 40)}' at ${t.x.toFixed()},${t.y.toFixed()} ${t.color}`); out.badTexts++; continue; }
      const l = Math.min(...xs), r = Math.max(...xs), b = Math.max(...ys), a = Math.min(...ys);
      if (t.x >= 0 && t.x + t.w <= s.width && (Math.abs((l + r) / 2 - t.x - t.w / 2) > Math.max(3, size! * 0.6) || (r - l) < t.w * 0.75 - 4 || (r - l) > t.w * 1.15 + 4 || Math.abs((a + b) / 2 - t.y - t.h / 2) > Math.max(3, size! * 0.4))) {
        out.badTexts++;
        part('text box', `${t.id} ${t.order}`, `[${traits(w, t.id)}] '${t.text!.slice(0, 40)}' listed ${[t.x, t.y, t.x + t.w, t.y + t.h].map((v) => v.toFixed()).join()}, ink ${[l, a, r, b].map((v) => v.toFixed()).join()}`);
      }
      continue;
    }
    // The pieces that make it up, in any order they were written.
    const mine = left.filter((q) => flat(t.text!).includes(flat(q.s)) && q.x + q.w > t.x - 60 && q.x < t.x + t.w + 60 && q.y + q.size > t.y - 60 && q.y < t.y + t.h + 60), whole = mine.filter((q) => flat(q.s) === flat(t.text!)), use = whole.length ? [whole.sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))[0]] : mine;
    const say = (kind: string, what: string): void => { out.badTexts++; part(kind, `${t.id} ${t.order}`, `[${traits(w, t.id)}] '${t.text!.slice(0, 40)}' ${what}`); };
    if (!use.length) { say('text not drawn', `at ${t.x.toFixed()},${t.y.toFixed()} ${t.color}`); continue; }
    for (const q of use) left.splice(left.indexOf(q), 1);
    const b = { x: Math.min(...use.map((q) => q.x)), y: Math.min(...use.map((q) => q.y)), r: Math.max(...use.map((q) => q.x + q.w)), b: Math.max(...use.map((q) => q.y + q.size)) }, k = Math.max(...use.map((q) => q.size)), tol = Math.max(3, k * 0.2);
    const d = [t.x - b.x, t.y - b.y, t.x + t.w - b.r, t.y + t.h - b.b];
    if (size !== undefined && Math.abs(size - k) > 0.5) say('text size', `listed ${size.toFixed(1)}, drawn ${k.toFixed(1)}`);
    // A monospaced face is 0.6 of its size wide on Linux and macOS and 0.55 on Windows (Consolas): the width is held to a tenth,
    // and the words to the side they are written from (their left, middle or right), which no face moves.
    else if (Math.abs(d[1]) > tol || Math.abs(d[3]) > tol || Math.abs(d[2] - d[0]) > tol + t.w * 0.1 || Math.min(Math.abs(d[0]), Math.abs(d[2]), Math.abs(d[0] + d[2]) / 2) > tol) say('text box', `listed ${[t.x, t.y, t.x + t.w, t.y + t.h].map((v) => v.toFixed()).join()}, drawn ${[b.x, b.y, b.r, b.b].map((v) => v.toFixed()).join()}`);
    else if (/^#/.test(use[0].color) && dist(rgbOf(use[0].color), rgbOf(t.color)) > 24 && use.length === 1) say('text colour', `listed ${t.color}, drawn ${use[0].color}`);
  }
  for (const q of left) { out.badTexts++; part('text not listed', `${q.s} ${q.x.toFixed()} ${q.y.toFixed()}`, `'${q.s.slice(0, 40)}' at ${q.x.toFixed()},${q.y.toFixed()}`); }
  out.parted = [...by.values()];
  return out;
}

/** A scene in the player and in the list, at each of `ticks` (where it ends, if it ends before). */
export async function agreed(file: string, browser: Browser, ticks: number[]): Promise<Agreed[]> {
  const text = readFileSync(file, 'utf8'), dir = dirname(file), inputFile = file.replace(/\.kiln$/, '.input'), input = existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : undefined, out: Agreed[] = [];
  const player = await openPlayer(file, { browser, width: 960, height: 600, ...(input === undefined ? {} : { inputFile }) });
  try {
    await player.page.eval(HOOK);
    const [cw, ch] = await player.page.eval<number[]>(`(() => { kiln.runTo(0); const v = document.querySelector('canvas:not([hidden])'); return [v.clientWidth, v.clientHeight]; })()`);
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
    const mods = await loadMods(text, file), bounds = boundsOf(parseScene(text, file).world), done = new Set<number>();
    const pictures = new Map<string, ReturnType<typeof imageLook>>(), look: ImageLook = (p, part) => { const k = `${p} ${JSON.stringify(part)}`; if (!pictures.has(k)) pictures.set(k, imageLook(join(dir, p), part)); return pictures.get(k); };
    for (const want of ticks) {
      const w = run(text, { ticks: want, file, mods, ...(input === undefined ? {} : { input, inputFile }) }).world;
      if (done.has(w.tick)) continue;
      done.add(w.tick);
      const shot = await player.page.eval<{ png: string; hash: string; wrote: Wrote[] }>(`(async () => { kiln.runTo(${w.tick}); const s = await kiln.shot(); window.wrote = []; const hash = kiln.runTo(${w.tick}); return { png: s.png, hash, wrote: window.wrote }; })()`);
      if (shot.hash !== hash(w)) throw new Error(`the page is at ${shot.hash}, headless at ${hash(w)}, tick ${w.tick}`);
      out.push(compare(file, w, screenOf(w, bounds, { width: cw, height: ch }, w.events.length, look), decodePng(Buffer.from(shot.png.slice(shot.png.indexOf(',') + 1), 'base64')), shot.wrote));
    }
  } finally { await player.close(); }
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2), opt = (k: string, d: string): string => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
  const ticks = opt('--ticks', '2,90,600').split(',').map(Number), to = opt('--out', '');
  const scenes = args[0] === '-' ? readFileSync(0, 'utf8').split('\n').filter(Boolean) : args, browser = await launch({ args: GPU_SWITCHES }), all: Agreed[] = [], slow: [number, string][] = [];
  // The components a game's scripts define are its own: the next game starts without them.
  const own = new Map(registry);
  for (const file of scenes) {
    registry.clear();
    for (const [k, d] of own) registry.set(k, d);
    const began = performance.now();
    try { all.push(...await agreed(file, browser, ticks)); } catch (e) { all.push({ scene: file, tick: -1, mode: '', art: false, points: 0, bad: 0, texts: 0, badTexts: 0, parted: [], error: (e as Error).message.split('\n')[0].slice(0, 200) }); }
    slow.push([performance.now() - began, file]);
    if (to) writeFileSync(to, JSON.stringify(all));
  }
  await browser.close();
  // By kind and by what the thing is: how many things, in how many scenes, one example.
  const kinds = new Map<string, { n: number; scenes: Set<string>; eg: string }>();
  for (const a of all) for (const p of a.parted) { const k = `${p.kind} ${/^\[[^\]]*\]/.exec(p.what)?.[0] ?? ''}`, e = kinds.get(k) ?? kinds.set(k, { n: 0, scenes: new Set(), eg: `${a.scene}@${a.tick} ${p.what}` }).get(k)!; e.n++; e.scenes.add(a.scene); }
  const sum = (f: (a: Agreed) => number): number => all.reduce((s, a) => s + f(a), 0);
  console.log(`${new Set(all.map((a) => a.scene)).size} scenes, ${all.filter((a) => !a.error).length} pictures: ${sum((a) => a.bad)}/${sum((a) => a.points)} points and ${sum((a) => a.badTexts)} texts of ${sum((a) => a.texts)} part; ${sum((a) => a.parted.length)} things`);
  for (const [k, e] of [...kinds].sort((a, b) => b[1].scenes.size - a[1].scenes.size)) console.log(`${String(e.n).padStart(5)} in ${String(e.scenes.size).padStart(3)}  ${k}  ${e.eg.replace(/\[[^\]]*\] /, '')}`.slice(0, 260));
  console.log(`slowest: ${slow.sort((a, b) => b[0] - a[0]).slice(0, 5).map(([ms, f]) => `${(ms / 1000).toFixed(1)} s ${f}`).join(', ')}`);
  for (const a of all) if (a.error) console.log(`E ${basename(dirname(a.scene))}/${basename(a.scene)}: ${a.error}`);
}
