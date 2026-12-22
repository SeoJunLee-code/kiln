// Temporal upscaling (`sky taa=`) while things move, in a real browser (WebGPU). Pictures
// (`read()`) throw the frames before away and settle, so they never show what a moving frame
// does with its history. Here the renderer is read `live` (each read is the next frame, the
// history kept, as on a screen) while a box crosses a still view and while the view moves past
// still boxes, and each live frame is held against the settled picture of the same tick. A frame
// that brings the history along by the wrong motion (the camera's only, or none) leaves the
// thing's old place in it: a trail, as many pixels as the thing covers. Without a browser, or
// without WebGPU (Windows CI), the test is skipped or stops early.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

// A box crossing the view (the camera still), and the camera going past still boxes. Both at
// half the pixels each way. The sky, floor and boxes are far apart in color, so a trail shows.
const BOX = `world hz=60 gravity=0,0
entity watcher
  pos 0 -1 4
  box 0.2 0.2 0.2
  eye 0 -2 7
  sprite color=dimgray
entity sky
  sky #87a8c8 light=0.8 taa=0.5
entity floor
  pos -10 0 -10
  box 20 1 20
  solid
  sprite color=dimgray
entity mover
  pos -4 -1.5 0
  box 1.5 2 1
  vel 6 0 0
  sprite color=gold
`;
const CAMERA = `world hz=60 gravity=0,0
entity walker
  pos -3 -1 4
  box 0.2 0.2 0.2
  vel 5 0 0
  eye 0 -2 7
  sprite color=dimgray
entity sky
  sky #87a8c8 light=0.8 taa=0.5
entity floor
  pos -20 0 -10
  box 40 1 20
  solid
  sprite color=dimgray
entity a
  pos -3 -2 0
  box 0.6 2 0.6
  sprite color=gold
entity b
  pos 0 -2 -1
  box 0.6 2 0.6
  sprite color=tomato
entity c
  pos 3 -2 0
  box 0.6 2 0.6
  sprite color=limegreen
`;

// In the page: the world steps a tick at a time and each tick is drawn as a live frame. Every
// `warm` ticks the last live frame is held against the settled picture of the same tick (the
// first only gives the scene as it starts). Sent back: for each, the pixels far (more than `far`
// in some channel) from the picture, the worst of them, the mean of all channels' differences,
// and how many pixels the scene changed from first to last (the size of what moves). It stops after
// each picture, and going on is a new call.
const PAGE = `
window.L = {
  async *run(text, key, ticks, warm, far) {
    const { parseScene } = await import('./engine/src/scene.ts');
    const { step } = await import('./engine/src/sim.ts');
    const m = await import('./engine/web/view3.ts');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px';
    document.body.append(canvas);
    const loading = [];
    const view = await m.makeView3(canvas, new URL('game/', location.href), loading, (p) => p);
    if (!view || view.name !== 'webgpu') return { renderer: view?.name ?? '' };
    const w = parseScene(text, key + '.kiln').world, eye = w.query('eye', 'pos')[0];
    const far1 = (a, b) => { let n = 0, sum = 0; for (let i = 0; i < a.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) { const e = Math.abs(a[i + c] - b[i + c]); sum += e; d = Math.max(d, e); } if (d > far) n++; } return [n, sum / (a.length * 0.75)]; };
    view.draw(w, eye);
    for (let seen = -1; seen !== loading.length;) { seen = loading.length; await Promise.all(loading); view.draw(w, eye); }
    let worst = 0, mean = 0, counted = 0, first = null, last = null;
    const trail = [], next = async () => { step(w, new Map()); view.draw(w, eye); return (await view.read(true)).rgba; };
    for (let t = 0; t < ticks; t += warm) {
      // A settled picture throws the history away (as after a cut), so after one the live
      // frames run \`warm\` ticks, a screen's worth of history, before the next is held against one.
      for (let i = 1; i < warm; i++) await next();
      const live = await next(), pic = (await view.read()).rgba;
      if (!first) { first = pic; yield; continue; }
      const [n, d] = far1(live, pic);
      trail.push(n); worst = Math.max(worst, n); mean += d; counted++;
      last = pic;
      yield;
    }
    canvas.remove();
    return { renderer: 'webgpu', worst, mean: mean / counted, trail, moved: far1(first, last)[0], pixels: first.length / 4 };
  },
};`;

test('browser 3D (webgpu): temporal upscaling leaves no trail behind a moving box or a moving camera', { skip }, async () => {
  const player = await openPlayer(ex('orrery3d.kiln'), { browser, query: 'renderer=webgpu', width: 320, height: 200 });
  try {
    await player.page.eval(`(() => {${PAGE}})()`);
    for (const [key, text] of [['box', BOX], ['camera', CAMERA]] as const) {
      // One call for each picture that is held against its frame (`yield`), not one for all six: that went past the 30 s a call
      // may take on a busy machine.
      type Held = { renderer: string; worst: number; mean: number; trail: number[]; moved: number; pixels: number };
      await player.page.eval(`void (L.going = L.run(${JSON.stringify(text)}, '${key}', 60, 10, 48))`);
      let r: Held | undefined;
      while (!r) r = (await player.page.eval<{ value?: Held }>(`L.going.next()`)).value;
      if (r.renderer !== 'webgpu') return; // no WebGPU here (Windows CI)
      if (process.env.SHOW) console.log(key, r);
      // What moves covers some 1,700 pixels. Measured here (Chromium's software WebGPU, 2026-12-08),
      // the most far off in a live frame: box 15, camera 44; with each box's motion left out (only
      // the camera's), box 125; with the camera's left out, camera 295. The bound sits between.
      assert.ok(r.moved > 1000, `${key}: the scene hardly changes (${r.moved} pixels), so it tests nothing`);
      assert.ok(r.worst < r.moved / 25, `${key}: a live frame is far from its settled picture in ${r.worst} pixels (moved ${r.moved}): ${r.trail}`);
      assert.ok(r.mean < 1.5, `${key}: live frames differ from settled ones by ${r.mean.toFixed(2)} a channel on average`);
    }
  } finally {
    await player.close();
  }
});
