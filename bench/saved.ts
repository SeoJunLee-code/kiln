// How long from saving a file of a game to the new picture in a window that has the game open (`kiln play`).
//   node bench/saved.ts [--rounds 5] [--only race,S2] [--headless] [--chrome "SWITCH ..."]
// One command for any machine, about three minutes: it opens and closes a browser window a few times, plays copies of
// games of this repository in a temporary folder that it removes, changes one line in a copy, and prints one table.
// Nothing of the repository or of the machine is changed. The browser starts with an empty profile of its own, with its
// calls home turned off where it has a switch for it; this script sends nothing. Nothing printed tells whose machine
// it is: the system, the number of cores, and whether 3D is drawn by a graphics card or by the processor. Where the
// browser has no 3D the scene is shown flat, which is quick and says nothing: those rows are left out and it is said.
// Two times: the first picture of the new code (for a long play it is drawn on its way, at an earlier tick), and the
// picture at the tick the game was at. A picture counts from when the browser put it out, by its own trace.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../src/chrome.ts';
import { mount } from '../src/serve.ts';

const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), rounds = Number(opt('--rounds') ?? 5), only = opt('--only')?.split(',');
const GAMES = [
  { name: 'S1', kind: '2D', dir: 'proof/spec-checks/S1', scene: 'main.kiln', file: 'run.ts', from: 'Math.trunc(k.fx(14) / w.hz)', to: 'Math.trunc(k.fx(13) / w.hz)', ticks: [1200] },
  { name: 'editor', kind: '2D', dir: 'templates/editor', scene: 'board.kiln', file: 'editor.ts', from: 'g.speed = 2', to: 'g.speed = 1', ticks: [1200] },
  { name: 'S4', kind: '2D, big state', dir: 'proof/spec-checks/S4', scene: 'life.kiln', file: 'life.ts', from: '(g.rng % 100) < 33', to: '(g.rng % 100) < 34', ticks: [120, 1200] },
  { name: 'race', kind: '3D', dir: 'templates/race', scene: 'race.kiln', file: 'race.kiln', from: 'car top=12 road=road', to: 'car top=11 road=road', ticks: [120, 1200] },
  { name: 'S2', kind: '3D', dir: 'proof/spec-checks/S2', scene: 'race.kiln', file: 'race.kiln', from: 'laps=3', to: 'laps=2', ticks: [120, 1200] },
].filter((g) => !only || only.includes(g.name));
const rows = GAMES.flatMap((g) => g.ticks.map((ticks) => ({ ...g, ticks, flat: false, frame: [] as number[], first: [] as number[], there: [] as number[] })));
let card = 'not asked (no 3D game)'; const headless = args.includes('--headless') || (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY);

