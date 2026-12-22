// What a frame's work is made of, on this machine: wf.ts ROOT SECONDS LABEL [paced]. One line a scene.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, secs, label, paced] = [process.argv[2], +process.argv[3], process.argv[4], process.argv[5] === 'paced'];
const from = (f: string): Promise<any> => import(pathToFileURL(join(root, f)).href);
const { launch } = await from('src/chrome.ts'), { command } = await from('src/commands.ts'), { GPU_SWITCHES } = await from('src/look.ts'), { serve } = await from('src/serve.ts');
const SC = ['proof/lite/game/level3', 'examples/arena3d', ...[1, 2, 3].map((n) => `proof/standard/game/level${n}`)];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const hook = (end: number): string => `(() => { const raf = requestAnimationFrame.bind(window); let on = false, fake = 0; const rows = []; let offered = 0; const beat = () => { if (on) { offered++; raf(beat); } };
 window.requestAnimationFrame = (cb) => raf((t) => { if (kiln.world.tick >= ${end}) kiln.reset(); if (${paced}) { fake = fake ? fake + 1000 / 60 : t; t = fake; } const k = kiln.world.tick, a = performance.now(); cb(t); if (on) rows.push([kiln.world.tick - k, performance.now() - a]); });
 window.X = { start() { rows.length = 0; offered = 0; on = true; raf(beat); }, stop() { on = false; return { rows, offered }; }, n: () => offered }; })()`;
const browser = await launch({ args: [...GPU_SWITCHES] });
for (const name of SC) {
  const at = (x: string): string => join(root, `${name}${x}`), r = await command('run', { file: at('.kiln'), inputFile: at('.input') }), load = Number(/tick=(\d+) .*load=/.exec(r.text)?.[1]);
  const server = await serve(at('.kiln'), at('.input'), 0);
  const page = await browser.open(`http://127.0.0.1:${server.port}/${name.includes('lite') ? '' : '?renderer=webgl2'}`, { width: 960, height: 540 }, { serve: server.files });
  for (let i = 0; i < 400 && !(await page.eval('!!window.kiln')); i++) await sleep(50);
  await page.eval(hook(load ? load - 20 : 1e9)); await sleep(1000);
  await page.send('Performance.enable');
  const met = async (): Promise<any> => Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map((m: any) => [m.name, m.value * 1000]));
  const m0 = await met(); await page.eval('X.start()'); const t0 = performance.now(); await sleep(secs * 1000);
  while ((await page.eval<number>('X.n()')) <= 10 && performance.now() - t0 < 30000) await sleep(50);
  const m1 = await met(), wall = performance.now() - t0, { rows, offered } = await page.eval<{ rows: number[][]; offered: number }>('X.stop()');
  const n = rows.length, ticks = rows.reduce((a, x) => a + x[0], 0), cb = rows.reduce((a, x) => a + x[1], 0), d = (k: string): number => m1[k] - m0[k];
  // cpu of a frame = draw + tick x ticks, by least squares.
  const mx = ticks / n, my = cb / n, sxx = rows.reduce((a, x) => a + (x[0] - mx) ** 2, 0), slope = sxx ? rows.reduce((a, x) => a + (x[0] - mx) * (x[1] - my), 0) / sxx : NaN;
  const f = (x: number): string => x.toFixed(2);
  console.log(['ROW', label, paced ? 'paced' : 'real', name.replace(/^.*?(lite|standard|arena3d).*?(\d?)$/, '$1$2'), `fps ${f(1000 * n / wall)}`, `n ${n}`, `ticks/frame ${f(mx)}`, `THREAD/frame ${f(d('ThreadTime') / offered)}`, `callback/frame ${f(my)}`, `script ${f(d('ScriptDuration') / n)}`, `task ${f(d('TaskDuration') / n)}`, `layout ${f((d('LayoutDuration') + d('RecalcStyleDuration')) / n)}`, `fit draw ${f(my - slope * mx)} tick ${f(slope)}`].join(' | '));
  await page.close(); server.close();
}
await browser.close();
