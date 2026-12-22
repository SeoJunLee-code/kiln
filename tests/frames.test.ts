// Frames between ticks (2D and 3D), the right stick, boxes left out of a 3D view, and what a
// frame costs, in a real browser. Pictures are compared byte for byte: a frame drawn part of the
// way to the next tick is the picture of the world with everything put that far by hand.
// Without a browser on the machine the browser tests are skipped.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { plan } from '../bench/draw3d.ts';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser, Page } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { compress } from '../src/vram.ts';
import { decode } from './blocks.ts';

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });
const sceneFile = (text: string): string => {
  const f = join(mkdtempSync(join(tmpdir(), 'kiln-frames-')), 's.kiln');
  writeFileSync(f, text);
  return f;
};
/** Asserts each entry: a name in brackets is only shown (SHOW=1 prints them), the rest are differing bytes (or a count of faults) that must be 0. */
const zeros = (r: Record<string, unknown>, where: string): void => {
  if (process.env.SHOW) console.log(where, r);
  const bad = Object.entries(r).filter(([k, v]) => !k.startsWith('(') && v !== 0);
  assert.deepEqual(bad, [], `${where}: ${JSON.stringify(r, null, 1)}`);
};

// In the 2D page: the canvas's pixels, and how many bytes two pictures differ in. The player's
// canvas is never read itself: Chrome moves a 2D canvas that is read back a few times from the
// GPU to software, and on macOS the two draw a few edge pixels apart (CI, 2026-12-03: the first
// two pictures differed from the later ones by about 900 bytes). A copy into a canvas made to be
// read keeps the player's on one rasteriser for the whole test.
const PAGE2 = `
window.F = {
  pic() {
    const v = document.getElementById('view'), c = F.scratch ??= document.createElement('canvas');
    if (c.width !== v.width || c.height !== v.height) { c.width = v.width; c.height = v.height; F.g = null; }
    const g = F.g ??= c.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(v, 0, 0);
    return g.getImageData(0, 0, c.width, c.height).data;
  },
  diff(a, b) { if (a.length !== b.length) return -1; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; },
  get(name, comp) { return kiln.world.get(kiln.world.ids.get(name), comp); },
};`;

// A mover one unit a tick, a bar that turns, a floor, and a box pinned to the screen. No camera: the view is fixed.
const FLAT = `world hz=60 gravity=0,0
entity ground
  pos 0 6
  box 20 1
  solid
  sprite color=#808080
entity mover
  pos 1 0
  box 1 1
  vel 60 0
  sprite color=#ff0000
entity bar
  pos 12 2
  box 4 0.5
  rot spin=240 axis=z
  sprite color=#ffff00
entity tag
  pin top-left 0.5 0.5
  box 1 1
  sprite color=#0000ff
`;