for (let r = 0; r < rounds; r++) {
  // A window in front of which another comes goes on drawing.
  const browser = await launch({ ...headless ? {} : { window: { width: 1280, height: 860 } }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-pings', ...opt('--chrome')?.split(' ') ?? []] });
  try {
    for (const row of rows) {
      if (row.flat) continue;
      process.stderr.write(`\r${r + 1} of ${rounds}: ${row.name} after ${row.ticks} ticks      `);
      const dir = mkdtempSync(join(tmpdir(), 'kiln-saved-'));
      cpSync(join(ROOT, row.dir), dir, { recursive: true });
      const text = readFileSync(join(dir, row.file), 'utf8');
      if (!text.includes(row.from)) throw new Error(`${row.dir}/${row.file} has no '${row.from}' any more: change GAMES`);
      const site = await mount(join(dir, row.scene), undefined, { watch: true }), trace: { name: string; ts: number }[] = [];
      let whole: () => void = () => {};
      const ended = new Promise<void>((ok) => { whole = ok; });
      const page = await browser.open(`http://127.0.0.1:${site.port}${site.base}`, { width: 1280, height: 800 }, { trace: (method, params) => {
        if (method === 'Tracing.dataCollected') trace.push(...(params.value as typeof trace).filter((v) => ['SAVED', 'Commit', 'Display::FrameDisplayed'].includes(v.name)));
        if (method === 'Tracing.tracingComplete') whole();
      } });
      const until = async (what: string, limit = 60000): Promise<void> => { for (const t = performance.now(); !(await page.eval<unknown>(what)); await new Promise((ok) => setTimeout(ok, 20))) if (performance.now() - t > limit) throw new Error(`${row.name}: waited for ${what}`); };
      try {
        await until('!!window.kiln?.watching?.()');
        // Played to its tick, then on by itself, as a window somebody watches does.
        await page.eval(`kiln.runTo(${row.ticks}), document.getElementById('pause').click(), new Promise((ok) => setTimeout(ok, 1500))`);
        row.frame.push(await page.eval<number>('(async () => { const t = performance.now(); for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame); return (performance.now() - t) / 20; })()'));
        if (row.kind === '3D' && !(await page.eval<boolean>("!!kiln.view3 && !document.getElementById('view3d').hidden"))) { row.flat = true; card = 'nothing (this browser has no 3D)'; continue; }
        if (row.kind === '3D') {
          const by = await page.eval<string>("(() => { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; })()");
          card = !by ? 'not told by the browser' : /swiftshader|llvmpipe|softpipe|basic render|software/i.test(by) ? 'the processor (no graphics card)' : 'a graphics card';
        }
        await page.send('Tracing.start', { traceConfig: { includedCategories: ['blink.user_timing', 'devtools.timeline', 'viz', 'benchmark'] }, transferMode: 'ReportEvents' });
        writeFileSync(join(dir, row.file), text.replace(row.from, () => row.to));
        const saved = Date.now();
        await until('!!kiln.news()[0]?.there');
        // Long enough for a slow window to put it out: the trace has the moment.
        await new Promise((ok) => setTimeout(ok, Math.max(250, 8 * row.frame.at(-1)!)));
        const [first, there, now] = await page.eval<number[]>("(performance.mark('SAVED'), [kiln.news()[0].first, kiln.news()[0].there, Date.now()])");
        await page.send('Tracing.end');
        await ended;
        // The mark is one moment on both clocks, to a millisecond.
        const zero = trace.find((e) => e.name === 'SAVED')!.ts, all = (name: string): number[] => trace.filter((e) => e.name === name).map((e) => now + (e.ts - zero) / 1000).sort((a, b) => a - b);
        const out = (at: number): number => { const c = all('Commit').find((t) => t >= at), d = c === undefined ? undefined : all('Display::FrameDisplayed').find((t) => t >= c); if (d === undefined) throw new Error(`${row.name}: the browser's trace has no picture (is the window hidden?)`); return Math.round(d - saved); };
        row.first.push(out(first));
        row.there.push(out(there));
      } finally {
        await page.close();
        site.close();
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      }
    }
  } finally { await browser.close(); }
}
process.stderr.write('\r'.padEnd(50) + '\r');
const two = (v: number[]): string => { const s = [...v].sort((a, b) => a - b); return `${Math.round(s[s.length >> 1])} / ${Math.round(s.at(-1)!)}`; };
console.log(`Saved file to picture, ms, middle / slowest of ${rounds}. ${process.platform}, ${availableParallelism()} cores, ${headless ? 'no window' : 'a window'}; 3D drawn by: ${card}.\n`);
console.log('| game | | played before (ticks) | a frame | first picture | at the same tick again |\n|---|---|---:|---:|---:|---:|');
for (const o of rows) console.log(o.flat ? `| ${o.name} | ${o.kind} | ${o.ticks} | not drawn in 3D here | - | - |` : `| ${o.name} | ${o.kind} | ${o.ticks} | ${two(o.frame)} | ${two(o.first)} | ${two(o.there)} |`);
