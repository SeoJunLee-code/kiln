// Checks of the render work, in the real player page with views of its own:
//   node verify.ts cull     leaving boxes out changes no pixel (many scenes, cameras, both renderers)
//   node verify.ts blend    between two ticks; jumps; several ticks at once; tiles that change
//   node verify.ts camera   wall pull easing, the stick, the GPU clock
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '/home/user/kiln/src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '/home/user/kiln/src/look.ts';
import { plan } from '/home/user/kiln/bench/draw3d.ts';

const EX = '/home/user/kiln/examples';
const what = process.argv[2] ?? 'cull';
const dir = mkdtempSync(join(tmpdir(), 'kiln-verify-'));
const scene = (name: string, text: string): string => { const f = join(dir, name); writeFileSync(f, text); return f; };

// Helpers that live in the page. T.view(key) makes (once) a view of its own on a canvas of its own;
// T.pic(view, along) draws and returns the pixels; T.diff(a, b) counts bytes that differ.
const PAGE = `
window.T = {
  views: {},
  async view(key) {
    if (this.views[key]) return this.views[key];
    const m = await import('/engine/web/view3.ts');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:300px';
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
    let p = await once();
    for (let seen = -1; seen !== view.loading.length;) { seen = view.loading.length; await Promise.all(view.loading); p = await once(); }
    return p;
  },
  diff(a, b) { if (a.length !== b.length) return -1; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; },
  id(name) { return kiln.world.names.indexOf(name); },
};`;