test('browser 2D: a frame between ticks draws things that far along, but not a jump, a new thing or a pinned one; seek and shot draw the tick', { skip }, async () => {
  const player = await openPlayer(sceneFile(FLAT), { browser });
  try {
    const r = await player.page.eval<Record<string, unknown>>(`(async () => {${PAGE2}
      const out = {}, mover = F.get('mover', 'pos'), bar = F.get('bar', 'rot');
      // Put the mover and the bar that far from one tick's numbers to the other's, draw the tick as it is, and put them back.
      const byHand = (m0, m1, a0, a1, k, also = () => {}) => {
        const was = [mover.x, bar.angle];
        mover.x = m0 + (m1 - m0) * k; bar.angle = a0 + (a1 - a0) * k; also();
        kiln.draw();
        const p = F.pic();
        [mover.x, bar.angle] = was;
        kiln.draw();
        return p;
      };
      kiln.runTo(2);
      const e2 = F.pic(), m2 = mover.x, a2 = bar.angle;
      kiln.runTo(3);
      const e3 = F.pic(), m3 = mover.x, a3 = bar.angle;
      out['(tick 2 and tick 3 differ by)'] = F.diff(e2, e3);
      kiln.draw(0.5);
      const half = F.pic();
      out['(share 0.5 and tick 3 differ by)'] = F.diff(half, e3);
      out['share 0.5 = mover and bar put half way by hand'] = F.diff(half, byHand(m2, m3, a2, a3, 0.5));
      kiln.draw(0);
      out['share 0 at tick 3 = tick 2'] = F.diff(F.pic(), e2);
      kiln.draw(1);
      out['share 1 = tick 3'] = F.diff(F.pic(), e3);

      // Two ticks in one frame: share 0.5 is three quarters of the way from tick 3 to tick 5.
      kiln.runTo(5);
      const m5 = mover.x, a5 = bar.angle;
      kiln.draw(0.5);
      out['two ticks, share 0.5 = three quarters by hand'] = F.diff(F.pic(), byHand(m3, m5, a3, a5, 0.75));

      // A jump: ten units in a tick is drawn where it lands. (The bar stops turning, so all else stands still.)
      bar.spin = 0;
      F.get('mover', 'vel').x = 600 * 65536;
      kiln.runTo(6);
      const e6 = F.pic();
      out['(the mover jumped units)'] = (mover.x - m5) / 65536;
      kiln.draw(0.5);
      out['a jump of ten units is drawn where it lands'] = F.diff(F.pic(), e6);

      // A new thing is drawn where it is, while the mover goes half way.
      F.get('mover', 'vel').x = -60 * 65536;
      kiln.runTo(7);
      const m7 = mover.x, w = kiln.world, id = w.spawn('late');
      w.add(id, 'pos', { x: 3 * 65536, y: 3 * 65536, z: 0 });
      w.add(id, 'box', { w: 65536, h: 65536, d: 65536 });
      w.add(id, 'vel', { x: 60 * 65536, y: 0, z: 0 });
      w.add(id, 'sprite', { color: '#00ff00' });
      kiln.runTo(8);
      const m8 = mover.x;
      kiln.draw(0.5);
      out['a new thing is drawn where it is, the rest half way'] = F.diff(F.pic(), byHand(m7, m8, bar.angle, bar.angle, 0.5));

      // A pinned box goes where its pin now says at once; the new thing and the mover go half way.
      const late = w.get(id, 'pos'), l8 = late.x, pin = F.get('tag', 'pin');
      kiln.runTo(9);
      pin.dx += 2 * 65536;
      const l9 = late.x;
      kiln.draw(0.5);
      out['a pinned box is not blended'] = F.diff(F.pic(), byHand(m8, mover.x, bar.angle, bar.angle, 0.5, () => { late.x = (l8 + l9) / 2; }));
      late.x = l9;

      // seek and shot show the tick exactly, also straight after a frame between ticks.
      kiln.draw();
      const e9 = F.pic();
      kiln.draw(0.5);
      kiln.seek(9);
      out['seek after a frame between ticks = the tick'] = F.diff(F.pic(), e9);
      kiln.draw(0.5);
      await kiln.shot();
      out['shot after a frame between ticks = the tick'] = F.diff(F.pic(), e9);

      // Rewound: another world, drawn as it is.
      kiln.seek(3);
      kiln.draw(0.5);
      out['after a rewind a frame between ticks is the tick'] = F.diff(F.pic(), e3);
      return out;
    })()`);
    zeros(r, '2D');
    assert.ok((r['(tick 2 and tick 3 differ by)'] as number) > 0 && (r['(share 0.5 and tick 3 differ by)'] as number) > 0, 'nothing moved');
    assert.equal(r['(the mover jumped units)'], 10);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

// The camera follows the hero, a post stands still.
const FOLLOW = `world hz=60 gravity=0,0
entity hero
  pos 0 0
  box 1 1
  vel 60 0
  sprite color=#ff0000
  camera 10 6
entity post
  pos 3 -1
  box 1 2
  sprite color=#ffff00
entity floor
  pos -5 1
  box 30 1
  sprite color=#808080
`;

test('browser 2D: the camera goes between ticks with what it follows, and the page loop draws at the share of a tick that piled up', { skip }, async () => {
  const player = await openPlayer(sceneFile(FOLLOW), { browser });
  try {
    const r = await player.page.eval<Record<string, unknown>>(`(async () => {${PAGE2}
      const out = {}, hero = F.get('hero', 'pos');
      kiln.runTo(2);
      const h2 = hero.x, e2 = F.pic();
      kiln.runTo(3);
      const h3 = hero.x, e3 = F.pic();
      kiln.draw(0.5);
      const half = F.pic();
      hero.x = (h2 + h3) / 2;
      kiln.draw();
      out['share 0.5 = the hero and its camera half way by hand'] = F.diff(half, F.pic());
      hero.x = h3;
      out['(the post moved on the screen by)'] = F.diff(e2, e3);

      // The page's own clock, by hand: requestAnimationFrame is taken over, and each frame is
      // given its time. A paused frame says how much of a tick has piled up (stats().along);
      // the next frame then gets the time for ticks and a half more.
      let frame = null;
      window.requestAnimationFrame = (f) => { frame = f; return 0; };
      for (let i = 0; i < 200 && !frame; i++) await new Promise((r) => setTimeout(r, 10));
      if (!frame) return { 'the loop never asked for a frame': 1 };
      let T = performance.now() + 1000;
      const dt = 1000 / kiln.world.hz;
      const step = (ticks) => {
        kiln.runTo(kiln.world.tick);            // paused
        frame((T += 1));
        const a = kiln.stats().along;
        document.getElementById('pause').click(); // going
        const from = kiln.world.tick;
        frame((T += (ticks + 0.5 - a) * dt));
        const s = kiln.stats(), pic = F.pic();
        kiln.draw(s.along);
        return { ticks: kiln.world.tick - from, along: s.along, same: F.diff(pic, F.pic()), s };
      };
      const one = step(1), two = step(2);
      out['a frame of a tick and a half ran 1 tick'] = one.ticks - 1;
      out['... and was drawn at the share that piled up (0.5)'] = Math.abs(one.along - 0.5) < 1e-6 ? 0 : one.along;
      out['... which is the picture kiln.draw(share) makes'] = one.same;
      out['a frame of two ticks and a half ran 2 ticks'] = two.ticks - 2;
      out['... and was drawn as kiln.draw(share) draws it'] = two.same;
      const s = two.s;
      out['(stats)'] = JSON.stringify(s);
      out['stats are numbers'] = ['sim', 'draw', 'along', 'frames'].every((k) => typeof s[k] === 'number' && s[k] >= 0) && s.gpu === -1 && s.mean.draw >= 0 ? 0 : 1;
      out['the panel shows the frame'] = /\\nframe [\\d.]+ sim [\\d.]+ draw/.test(document.getElementById('state').textContent) ? 0 : 1;
      out['assets: the scene file, with its bytes'] = kiln.assets().some((a) => a.name === 's.kiln' && a.bytes === ${Buffer.byteLength(FOLLOW)}) ? 0 : JSON.stringify(kiln.assets());
      return out;
    })()`);
    zeros(r, '2D camera and loop');
    assert.ok((r['(the post moved on the screen by)'] as number) > 0);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

// The 3D checks, in the player's page with views of its own (T.view), each on a canvas of its own.
// T.pic(view, world, along) draws and returns the pixels once every asset it asks for is there.
const PAGE3 = `
window.T = {
  views: {},
  async view(key) {
    if (this.views[key]) return this.views[key];
    const m = await import('./engine/web/view3.ts');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px';
    document.body.append(canvas);
    const loading = [];
    const view = await m.makeView3(canvas, new URL('game/', location.href), loading, (p) => p);
    // A browser without the renderer asked for (Windows CI has no WebGPU) makes no view: a name
    // that is no renderer's tells the test to stop there. Not kept, so nothing draws with it.
    if (!view) { canvas.remove(); return { name: '' }; }
    view.canvas = canvas; view.loading = loading;
    return (this.views[key] = view);
  },
  async pic(view, w, along) { for (const all = this.draws(view, w, '', along);;) { const { done, value } = await all.next(); if (done) return value; } },
  // The same, stopping after every draw with the name of what is drawn (see \`asked\`).
  async *draws(view, w, name, along) {
    const eye = w.query('eye', 'pos')[0];
    const once = async () => {
      view.draw(w, eye, along);
      if (view.read) return (await view.read()).rgba;
      const c = document.createElement('canvas'); c.width = view.canvas.width; c.height = view.canvas.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(view.canvas, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    let p = await once();
    yield name;
    for (let seen = -1; seen !== view.loading.length;) { seen = view.loading.length; await Promise.all(view.loading); p = await once(); yield name; }
    return p;
  },
  // The picture of the tick as it is, by a view that never draws anything else.
  async exact(w) { return this.pic(await this.view('exact'), w); },
  diff(a, b) { if (a.length !== b.length) return -1; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; },
  async world(text) { return (await import('./engine/src/scene.ts')).parseScene(text, 'test.kiln').world; },
  async run(w, t) { const { step } = await import('./engine/src/sim.ts'); while (w.tick < t) step(w, new Map()); },
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
};`;

/**
 * What a generator's body in the page returns, asked for one draw at a time: the body stops at each \`yield\`, and going on is a
 * new call. Many pictures in one call took 9 s on an idle machine and over the 30 s a call may take on a busy one (CI, 2026-12-22).
 * A call that does not answer says which part it was in and after which draw.
 */
const asked = async (page: Page, part: string, body: string): Promise<Record<string, unknown>> => {
  await page.eval(`void (window.asked = (async function* () {${body}})())`);
  for (let n = 1, last = 'the start'; ; n++) {
    const r = await page.eval<{ done?: boolean; value: any }>(`/* ${part}: draw ${n}, after ${last} */ asked.next()`);
    if (r.done) return r.value;
    last = r.value;
  }
};

const MOVERS = `world hz=60 gravity=0,0
entity hero
  pos 0 -1 0
  box 0.8 1 0.8
  vel 1.5 0 0.6
  eye 0 -7 8
  sprite @ dodgerblue
entity floor
  pos -10 0 -10
  box 20 1 20
  solid
  sprite color=dimgray
entity slider
  pos -3 -1 2
  box 1 1 1
  vel 3 0 0
  sprite color=gold
entity top
  pos 2 -1.5 -1
  box 1 1 1
  rot spin=240 axis=y
  sprite color=tomato
entity tumbler
  pos -2 -2 -2
  box 1 0.6 1.4
  quat sx=80 sy=140 sz=30
  sprite color=limegreen
entity lamp
  pos 0 -3 0
  vel 1 0 0
  light color=orange range=8
entity map
  pos -4 -1 -6
  tiles plane=xz
    #.#.#
    .....
    #.#.#
`;

const YARD = `world hz=60 gravity=0,0
entity hero
  pos 5 -1 5
  box 0.8 1 0.8
  vel
  eye 0 -3 6 drag=1 wall=1
  sprite @ dodgerblue
entity floor
  pos 0 0 0
  box 14 1 14
  solid
  sprite color=darkolivegreen
entity back
  pos 3 -3 7.5
  box 5 3 0.5
  solid
  sprite color=peru
entity post
  pos 8 -2 3
  box 0.6 2 0.6
  rot 30 axis=y
  sprite color=gold
`;

// Two meshes (boxes and gems) in a row much wider than the view: culled on the CPU, the gems' instances start further forward than with all of them.
const ROW = `world hz=60 gravity=0,0
prefab gem
  box 0.8 0.8 0.8
  sprite mesh=gem.obj color=gold
entity hero
  pos 0 -1 0
  box 0.8 1 0.8
  eye 0 -2 4
  sprite @ dodgerblue
entity row
  pos -30 -1 -1
  tiles plane=xz spawn=g:gem
    ${'#g.'.repeat(20)}#
`;

// Rows of boulders of about 5,000 triangles (rock.glb) going off into the distance, with levels of detail (`sky lod`, src/lod.ts).
const ROCKS = `world hz=60 gravity=0,0
prefab rock
  box 1.8 1.3 1.6
  sprite mesh=rock.glb
entity hero
  pos 0 -1 0
  box 0.8 1 0.8
  eye 0 -2 4
  sprite @ dodgerblue
entity heavens
  sky #9aa8b4 fog=70 cull=1 lod=1
entity rocks
  pos -13 -1 -44
  tiles plane=xz spawn=r:rock
${'    r..r..r..r..r..r..r..r..r\n    .\n    .\n    .\n'.repeat(11)}`;

for (const renderer of ['webgpu', 'webgl2']) test(`browser 3D (${renderer}): culling, frames between ticks, the camera, the stick and the GPU clock`, { skip }, async () => {
  // The page plays the orrery (so the examples' meshes and models are there); the other scenes are worlds made in the page.
  const player = await openPlayer(ex('orrery3d.kiln'), { browser, query: `renderer=${renderer}`, width: 640, height: 400 });
  try {
    const got = await player.page.eval<string>(`(async () => {${PAGE3}
      return (await T.view('a')).name;
    })()`);
    if (got !== renderer) return; // this browser has no ${renderer}
    const scenes = { plan: plan(40), rig: readFileSync(ex('rig3d.kiln'), 'utf8'), movers: MOVERS, yard: YARD };

    // Culling: the picture is the same with every box drawn; out of sight boxes are left out.
    const cull = await player.page.eval<Record<string, unknown>>(`(async () => {
      const out = {}, scenes = ${JSON.stringify(scenes)}, view = await T.view('a');
      kiln.runTo(100);
      const cases = [['plan', await T.world(scenes.plan), 0], ['orrery3d', kiln.world, 100], ['rig3d', await T.world(scenes.rig), 15]];
      for (const [name, w, tick] of cases) {
        await T.run(w, tick);
        const e = w.get(w.query('eye', 'pos')[0], 'eye'), was = w.read(w.query('eye', 'pos')[0], 'eye');
        for (const [zoom, turn, fov] of [[1, 0, 0], [0.5, 200, 0], [0.2, 135, 80]]) {
          e.x = Math.round(was.x * zoom); e.y = Math.round(was.y * zoom); e.z = Math.round(was.z * zoom);
          e.turn = (was.turn || 0) + turn * 65536; e.fov = fov || was.fov;
          view.stats.all = false;
          const cut = await T.pic(view, w), s = { ...view.stats };
          view.stats.all = true;
          const all = await T.pic(view, w);
          view.stats.all = false;
          out[name + ' ' + [zoom, turn, fov] + ': all boxes drawn = some left out'] = T.diff(cut, all);
          if (name === 'plan' && zoom === 1) out['plan: boxes are left out'] = s.culled > 0 ? 0 : s;
          out['(' + name + ' ' + [zoom, turn, fov] + ' drawn/shadow/left out)'] = [s.drawn, s.shadow, s.culled].join('/');
        }
        Object.assign(e, was);
      }
      return out;
    })()`);
    zeros(cull, `${renderer} culling`);

    // Culling on the GPU (`sky cull`, web/cull.ts): the same pictures as with every box drawn, with
    // the camera moved between them and the boxes not (so the instances are not built again), after
    // drawing on the CPU in between, and after things moved; a turn of the camera sends no instances.
    if (renderer === 'webgpu') zeros(await asked(player.page, 'culling on the GPU', `
      const out = {}, scenes = ${JSON.stringify(scenes)}, view = await T.view('g'), sky = '\\nentity heavens\\n  sky cull=1\\n';
      for (const [name, text, tick] of [['plan', scenes.plan, 0], ['rig3d', scenes.rig, 15], ['movers', scenes.movers, 20], ['row', ${JSON.stringify(ROW)}, 0], ['orrery3d', ${JSON.stringify(readFileSync(ex('orrery3d.kiln'), 'utf8'))}, 100]]) {
        const w = await T.world(text + sky);
        await T.run(w, tick);
        const e = w.get(w.query('eye', 'pos')[0], 'eye'), was = w.read(w.query('eye', 'pos')[0], 'eye'), cameras = [[1, 0, 0], [0.5, 200, 0], [0.2, 135, 80]];
        const at = ([zoom, turn, fov]) => { e.x = Math.round(was.x * zoom); e.y = Math.round(was.y * zoom); e.z = Math.round(was.z * zoom); e.turn = (was.turn || 0) + turn * 65536; e.fov = fov || was.fov; };
        const picked = [], sent = [];
        for (const c of cameras) { at(c); picked.push(yield* T.draws(view, w, name)); sent.push(view.stats.bytes); }
        view.stats.all = true;
        for (const [k, c] of cameras.entries()) { at(c); out[name + ' ' + c + ': picked on the GPU = all boxes drawn'] = T.diff(picked[k], yield* T.draws(view, w, name)); }
        view.stats.all = false;
        // Picked on the GPU again after the renderer wrote the instances itself, and after things moved.
        at(cameras[1]);
        out[name + ': picked again after every box was drawn = picked before'] = T.diff(picked[1], yield* T.draws(view, w, name));
        await T.run(w, tick + 7);
        const moved = yield* T.draws(view, w, name);
        view.stats.all = true;
        const all = yield* T.draws(view, w, name);
        out[name + ': things moved, picked on the GPU = all boxes drawn'] = T.diff(moved, all);
        view.stats.all = false;
        // A frame with temporal upscaling culls on the CPU into the same buffer; the next without it picks on the GPU from all of them again.
        const heavens = w.get(w.query('sky')[0], 'sky');
        at(cameras[0]);
        view.stats.all = true;
        const near = yield* T.draws(view, w, name);
        view.stats.all = false;
        heavens.taa = 32768;
        yield* T.draws(view, w, name);
        out['(' + name + ' culled on the CPU with temporal upscaling)'] = view.stats.culled;
        heavens.taa = 0;
        out[name + ': picked on the GPU after a frame culled on the CPU = all boxes drawn'] = T.diff(yield* T.draws(view, w, name), near);
        out[name + ': the camera moved, no instances sent'] = sent.slice(1).filter((b) => b !== 0).length;
        out['(' + name + ' bytes sent per camera)'] = sent.join(' ');
      }
      return out;
    `), 'webgpu culling on the GPU');

    // Levels of detail (`sky lod`): picked by the compute pass, the same pictures as picked on the
    // CPU, with the camera moved and nothing sent; the levels are drawn (not the full model) away
    // from the camera, and with lod=0 every box takes the full model again.
    if (renderer === 'webgpu') zeros(await asked(player.page, 'levels of detail', `
      const out = {}, view = await T.view('l'), w = await T.world(${JSON.stringify(ROCKS)});
      await T.run(w, 0);
      const e = w.get(w.query('eye', 'pos')[0], 'eye'), was = w.read(w.query('eye', 'pos')[0], 'eye'), heavens = w.get(w.query('sky')[0], 'sky');
      const at = ([zoom, turn, fov]) => { e.x = Math.round(was.x * zoom); e.y = Math.round(was.y * zoom); e.z = Math.round(was.z * zoom); e.turn = (was.turn || 0) + turn * 65536; e.fov = fov || was.fov; };
      const full = [];
      heavens.lod = 0;
      for (const c of [[1, 0, 0], [3, 30, 0]]) { at(c); full.push(yield* T.draws(view, w, 'lod=' + heavens.lod)); }
      heavens.lod = 1;
      for (const [k, c] of [[1, 0, 0], [3, 30, 0], [0.5, 200, 0], [0.3, 135, 80]].entries()) {
        at(c);
        const picked = yield* T.draws(view, w, 'lod=' + heavens.lod), sent = view.stats.bytes;
        view.stats.all = true;
        out[c + ': levels picked on the GPU = picked on the CPU'] = T.diff(picked, yield* T.draws(view, w, 'lod=' + heavens.lod));
        view.stats.all = false;
        if (k) out[c + ': the camera moved, no instances sent'] = sent;
        if (k < 2) out[c + ': levels drawn, not the full model'] = T.diff(picked, full[k]) > 0 ? 0 : 'the same';
        if (k < 2) out['(' + c + ' levels and the full model differ by)'] = T.diff(picked, full[k]);
      }
      heavens.lod = 0;
      at([3, 30, 0]);
      out['lod=0: the full model again'] = T.diff(yield* T.draws(view, w, 'lod=' + heavens.lod), full[1]);
      return out;
    `), 'webgpu levels of detail');

    // A frame where nothing changed sends no instances: not with every box drawn either (the
    // plan's 1,000-odd boxes), and again after the camera or a thing moved.
    const sent = await player.page.eval<Record<string, unknown>>(`(async () => {
      const out = {}, view = await T.view('d'), w = await T.world(${JSON.stringify(scenes.plan)});
      const eye = w.query('eye', 'pos')[0], e = w.get(eye, 'eye'), bytes = [];
      // Offscreen, WebGPU draws in read; WebGL2 has drawn already.
      const frame = async () => { view.draw(w, eye); if (view.read) await view.read(); bytes.push(view.stats.bytes); };
      for (const all of [false, true]) {
        view.stats.all = all;
        await frame(); await frame();
        e.turn += 10 * 65536;
        await frame(); await frame();
        w.get(eye, 'pos').x += 65536;
        await frame(); await frame();
      }
      view.stats.all = false;
      out['(bytes sent: first, still, camera turned, still, a thing moved, still; then with all boxes)'] = bytes.join(' ');
      out['a frame where something changed sends instances'] = bytes.filter((b, i) => i % 2 === 0 && !(b > 0)).length;
      out['a still frame sends none'] = bytes.filter((b, i) => i % 2 === 1 && b !== 0).length;
      return out;
    })()`);
    zeros(sent, `${renderer} uploads`);

    // Frames between ticks (the 3D view's own ease): the picture is the world put that far by hand.
    const blend = await player.page.eval<Record<string, unknown>>(`(async () => {
      const out = {}, view = await T.view('b');
      let w = await T.world(${JSON.stringify(MOVERS)});
      const id = (n) => w.ids.get(n), ids = ['hero', 'slider', 'lamp'].map(id);
      const places = () => ids.map((i) => w.read(i, 'pos'));
      const turns = () => [w.get(id('top'), 'rot').angle, w.read(id('tumbler'), 'quat')];
      // Everything put k of the way from one tick's numbers (p0, t0) to another's (p1, t1).
      const put = (p0, p1, t0, t1, k) => {
        ids.forEach((i, n) => { const p = w.get(i, 'pos'); for (const c of ['x', 'y', 'z']) p[c] = p0[n][c] + (p1[n][c] - p0[n][c]) * k; });
        w.get(id('top'), 'rot').angle = t0[0] + (t1[0] - t0[0]) * k;
        const q = w.get(id('tumbler'), 'quat'), a = t0[1], b = t1[1], dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
        for (const c of ['x', 'y', 'z', 'w']) q[c] = a[c] + (b[c] * (dot < 0 ? -1 : 1) - a[c]) * k;
      };
      const back = (p, t) => { ids.forEach((i, n) => Object.assign(w.get(i, 'pos'), p[n])); w.get(id('top'), 'rot').angle = t[0]; Object.assign(w.get(id('tumbler'), 'quat'), t[1]); };

      await T.run(w, 10);
      const p10 = places(), t10 = turns(), e10 = await T.pic(view, w);
      out['a view that has drawn before = a fresh view'] = T.diff(e10, await T.exact(w));
      await T.run(w, 11);
      const p11 = places(), t11 = turns();
      const half = await T.pic(view, w, 0.5), zero = await T.pic(view, w, 0), e11 = await T.pic(view, w);
      out['along=0 at tick 11 = tick 10'] = T.diff(zero, e10);
      out['no along = a fresh view'] = T.diff(e11, await T.exact(w));
      out['(along=0.5 and tick 11 differ by)'] = T.diff(half, e11);
      put(p10, p11, t10, t11, 0.5);
      out['along=0.5 = everything half way by hand'] = T.diff(half, await T.exact(w));
      back(p11, t11);
      // (The view takes a rot the short way between two quaternions, which is the angle half way
      // at 0.5 only: the top stops turning here, and the tumbler's quaternion is put by hand.)
      w.get(id('top'), 'rot').spin = 0;
      await T.pic(view, w);
      await T.run(w, 13);
      const p13 = places(), t13 = turns(), two = await T.pic(view, w, 0.5);
      put(p11, p13, t11, t13, 0.75);
      out['two ticks later, along=0.5 = three quarters by hand'] = T.diff(two, await T.exact(w));
      back(p13, t13);

      // A jump, and a new thing: drawn where they are, with all else standing still.
      for (const n of ['hero', 'slider', 'lamp']) { const v = w.get(id(n), 'vel'); v.x = v.y = v.z = 0; }
      w.get(id('top'), 'rot').spin = 0;
      const tq = w.get(id('tumbler'), 'quat'); tq.sx = tq.sy = tq.sz = 0;
      await T.pic(view, w);
      await T.run(w, 14);
      w.get(id('slider'), 'pos').x += 10 * 65536;
      out['a jump of 10 units is not blended'] = T.diff(await T.pic(view, w, 0.5), await T.exact(w));
      await T.run(w, 15);
      const late = w.spawn('late');
      w.add(late, 'pos', { x: 65536, y: -2 * 65536, z: 65536 });
      w.add(late, 'box', { w: 65536, h: 65536, d: 65536 });
      out['a new thing is not blended'] = T.diff(await T.pic(view, w, 0.5), await T.exact(w));

      // Tiles changed while it runs are drawn as a fresh view draws them.
      const t = w.get(id('map'), 'tiles');
      t.rows = t.rows.replace('#', '.');
      out['tiles: a cell taken out of rows'] = T.diff(await T.pic(view, w), await T.exact(w));
      t.solid = '';
      out['tiles: solid changed'] = T.diff(await T.pic(view, w), await T.exact(w));
      w.get(id('map'), 'pos').x += 65536;
      out['tiles: the map moved'] = T.diff(await T.pic(view, w), await T.exact(w));

      // The eye's turn goes between ticks; more than a quarter turn in a tick is a cut.
      const e = w.get(id('hero'), 'eye');
      await T.run(w, 16);
      await T.pic(view, w);
      await T.run(w, 17);
      e.turn = 40 * 65536;
      const turned = await T.pic(view, w, 0.5);
      e.turn = 20 * 65536;
      out['eye turn 0 -> 40 at along=0.5 = turn 20'] = T.diff(turned, await T.exact(w));
      await T.run(w, 18);
      await T.pic(view, w);
      await T.run(w, 19);
      e.turn = 150 * 65536;
      out['eye turn 20 -> 150 is a cut'] = T.diff(await T.pic(view, w, 0.5), await T.exact(w));
      return out;
    })()`);
    zeros(blend, `${renderer} blending`);
    assert.ok((blend['(along=0.5 and tick 11 differ by)'] as number) > 0, 'nothing moved between ticks 10 and 11');

    // The camera a wall pulls in, the stick, and the GPU clock.
    const yard = await player.page.eval<Record<string, unknown>>(`(async () => {
      const out = {}, view = await T.view('c'), w = await T.world(${JSON.stringify(YARD)});
      const back = w.ids.get('back'), solid = w.get(back, 'solid'), e = w.get(w.ids.get('hero'), 'eye');
      // The camera goes back out over about 0.2 s of the page's clock: that clock is the test's
      // here, so a slow machine (CI, 137 ms a frame) does not see it out before the first frame.
      // T.pic may draw more than once for one picture; the clock is set before it, not between.
      const clock = { t: 1e6 };
      let near, far;
      Object.defineProperty(performance, 'now', { value: () => clock.t, configurable: true, writable: true });
      try {
        near = await T.pic(view, w);
        w.drop(back, 'solid');
        far = await T.pic(view, w);
        out['(the wall pulls the camera in: with and without differ by)'] = T.diff(near, far);
        w.add(back, 'solid', solid);
        out['between ticks the camera comes in at once'] = T.diff(await T.pic(view, w, 0.5), near);
        w.drop(back, 'solid');
        clock.t += 16;
        out['going out it is still near on the first frame'] = T.diff(await T.pic(view, w, 0.5), far) > 0 ? 0 : 1;
        clock.t += 1000;
        out['a second later it is out'] = T.diff(await T.pic(view, w, 0.5), far);
        out['a picture without along is where the tick puts it'] = T.diff(await T.pic(view, w), far);
      } finally { delete performance.now; }

      // Half a second at full throw is a quarter turn; back the other way is where it was; without drag nothing.
      view.stick(1, 0, 500);
      const stuck = await T.pic(view, w);
      e.turn = -90 * 65536;
      out['stick(1, 0, 500) = turn -90'] = T.diff(stuck, await T.exact(w));
      e.turn = 0;
      view.stick(-1, 0, 500);
      out['stick(-1, 0, 500) brings the first picture back'] = T.diff(await T.pic(view, w), far);
      e.drag = 0;
      view.stick(1, 0, 500);
      out['without drag the stick does nothing'] = T.diff(await T.pic(view, w), far);
      e.drag = 1;

      // The GPU's clock: a time where the browser has the feature, and the same picture.
      const has = ${renderer === 'webgpu'} && !!(await navigator.gpu?.requestAdapter())?.features.has('timestamp-query');
      view.stats.time = true;
      for (let i = 0; i < 6 && view.stats.gpu < 0; i++) { await T.pic(view, w); await T.wait(30); }
      out['(gpu ms, and whether the browser has the clock)'] = view.stats.gpu + ' ' + has;
      out['the GPU clock gives a time where there is one'] = !has || view.stats.gpu >= 0 ? 0 : 1;
      out['the picture is the same with the clock on'] = T.diff(await T.pic(view, w), far);
      view.stats.time = false;
      return out;
    })()`);
    zeros(yard, `${renderer} camera`);

    // The player's own loop: a gamepad's right stick turns its view by the frame's time (two
    // frames of 250 ms at full throw: a quarter turn, and up then walks to the right).
    const stick = await player.page.eval<Record<string, unknown>>(`(async () => {
      const out = {}, w = kiln.world, e = w.get(w.query('eye', 'pos')[0], 'eye');
      await kiln.shot();
      let frame = null;
      window.requestAnimationFrame = (f) => { frame = f; return 0; };
      for (let i = 0; i < 200 && !frame; i++) await T.wait(10);
      const pad = { axes: [0, 0, 1, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [pad];
      let T0 = performance.now() + 1000;
      e.drag = 1;
      frame((T0 += 16));
      const was = kiln.view3.key('up');
      frame((T0 += 250));
      frame((T0 += 250));
      out['(up before, and after half a second of the stick)'] = was + ' ' + kiln.view3.key('up');
      out['the right stick turned the view a quarter'] = kiln.view3.key('up') === 'right' ? 0 : 1;

      // The loop has nothing drawn again that would come out as the picture on the page: paused
      // with the stick at rest, no frame draws; the stick drawn back draws; running, the orrery's
      // planets move and every frame draws.
      const s3 = kiln.view3.stats, pictures = (n, ms = 16) => { const was = s3.frames; for (let i = 0; i < n; i++) frame((T0 += ms)); return s3.frames - was; };
      pad.axes[2] = 0;
      pictures(1);
      const still = pictures(10);
      pad.axes[2] = -1;
      const swung = pictures(3);
      pad.axes[2] = 0;
      document.getElementById('pause').click();
      // Running frames longer than a tick: each runs one. Paused, the orrery has not ticked since
      // it began, so a 16 ms frame that ran no tick (the share piled up before was under 2/3 ms,
      // as real time left it: macOS CI, 1 run in about 25) has nothing that moved, and rightly
      // draws nothing again.
      const going = pictures(5, 17);
      document.getElementById('pause').click();
      out['(pictures drawn: 10 paused frames, 3 with the stick, 5 running)'] = [still, swung, going].join(' ');
      out['paused, the loop draws no picture again'] = still;
      out['a stick held draws every frame'] = swung === 3 ? 0 : 1;
      out['running, every frame draws'] = going === 5 ? 0 : 1;
      out['(stats in 3D)'] = JSON.stringify(kiln.stats());
      out['stats carry the renderer counts'] = typeof kiln.stats().drawn === 'number' ? 0 : 1;
      return out;
    })()`);
    zeros(stick, `${renderer} stick`);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

// A trigger without a sprite (a pit to fall into) is not seen in 3D; a wall without a sprite is.
test('browser 3D (webgl2): a trigger without a sprite is not drawn, a solid without one is', { skip }, async () => {
  const player = await openPlayer(ex('orrery3d.kiln'), { browser, query: 'renderer=webgl2', width: 320, height: 200 });
  try {
    const base = 'world hz=60 gravity=0,0\nentity hero\n  pos 0 -1 0\n  box 1 1 1\n  eye 0 -6 8\n  sprite @ gold\n';
    const r = await player.page.eval<Record<string, unknown> | string>(`(async () => {${PAGE3}
      const view = await T.view('t');
      if (view.name !== 'webgl2') return 'no webgl2';
      const pic = async (text) => T.pic(view, await T.world(${JSON.stringify(base)} + text));
      const none = await pic(''), pit = await pic('entity pit\\n  pos -4 1 -4\\n  box 8 1 8\\n  trigger hero fell\\n');
      const wall = await pic('entity wall\\n  pos -4 1 -4\\n  box 8 1 8\\n  solid\\n');
      return { 'a spriteless trigger changes no pixel': T.diff(none, pit), 'a spriteless solid is drawn': T.diff(none, wall) > 1000 ? 0 : T.diff(none, wall) };
    })()`);
    if (typeof r === 'string') return;
    zeros(r, 'spriteless trigger');
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

// N10: the WebGPU renderer draws at the step of STEPS the GPU's clock asks for (web/mesh.ts
// `tune`). A fake clock (stats.fake) stands in for the GPU's, each picture read being one reading.
// A page pictures are checked on (?offscreen) stays at the best whatever the clock says.
test('browser 3D (webgpu): graphics settings follow a fake GPU clock, and stay put on the checked path', { skip }, async () => {
  const { STEPS, TUNE } = await import('../web/mesh.ts');
  const run = async (query: string, fake: number, n: number) => {
    const player = await openPlayer(ex('orrery3d.kiln'), { browser, query: `renderer=webgpu${query}`, width: 640, height: 400 });
    try {
      return await player.page.eval<{ renderer: string; steps: number[]; widths: number[]; first: number[]; last: number[]; errors: number }>(`(async () => {
        const view = kiln.view3;
        if (view?.name !== 'webgpu') return { renderer: view?.name ?? '' };
        const canvas = document.getElementById('view3d'), steps = [], widths = [];
        const pic = async () => { kiln.draw(); return Array.from((await view.read()).rgba.filter((_, i) => i % 4 === 1 && i % 64 === 1)); };
        // The meshes (spire.obj, gem.obj) arrive after the page opens: a first picture taken before
        // them has their boxes where later ones have the meshes. shot() waits for every asset.
        await kiln.shot();
        const first = await pic();
        view.stats.fake = ${fake};
        let last = first;
        for (let i = 0; i < ${n}; i++) {
          last = await pic();
          if (steps[steps.length - 1] !== view.stats.step) { steps.push(view.stats.step); widths.push(canvas.width); }
        }
        return { renderer: 'webgpu', steps, widths, first, last, step: kiln.stats().step };
      })()`);
    } finally { assert.deepEqual(player.page.errors(), []); await player.close(); }
  };
  const { WINDOW, SETTLE, BUDGET } = TUNE, full = 640;
  // Slow: down a step per window (and the SETTLE readings after a change).
  const slow = await run('&quality=auto', BUDGET * 3, 3 * (WINDOW + SETTLE));
  if (process.env.SHOW) console.log(slow);
  if (slow.renderer !== 'webgpu') return; // no WebGPU here (Windows CI)
  assert.deepEqual(slow.steps, [0, 1, 2, 3]);
  assert.deepEqual(slow.widths, [0, 1, 2, 3].map((k) => Math.round(full * STEPS[k][0])));
  assert.ok(slow.last.some((g) => g > 0), 'a cheaper step still draws');
  // Each page opens its own WebGPU device; under load a later page can be left without one,
  // and then (as everywhere in these tests) there is nothing on it to check.
  const fast = await run('&quality=auto', BUDGET / 4, WINDOW + SETTLE);
  // Under half the budget at the best step: nothing to go up to.
  if (fast.renderer === 'webgpu') assert.deepEqual(fast.steps, [0]);
  // The checked path: offscreen and no ?quality, the clock is not followed and the picture does not change.
  const checked = await run('', BUDGET * 3, 2 * (WINDOW + SETTLE));
  if (checked.renderer === 'webgpu') {
    assert.deepEqual([checked.steps, checked.widths], [[0], [full]]);
    assert.deepEqual(checked.last, checked.first);
  }
  // ?quality=N: that step, whatever the clock says.
  const third = await run('&quality=3', BUDGET / 4, WINDOW + SETTLE);
  if (third.renderer === 'webgpu') assert.deepEqual(third.widths, [Math.round(full * STEPS[3][0])]);
});

test('a built game carries no frame split and no renderer stats; WebGPU keeps the GPU clock for its settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-out-'));
  for (const f of ['arena3d.kiln', 'gem.obj', 'spire.obj']) copyFileSync(ex(f), join(dir, f));
  build(join(dir, 'arena3d.kiln'), out);
  const js = (f: string): string => readFileSync(join(out, 'engine', f), 'utf8');
  assert.ok(!js('web/gpu.js').includes('stats'), 'gpu.js has stats');
  assert.ok(js('web/gpu.js').includes('timestamp') && js('web/mesh.js').includes('function tune('), 'gpu.js chooses its settings by the GPU clock');
  for (const word of ['stats', 'split.sim', 'getEntriesByType']) assert.ok(!js('web/player.js').includes(word), `player.js has '${word}'`);
  assert.ok(!js('web/view3.js').includes('stats'), 'view3.js has stats');
  // What a built game does keep: frames between ticks and the stick.
  assert.ok(js('web/player.js').includes('acc/dt') && js('web/player.js').includes('.stick('));
});

// Compressed textures: the GPU reads each block format as tests/blocks.ts does (the specifications),
// texel for texel, BC1 and BC3 within 2 of 255 (a GPU may round the steps between the ends its own
// way: software Vulkan within 1, Apple's within 2), ETC2 RGB8 and RGBA8 exactly.
test('browser 3D (webgpu): the GPU unpacks the blocks src/vram.ts writes as the specifications say', { skip }, async () => {
  const w = 16, h = 16, image = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Flat blocks, gradients, edges and noise, and an alpha that ramps, steps and stays.
    const n = (Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 24);
    const by = y >> 2, bx = x >> 2;
    image.set(by === 0 ? [200, 40, 30, bx === 0 ? 255 : x * 16] : by === 1 ? [x * 16, y * 12, 255 - x * 8, x < 8 ? 0 : 255] : by === 2 ? [n, (n * 3) & 255, (n * 7) & 255, n] : [x * 9 + n / 8, 128, y * 9, 255 - y * 4], (y * w + x) * 4);
  }
  const cases = (['bc', 'etc2'] as const).flatMap((family) => [false, true].map((alpha) => ({
    family, alpha, feature: `texture-compression-${family}`, format: family === 'bc' ? `bc${alpha ? 3 : 1}-rgba-unorm` : `etc2-rgb${alpha ? 'a' : ''}8unorm`,
    data: [...compress(image, w, h, family, alpha)], bpr: (w / 4) * (alpha ? 16 : 8),
  })));
  const player = await openPlayer(ex('depot3d.kiln'), { browser, query: 'renderer=webgpu', width: 64, height: 64 });
  try {
    const got = await player.page.eval<Record<string, number[] | string>>(`(async () => {
      const cases = ${JSON.stringify(cases)}, out = {}, adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return out;
      const device = await adapter.requestDevice({ requiredFeatures: ['texture-compression-bc', 'texture-compression-etc2'].filter((f) => adapter.features.has(f)) });
      const module = device.createShaderModule({ code: \`@group(0) @binding(0) var t: texture_2d<f32>;
        @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { let p = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0)); return vec4f(p[i], 0.0, 1.0); }
        @fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f { return textureLoad(t, vec2i(p.xy), 0); }\` });
      const pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] } });
      for (const c of cases) {
        if (!device.features.has(c.feature)) { out[c.format] = 'not here'; continue; }
        const tex = device.createTexture({ size: [${w}, ${h}], format: c.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        device.queue.writeTexture({ texture: tex }, new Uint8Array(c.data), { bytesPerRow: c.bpr }, [${w}, ${h}]);
        const target = device.createTexture({ size: [${w}, ${h}], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        const buffer = device.createBuffer({ size: 256 * ${h}, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }] }));
        pass.draw(3);
        pass.end();
        encoder.copyTextureToBuffer({ texture: target }, { buffer, bytesPerRow: 256 }, [${w}, ${h}]);
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const rows = new Uint8Array(buffer.getMappedRange()), px = [];
        for (let y = 0; y < ${h}; y++) px.push(...rows.subarray(y * 256, y * 256 + ${w * 4}));
        out[c.format] = px;
      }
      return out;
    })()`);
    if (!Object.keys(got).length) return; // no WebGPU here
    const out: Record<string, unknown> = {};
    for (const c of cases) {
      const g = got[c.format];
      if (typeof g === 'string') { out[`(${c.format})`] = g; continue; }
      const want = decode(Uint8Array.from(c.data), w, h, c.family, c.alpha);
      let worst = 0, at = -1;
      for (let i = 0; i < want.length; i++) { const d = Math.abs(want[i] - g[i]); if (d > worst) { worst = d; at = i; } }
      out[`${c.format}: as the specification reads it`] = worst <= (c.family === 'bc' ? 2 : 0) ? 0 : `off by ${worst} at texel ${at >> 2} channel ${at & 3}`;
    }
    zeros(out, 'block formats');
  } finally { await player.close(); }
});

// Compressed textures (`sky vram`, src/vram.ts): the GPU unpacks the blocks src/vram.ts writes into
// the picture the plain images give, give or take what the block formats lose; in BC (what this
// browser's GPU picks) and in ETC2 (asked for with ?vram=). A table written wrong would show here.
test('browser 3D (webgpu): compressed textures are drawn close to the plain images, in BC and in ETC2', { skip }, async () => {
  const depot = readFileSync(ex('depot3d.kiln'), 'utf8'), out: Record<string, unknown> = {}, sums: number[] = [];
  for (const family of ['', 'etc2']) {
    const player = await openPlayer(ex('depot3d.kiln'), { browser, query: `renderer=webgpu${family ? `&vram=${family}` : ''}`, width: 480, height: 360 });
    try {
      const got = await player.page.eval<{ name: string; share: number; changed: number; sum: number }>(`(async () => {${PAGE3}
        const view = await T.view('v');
        if (view.name !== 'webgpu') return { name: view.name };
        const plain = await T.world(${JSON.stringify(depot.replace(' vram=1', ''))}), packed = await T.world(${JSON.stringify(depot)});
        await T.run(plain, 20);
        await T.run(packed, 20);
        const a = await T.pic(view, plain), b = await T.pic(view, packed);
        let far = 0, changed = 0, sum = 0;
        for (let i = 0; i < a.length; i += 4) {
          const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
          if (d > 8) far++;
          if (d) changed++;
          sum = (sum * 31 + b[i] + b[i + 1] * 7 + b[i + 2] * 13) % 1000000007;
        }
        return { name: view.name, share: far / (a.length / 4), changed, sum };
      })()`);
      if (got.name !== 'webgpu') return; // no WebGPU here
      const name = family || 'bc (the GPU\'s pick)';
      out[`${name}: packed images drawn (the picture moved)`] = got.changed > 0 ? 0 : 'the same as plain';
      // (ETC1's blocks have one hue per half: about 3.7% here, BC 1.2%; the exact check is the test above.)
      out[`${name}: under ${family ? 5 : 2}% of pixels off by more than 8 of 255`] = got.share < (family ? 0.05 : 0.02) ? 0 : got.share;
      out[`(${name} share off)`] = got.share;
      sums.push(got.sum);
    } finally { await player.close(); }
  }
  out['BC and ETC2 are different pictures'] = sums[0] !== sums[1] ? 0 : 'the same';
  zeros(out, 'compressed textures');
});
