// Checks of the render leftovers, in the real player page with views of its own:
//   node verify2.ts [ROOT]     ROOT: the tree to run (default the repo; render/base is HEAD)
// 1. a `rot` between ticks is the angle that far along (three quarters by hand, the short way round, a change of axis)
// 2. boxes kept between frames: a view that has drawn before draws what a new view draws after
//    things were put elsewhere, recolored, added, taken away, given a turn, with nothing left out
// 3. instance bytes sent: a frame like the last sends none
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.argv[2] ?? '/home/user/kiln';
const { launch } = await import(`${ROOT}/src/chrome.ts`);
const { GPU_SWITCHES, openPlayer } = await import(`${ROOT}/src/look.ts`);
const dir = mkdtempSync(join(tmpdir(), 'kiln-verify2-'));
const scene = (name: string, text: string): string => { const f = join(dir, name); writeFileSync(f, text); return f; };

const PAGE = `
window.T = {
  views: {},
  async view(key) {
    if (this.views[key]) return this.views[key];
    const m = await import('/engine/web/view3.ts');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px';
    document.body.append(canvas);
    const loading = [];
    const view = await m.makeView3(canvas, new URL('game/', location.href), loading, (p) => p);
    view.canvas = canvas; view.loading = loading;
    return (this.views[key] = view);
  },
  async pic(view, along) {
    const w = kiln.world, eye = w.query('eye', 'pos')[0];
    const once = async () => {
      view.draw(w, eye, along);
      if (view.read) return (await view.read()).rgba;
      const c = document.createElement('canvas'); c.width = view.canvas.width; c.height = view.canvas.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(view.canvas, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    const asked = view.loading.length;
    let p = await once();
    // What the first frame sent, and whether a frame drawn again from what was kept is the same picture.
    this.sent = view.stats ? view.stats.bytes : -1;
    const first = p;
    for (let seen = -1; seen !== view.loading.length;) { seen = view.loading.length; await Promise.all(view.loading); p = await once(); }
    if (view.loading.length === asked) this.again = Math.max(this.again || 0, this.diff(first, p));
    return p;
  },
  async fresh() { delete this.views.ref; const v = await this.view('ref'); const p = await this.pic(v); v.canvas.remove(); return p; },
  diff(a, b) { if (a.length !== b.length) return -1; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; },
  id(name) { return kiln.world.names.indexOf(name); },
};`;

const MOVERS = `world hz=60 gravity=0,0

entity hero
  pos 0 -1 0
  box 0.8 1 0.8
  vel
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
  box 1.6 1 0.7
  rot spin=240 axis=y
  sprite color=tomato
entity wheel
  pos -1 -2.5 1
  box 1.4 0.5 1.4
  rot 283 spin=420 axis=z
  sprite color=orchid
entity tumbler
  pos -2 -2 -2
  box 1 0.6 1.4
  quat sx=80 sy=140 sz=30
  sprite color=limegreen
entity gem
  pos 3 -2 2
  box 1 1 1
  sprite mesh=gem.obj color=cyan

entity map
  pos -4 -1 -6
  tiles plane=xz
    #.#.#
    .....
    #.#.#
`;