const browser = await launch({ args: GPU_SWITCHES, timeout: 600000 });
let bad = 0;
const say = (ok: boolean, text: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
const open = async (file: string, renderer: string, inputFile?: string) => {
  const player = await openPlayer(file, { query: `renderer=${renderer}`, browser, closePage: true, inputFile, width: 480, height: 300 });
  await player.page.eval(PAGE);
  return player;
};

if (what === 'cull') {
  const CASES: [string, number][] = [['plan', 0], ['arena3d', 120], ['crypt3d', 60], ['mist3d', 130], ['ramp3d', 330], ['orrery3d', 100], ['tumble3d', 70], ['gallery3d', 10], ['rig3d', 15], ['lamps3d', 90], ['roll3d', 90]];
  // Camera changes: [offset scale, turn in degrees, field of view]
  const CAMS: [number, number, number][] = [[1, 0, 0], [0.35, 0, 0], [1, 70, 0], [0.5, 200, 0], [1, 0, 25], [0.2, 135, 80]];
  for (const renderer of ['webgpu', 'webgl2']) for (const [name, tick] of CASES) {
    const file = name === 'plan' ? scene('plan.kiln', plan(40)) : join(EX, `${name}.kiln`);
    const player = await open(file, renderer, name === 'plan' ? undefined : join(EX, `${name}.input`));
    try {
      const rows = await player.page.eval<string[]>(`(async () => {
        kiln.runTo(${tick});
        const view = await T.view('a');
        if (view.name !== '${renderer}') return ['renderer is ' + view.name];
        const w = kiln.world, e = w.get(w.query('eye', 'pos')[0], 'eye'), was = { ...e }, out = [];
        for (const [zoom, turn, fov] of ${JSON.stringify(CAMS)}) {
          e.x = Math.round(was.x * zoom); e.y = Math.round(was.y * zoom); e.z = Math.round(was.z * zoom);
          e.turn = (was.turn || 0) + turn * 65536; e.fov = fov || was.fov;
          view.stats.all = false;
          const cut = await T.pic(view), s = { ...view.stats };
          view.stats.all = true;
          const all = await T.pic(view);
          out.push([T.diff(cut, all), s.drawn, s.shadow, s.culled, zoom, turn, fov].join(' '));
        }
        return out;
      })()`);
      for (const r of rows) {
        const [diff, drawn, shadow, culled, ...cam] = r.split(' ');
        say(diff === '0', `${renderer} ${name}@${tick} cam=${cam.join('/')}: differing bytes=${diff} drawn=${drawn} shadow-only=${shadow} left out=${culled}`);
      }
      const errors = player.page.errors();
      say(!errors.length, `${renderer} ${name}: page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    } finally { await player.close(); }
  }
}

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

if (what === 'blend') {
  for (const renderer of ['webgpu', 'webgl2']) {
    const player = await open(scene('movers.kiln', MOVERS), renderer);
    try {
      const r = await player.page.eval<Record<string, number | string>>(`(async () => {
        const out = {};
        const w = kiln.world, fresh = async () => { delete T.views.ref; const v = await T.view('ref'); const p = await T.pic(v); v.canvas.remove(); return p; };
        const view = await T.view('a');
        out.renderer = view.name;
        kiln.runTo(10);
        const p10 = await T.pic(view);
        out['a view that has drawn before = a new view, tick 10'] = T.diff(p10, await fresh());
        kiln.runTo(11);
        const half = await T.pic(view, 0.5), zero = await T.pic(view, 0), one = await T.pic(view, 1), p11 = await T.pic(view);
        out['along=0 at tick 11 = tick 10'] = T.diff(zero, p10);
        out['along=1 = exact tick 11'] = T.diff(one, p11);
        out['exact tick 11 = a new view'] = T.diff(p11, await fresh());
        out['(tick 10 vs tick 11 differ by)'] = T.diff(p10, p11);
        out['(along=0.5 vs tick 11 differ by)'] = T.diff(half, p11);
        // The same picture, made by putting everything half way by hand.
        const ids = ['hero', 'slider', 'lamp'].map((n) => T.id(n)), keep = ids.map((id) => ({ ...w.get(id, 'pos') }));
        const vel = (id) => w.get(id, 'vel');
        // Where each was a tick ago: this place less one tick of its speed is not exact in fixed point, so step back by re-running.
        const now = ids.map((id) => ({ ...w.get(id, 'pos') }));
        kiln.reset(); kiln.runTo(10);
        const w10 = kiln.world, before = ids.map((id) => ({ ...w10.get(id, 'pos') })), rot10 = w10.get(T.id('top'), 'rot').angle, q10 = { ...w10.get(T.id('tumbler'), 'quat') };
        kiln.runTo(11);
        const w11 = kiln.world, rot11 = w11.get(T.id('top'), 'rot').angle, q11 = { ...w11.get(T.id('tumbler'), 'quat') };
        ids.forEach((id, i) => { const p = w11.get(id, 'pos'); for (const k of ['x', 'y', 'z']) p[k] = (before[i][k] + now[i][k]) / 2; });
        w11.get(T.id('top'), 'rot').angle = (rot10 + rot11) / 2;
        const q = w11.get(T.id('tumbler'), 'quat'), dot = q10.x * q11.x + q10.y * q11.y + q10.z * q11.z + q10.w * q11.w;
        for (const k of ['x', 'y', 'z', 'w']) q[k] = (q10[k] + q11[k] * (dot < 0 ? -1 : 1)) / 2;
        out['along=0.5 = everything put half way by hand'] = T.diff(half, await fresh());
        out['(rot angles 10, 11)'] = rot10 / 65536 + ' ' + rot11 / 65536;

        // Two ticks at once: the view saw tick 11 (of the world before the reset: this is a new world, so start over).
        kiln.reset(); kiln.runTo(10);
        await T.pic(view);
        kiln.runTo(11);
        const w2 = kiln.world, at11 = ids.map((id) => ({ ...w2.get(id, 'pos') }));
        kiln.runTo(12);
        const two = await T.pic(view, 0.5), at12 = ids.map((id) => ({ ...w2.get(id, 'pos') })), r11 = 0;
        const exact12 = await T.pic(view);
        out['(two ticks: along=0.5 vs tick 12 differ by)'] = T.diff(two, exact12);

        // A jump: the slider is put 10 units away within the tick; nothing else moves (speeds off).
        kiln.reset(); kiln.runTo(10);
        const w3 = kiln.world;
        for (const n of ['hero', 'slider', 'lamp']) { const v = w3.get(T.id(n), 'vel'); v.x = v.y = v.z = 0; }
        w3.get(T.id('top'), 'rot').spin = 0;
        const tq = w3.get(T.id('tumbler'), 'quat'); tq.sx = tq.sy = tq.sz = 0;
        await T.pic(view);
        kiln.runTo(11);
        w3.get(T.id('slider'), 'pos').x += 10 * 65536;
        out['a jump of 10 units is not blended (along=0.5 = exact)'] = T.diff(await T.pic(view, 0.5), await T.pic(view));
        kiln.runTo(12);
        w3.get(T.id('slider'), 'pos').x -= 0.5 * 65536;
        const moved = await T.pic(view, 0.5), exact = await T.pic(view);
        out['(a move of half a unit is blended: along=0.5 vs exact differ by)'] = T.diff(moved, exact);

        // A new thing is drawn where it is.
        kiln.runTo(13);
        await T.pic(view);
        kiln.runTo(14);
        const id = w3.spawn('late');
        w3.add ? 0 : 0;
        out['spawn api'] = typeof w3.set + ' ' + typeof w3.add + ' ' + typeof w3.attach;
        return out;
      })()`);
      for (const [k, v] of Object.entries(r)) {
        const info = k.startsWith('(') || k === 'renderer' || k === 'spawn api';
        say(info || v === 0, `${renderer} ${k}: ${v}`);
      }
      const errors = player.page.errors();
      say(!errors.length, `${renderer}: page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    } finally { await player.close(); }
  }
}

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

if (what === 'camera') {
  for (const renderer of ['webgpu', 'webgl2']) {
    let player = await open(scene('movers.kiln', MOVERS), renderer);
    try {
      const r = await player.page.eval<Record<string, number | string>>(`(async () => {
        const out = {};
        const fresh = async () => { delete T.views.ref; const v = await T.view('ref'); const p = await T.pic(v); v.canvas.remove(); return p; };
        const view = await T.view('a'), ids = ['hero', 'slider', 'lamp'].map((n) => T.id(n));
        // Two ticks between frames: along=0.5 is a quarter short of the whole way (tick 11.5).
        kiln.runTo(10);
        let w = kiln.world;
        await T.pic(view);
        const p10 = ids.map((id) => ({ ...w.get(id, 'pos') })), r10 = w.get(T.id('top'), 'rot').angle, q10 = { ...w.get(T.id('tumbler'), 'quat') };
        kiln.runTo(12);
        const two = await T.pic(view, 0.5);
        const p12 = ids.map((id) => ({ ...w.get(id, 'pos') })), r12 = w.get(T.id('top'), 'rot').angle, q12 = { ...w.get(T.id('tumbler'), 'quat') };
        ids.forEach((id, i) => { const p = w.get(id, 'pos'); for (const k of ['x', 'y', 'z']) p[k] = p10[i][k] + (p12[i][k] - p10[i][k]) * 0.75; });
        w.get(T.id('top'), 'rot').angle = r10 + (r12 - r10) * 0.75;
        const q = w.get(T.id('tumbler'), 'quat'), dot = q10.x * q12.x + q10.y * q12.y + q10.z * q12.z + q10.w * q12.w;
        for (const k of ['x', 'y', 'z', 'w']) q[k] = q10[k] + (q12[k] * (dot < 0 ? -1 : 1) - q10[k]) * 0.75;
        out['two ticks at once, along=0.5 = three quarters of the way by hand'] = T.diff(two, await fresh());

        // A new thing is drawn where it is, the rest half way.
        kiln.reset(); kiln.runTo(10);
        w = kiln.world;
        for (const n of ['hero', 'slider', 'lamp']) { const v = w.get(T.id(n), 'vel'); v.x = v.y = v.z = 0; }
        w.get(T.id('top'), 'rot').spin = 0;
        const tq = w.get(T.id('tumbler'), 'quat'); tq.sx = tq.sy = tq.sz = 0;
        await T.pic(view);
        kiln.runTo(11);
        const id = w.spawn('late');
        w.add(id, 'pos', { x: 65536, y: -2 * 65536, z: 65536 });
        w.add(id, 'box', { w: 65536, h: 65536, d: 65536 });
        const withNew = await T.pic(view, 0.5);
        out['a new thing is drawn where it is (along=0.5 = exact)'] = T.diff(withNew, await T.pic(view));
        out['... and a new view agrees'] = T.diff(withNew, await fresh());
        // It then moves like the rest.
        kiln.runTo(12);
        w.get(id, 'pos').x += 32768;
        const moved = await T.pic(view, 0.5);
        w.get(id, 'pos').x -= 16384;
        out['a tick later it is half way'] = T.diff(moved, await fresh());
        w.get(id, 'pos').x += 16384;

        // Tiles that change are drawn as they are now.
        const t = w.get(T.id('map'), 'tiles');
        await T.pic(view);
        t.rows = t.rows.replace('#', '.');
        out['a tile taken away is gone from the picture too'] = T.diff(await T.pic(view), await fresh());
        t.solid = '';
        w.get(T.id('map'), 'pos').x += 65536;
        out['a tile map moved and made not solid'] = T.diff(await T.pic(view), await fresh());

        // The eye's turn goes between ticks; more than a quarter turn in a tick is a cut.
        const e = w.get(T.id('hero'), 'eye');
        kiln.runTo(13);
        await T.pic(view);
        kiln.runTo(14);
        e.turn = 40 * 65536;
        const turned = await T.pic(view, 0.5);
        e.turn = 20 * 65536;
        out['eye turn 0 -> 40 at along=0.5 = turn 20'] = T.diff(turned, await fresh());
        kiln.runTo(15);
        await T.pic(view);
        kiln.runTo(16);
        e.turn = 150 * 65536;
        out['eye turn 20 -> 150 is a cut (along=0.5 = exact)'] = T.diff(await T.pic(view, 0.5), await T.pic(view));
        return out;
      })()`);
      for (const [k, v] of Object.entries(r)) say(k.startsWith('(') || v === 0, `${renderer} ${k}: ${v}`);
      const errors = player.page.errors();
      say(!errors.length, `${renderer} movers: page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    } finally { await player.close(); }

    player = await open(scene('yard.kiln', YARD), renderer);
    try {
      const r = await player.page.eval<Record<string, number | string>>(`(async () => {
        const out = {};
        const fresh = async () => { delete T.views.ref; const v = await T.view('ref'); const p = await T.pic(v); v.canvas.remove(); return p; };
        const wait = (ms) => new Promise((done) => setTimeout(done, ms));
        const view = await T.view('a'), w = kiln.world, e = w.get(T.id('hero'), 'eye'), back = T.id('back'), solid = w.get(back, 'solid');
        const near = await T.pic(view);
        w.comps.get('solid').delete(back); w.version++;
        const far = await T.pic(view);
        out['(the wall pulls the camera in: pictures with and without differ by)'] = T.diff(near, far);
        // Coming in is at once, also between ticks.
        w.add(back, 'solid', solid);
        out['between ticks the camera comes in at once'] = T.diff(await T.pic(view, 0.5), near);
        // Going out takes time between ticks; a picture of the tick is out at once.
        w.comps.get('solid').delete(back); w.version++;
        const first = T.diff(await T.pic(view, 0.5), far);
        out['(going out, first frame vs fully out differ by)'] = first;
        out['going out is not at once between ticks'] = first > 0 ? 0 : 1;
        await wait(60);
        const mid = T.diff(await T.pic(view, 0.5), far);
        out['(after 60 ms and a frame more)'] = mid;
        for (let i = 0; i < 12; i++) { await wait(150); await T.pic(view, 0.5); }
        out['(after about 2 s of frames more)'] = T.diff(await T.pic(view, 0.5), far);
        out['a picture of the tick is out at once'] = T.diff(await T.pic(view), far);
        w.add(back, 'solid', solid);
        await T.pic(view);
        w.comps.get('solid').delete(back); w.version++;
        out['... also straight after a pulled-in one'] = T.diff(await T.pic(view), far);

        // The stick swings the view as a drag does: half a second at full throw is a quarter turn.
        view.stick(1, 0, 500);
        const stick = await T.pic(view);
        e.turn = -90 * 65536;
        const byTurn = await fresh();
        out['stick held right for 0.5 s = turn -90'] = T.diff(stick, byTurn);
        out['(stick picture vs unturned differ by)'] = T.diff(stick, far);
        out['keys go by the swung view: up is'] = view.key('up');
        e.turn = 0;
        view.stick(-1, 0, 500);
        out['stick back = unturned'] = T.diff(await T.pic(view), far);
        view.stick(0.1, 0, 5000);
        out['a stick at rest (0.1) turns nothing'] = T.diff(await T.pic(view), far);
        e.drag = 0;
        view.stick(1, 0, 500);
        out['without drag the stick turns nothing'] = T.diff(await T.pic(view), far);

        // The GPU clock.
        view.stats.time = true;
        for (let i = 0; i < 4; i++) { await T.pic(view); await wait(30); }
        out['(stats)'] = JSON.stringify(view.stats);
        out['pictures are the same with the clock on'] = T.diff(await T.pic(view), far);
        return out;
      })()`);
      for (const [k, v] of Object.entries(r)) say(k.startsWith('(') || k.startsWith('keys') || v === 0, `${renderer} ${k}: ${v}`);
      const errors = player.page.errors();
      say(!errors.length, `${renderer} yard: page errors ${errors.length}${errors.length ? `: ${errors[0].split('\n')[0]}` : ''}`);
    } finally { await player.close(); }
  }
}

await browser.close();
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
