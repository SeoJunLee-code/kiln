// What a 3D frame costs the page's own thread, and how much of a scene the view leaves out.
// A floor plan of pillars (most of it out of sight) is drawn again and again by a 3D view of
// its own made in the player's page. Nothing is shown (`?offscreen`), so a WebGPU frame is
// drawn into a texture by `read`.
//
//   node bench/draw3d.ts                 a 200 x 200 plan (10,000 pillars), both renderers
//   node bench/draw3d.ts --size 60       a smaller plan
//   node bench/draw3d.ts --frames 8      fewer frames (drawing in software takes long)
//   node bench/draw3d.ts --scene FILE    a scene of your own instead
//   node bench/draw3d.ts --step          a tick goes by before every frame, which is drawn half way to it
//
// Printed per renderer, milliseconds a frame (the middle one of the frames): `build` is the view working out what to draw,
// `render` the renderer's time on the page's thread (its own `stats.cpu`), `frame` a whole
// WebGPU frame until its pixels are back (on a machine without a GPU, drawing in software is
// nearly all of it), then the boxes drawn, drawn into the shadow map only, and left out.
// The line marked `all` is the same with nothing left out (`stats.all`).
// Numbers are from the machine this runs on. Measured: bench/DRAW3D.md.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';

/** A square floor plan with a pillar on every other cell of every other row, a hero in the middle and crates around it. */
export function plan(size: number): string {
  const mid = size >> 1, rows: string[] = [];
  for (let r = 0; r < size; r++) {
    let row = '';
    for (let c = 0; c < size; c++) row += r === mid && c === mid ? '@' : r % 2 === 0 && c % 2 === 0 ? '#' : (r * 7 + c * 13) % 97 === 0 ? 'c' : '.';
    rows.push(`    ${row}`);
  }
  return `world hz=60 gravity=0,30

prefab hero
  box 0.8 1 0.8
  vel
  body
  ctrl 4 0 xz
  eye 0 -11 5
  sprite @ dodgerblue
prefab crate
  box 0.6 0.6 0.6
  sprite c gold

entity floor
  pos 0 0 0
  box ${size} 1 ${size}
  solid
  sprite color=dimgray

entity map
  pos 0 -1 0
  tiles plane=xz spawn=@:hero,c:crate
${rows.join('\n')}
`;
}

interface Row { build: number; render: number; frame: number; stats: Record<string, number> }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
  const SIZE = Number(arg('size') ?? 200), FRAMES = Number(arg('frames') ?? 60), STEP = process.argv.includes('--step');
  const file = arg('scene') ?? join(mkdtempSync(join(tmpdir(), 'kiln-draw3d-')), 'plan.kiln');
  if (!arg('scene')) writeFileSync(file, plan(SIZE));

  // Drawing in software can take seconds a frame: the page is given time to answer.
  const browser = await launch({ args: GPU_SWITCHES, timeout: 900000 });
  for (const renderer of ['webgpu', 'webgl2']) {
    const player = await openPlayer(file, { query: `renderer=${renderer}`, browser, closePage: true });
    try {
      const measure = (all: boolean): Promise<Row | string> => player.page.eval<Row | string>(`(async () => {
        const m = await import('./engine/web/view3.ts');
        let view = window.benchView;
        if (!view) {
          const canvas = document.createElement('canvas');
          canvas.style.cssText = 'position:fixed;left:0;top:0;width:960px;height:600px';
          document.body.append(canvas);
          const loading = [];
          view = window.benchView = await m.makeView3(canvas, new URL('game/', location.href), loading, (p) => p);
          if (!view) return 'no renderer';
          await Promise.all(loading);
        }
        if (view.name !== '${renderer}') return 'asked for ${renderer}, got ' + view.name;
        const w = kiln.world, eye = w.query('eye', 'pos')[0], stats = view.stats;
        const sim = ${STEP} && await import('./engine/src/sim.ts');
        stats.all = ${all};
        const N = ${FRAMES};
        const build = [], render = [], frame = [];
        for (let i = -3; i < N; i++) {
          if (sim) sim.step(w);
          const t0 = performance.now();
          view.draw(w, eye, sim ? 0.5 : undefined);
          const t1 = performance.now();
          // Offscreen, WebGPU draws in read; WebGL2 has drawn already.
          if (view.read) await view.read();
          const t2 = performance.now();
          if (i < 0) continue;
          build.push(t1 - t0 - (view.read ? 0 : stats.cpu));
          render.push(stats.cpu);
          frame.push(view.read ? t2 - t0 : 0);
        }
        // The middle value: a machine doing other work makes some frames slow.
        const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1];
        return { build: mid(build), render: mid(render), frame: mid(frame), stats: { ...stats } };
      })()`);
      for (const all of [false, true]) {
        const r = await measure(all);
        if (typeof r === 'string') { console.log(`${renderer}: ${r}`); break; }
        const s = r.stats;
        console.log(`${renderer}${all ? ' all' : ''}: build=${r.build.toFixed(3)} render=${r.render.toFixed(3)} frame=${r.frame.toFixed(1)} drawn=${s.drawn} shadow=${s.shadow} left-out=${s.culled} bytes=${s.bytes}`);
      }
    } finally {
      await player.close();
    }
  }
  await browser.close();
}