const browser = await launch({ args: GPU_SWITCHES, timeout: 600000 });
let bad = 0;
const say = (ok: boolean, text: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
writeFileSync(join(dir, 'gem.obj'), 'v 0 0 0\nv 1 0 0\nv 0.5 1 0.5\nv 0.5 0 1\nf 1 2 3\nf 2 4 3\nf 4 1 3\nf 1 4 2\n');

for (const renderer of ['webgpu', 'webgl2']) {
  const player = await openPlayer(scene('movers.kiln', MOVERS), { query: `renderer=${renderer}`, browser, closePage: true, width: 320, height: 200 });
  await player.page.eval(PAGE);
  try {
    const r = await player.page.eval<Record<string, number | string>>(`(async () => {
      const out = {};
      const view = await T.view('a');
      out.renderer = view.name;
      let w = kiln.world;
      const rot = (n) => w.get(T.id(n), 'rot');

      // 1. Two ticks in one frame, drawn half way through the second: every rot is at three quarters.
      kiln.runTo(10);
      await T.pic(view);
      const a10 = ['top', 'wheel'].map((n) => rot(n).angle), q10 = { ...w.get(T.id('tumbler'), 'quat') }, p10 = { ...w.get(T.id('slider'), 'pos') };
      kiln.runTo(12);
      const two = await T.pic(view, 0.5);
      const a12 = ['top', 'wheel'].map((n) => rot(n).angle), q12 = { ...w.get(T.id('tumbler'), 'quat') }, p12 = { ...w.get(T.id('slider'), 'pos') };
      out['(rot angles at 10 and 12)'] = a10.map((x) => x / 65536) + ' -> ' + a12.map((x) => x / 65536);
      const sp = w.get(T.id('slider'), 'pos'); sp.x = p10.x + (p12.x - p10.x) * 0.75;
      ['top', 'wheel'].forEach((n, i) => { rot(n).angle = a10[i] + (((a12[i] - a10[i]) / 65536 % 360 + 540) % 360 - 180) * 65536 * 0.75; });
      const q = w.get(T.id('tumbler'), 'quat'), dot = q10.x * q12.x + q10.y * q12.y + q10.z * q12.z + q10.w * q12.w;
      for (const k of ['x', 'y', 'z', 'w']) q[k] = q10[k] + (q12[k] * (dot < 0 ? -1 : 1) - q10[k]) * 0.75;
      out['two ticks, along=0.5 = three quarters by hand, the spins on (the wheel goes through 360)'] = T.diff(two, await T.fresh());

      // A change of axis is not a turn: the thing is drawn as it is.
      kiln.reset(); kiln.runTo(10); w = kiln.world;
      await T.pic(view);
      kiln.runTo(11);
      rot('top').axis = 'x';
      out['a rot whose axis changed is drawn as it is (along=0.5 = exact for it)'] = T.diff(await T.pic(view, 0.5), await (async () => {
        const s = w.get(T.id('slider'), 'pos'), wh = rot('wheel'), tq = w.get(T.id('tumbler'), 'quat');
        const keep = [s.x, wh.angle, { ...tq }];
        // The others half way by hand: one tick back is this tick less its step.
        kiln.reset(); kiln.runTo(10); const w0 = kiln.world, s0 = w0.get(T.id('slider'), 'pos').x, wh0 = w0.get(T.id('wheel'), 'rot').angle, q0 = { ...w0.get(T.id('tumbler'), 'quat') };
        kiln.runTo(11); w = kiln.world;
        w.get(T.id('top'), 'rot').axis = 'x';
        w.get(T.id('slider'), 'pos').x = (s0 + keep[0]) / 2;
        w.get(T.id('wheel'), 'rot').angle = wh0 + (((keep[1] - wh0) / 65536 % 360 + 540) % 360 - 180) * 65536 / 2;
        const q1 = w.get(T.id('tumbler'), 'quat'), d = q0.x * keep[2].x + q0.y * keep[2].y + q0.z * keep[2].z + q0.w * keep[2].w;
        for (const k of ['x', 'y', 'z', 'w']) q1[k] = (q0[k] + keep[2][k] * (d < 0 ? -1 : 1)) / 2;
        return T.fresh();
      })());

      // 2. and 3. Boxes kept between frames, and what is sent.
      kiln.reset(); kiln.runTo(5); w = kiln.world;
      const stats = view.stats, bytes = () => T.sent;
      await T.pic(view);
      out['(bytes of a first frame)'] = bytes();
      await T.pic(view);
      out['(bytes of a frame like the last)'] = bytes();
      out['a frame like the last = a new view'] = T.diff(await T.pic(view), await T.fresh());
      const step = async (name, change) => { change(); const p = await T.pic(view); out['(bytes after: ' + name + ')'] = bytes(); out[name + ' = a new view'] = T.diff(p, await T.fresh()); };
      await step('a thing put elsewhere', () => { w.get(T.id('slider'), 'pos').x += 65536; });
      await step('a thing made bigger', () => { w.get(T.id('slider'), 'box').h += 32768; });
      await step('a thing recolored', () => { w.get(T.id('slider'), 'sprite').color = 'crimson'; });
      await step('a rot set', () => { rot('top').angle = 77 * 65536; });
      await step('a quat set', () => { const q = w.get(T.id('tumbler'), 'quat'); q.x = 0; q.y = 0.6 * 65536; q.z = 0; q.w = 0.8 * 65536; });
      await step('a thing made solid', () => { w.add(T.id('slider'), 'solid', {}); });
      await step('a thing given a turn', () => { w.add(T.id('slider'), 'rot', { angle: 30 * 65536, spin: 0, axis: 'y' }); });
      await step('its turn taken away', () => { w.drop(T.id('slider'), 'rot'); });
      await step('a thing taken away', () => { w.drop(T.id('wheel'), 'box'); });
      await step('a tile taken away', () => { const t = w.get(T.id('map'), 'tiles'); t.rows = t.rows.replace('#', '.'); });
      await step('the eye turned', () => { w.get(T.id('hero'), 'eye').turn = 30 * 65536; });
      if (stats) { stats.all = true; await T.pic(view); out['(bytes with nothing left out)'] = bytes(); stats.all = false; await T.pic(view); out['(bytes with culling back on)'] = bytes(); }
      await T.pic(view);
      out['(bytes of a frame like the last, at the end)'] = bytes();
      out['a frame drawn again from what was kept is the same picture (most bytes that differed; frames a file arrived in aside)'] = T.again;
      return out;
    })()`);
    for (const [k, v] of Object.entries(r)) {
      const info = k.startsWith('(') || k === 'renderer';
      say(info || v === 0, `${renderer} ${k}: ${v}`);
    }
    const errors = player.page.errors();
    say(!errors.length, `${renderer}: page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
  } finally { await player.close(); }
}
await browser.close();
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
