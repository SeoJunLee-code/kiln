// How long from saving a changed file to its picture in a window that is open (`kiln play`, as it is, or with
// `--fast` the engine with fast.patch on it). Two times: the first picture of the new code (the patched page
// draws it on the way, at an earlier tick of the same play) and its picture at the tick the game was at.
// A picture counts from when the browser put it out: the first `Display::FrameDisplayed` of its trace after the
// first commit that follows the state being there. (Counting to the start of the page's next frame, as this did
// at first, also counts what the page does once the picture is out.) Tracing is on, so the times are with it.
// The clock starts when the write has returned, and stops at the first frame after the page has drawn the
// world of the new file. A new browser each round; the page has played for a while when the file changes.
//   node lab/verify-proof/saved.ts [--fast] [--rounds 5] [--ticks 120,1200] [--only S4,race] [--json FILE] [--patch FILE] [--engine DIR: a checkout, to measure that one]
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engine } from './engine.ts';

const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const { chromium } = createRequire(import.meta.url)('playwright'), ROOT = new URL('../../', import.meta.url).pathname, rounds = +(opt('--rounds') ?? 5);
const fast = args.includes('--fast'), TICKS = (opt('--ticks') ?? '120,1200').split(',').map(Number);
const { mount } = await import(join(opt('--engine') ?? (fast ? engine(opt('--patch')) : ROOT), 'src/serve.ts')) as typeof import('../../src/serve.ts');
/** A change of one line in a scene and, where there is one, in a script; ticks: how long it was played before. */
const ALL: { dir: string; scene: string; file: string; from: string; to: string }[] = [
  { dir: 'templates/platformer', scene: 'level.kiln', file: 'level.kiln', from: 'ctrl 5 12', to: 'ctrl 5 13' },
  { dir: 'templates/runner', scene: 'run.kiln', file: 'runner.ts', from: 'FASTER = fx(0.2)', to: 'FASTER = fx(0.3)' },
  { dir: 'templates/race', scene: 'race.kiln', file: 'race.kiln', from: 'car top=12 road=road', to: 'car top=11 road=road' },
  { dir: 'templates/editor', scene: 'board.kiln', file: 'editor.ts', from: 'g.speed = 2', to: 'g.speed = 1' },
  { dir: 'proof/spec-checks/S1', scene: 'main.kiln', file: 'run.ts', from: 'Math.trunc(k.fx(14) / w.hz)', to: 'Math.trunc(k.fx(13) / w.hz)' },
  { dir: 'proof/spec-checks/S2', scene: 'race.kiln', file: 'race.kiln', from: 'laps=3', to: 'laps=2' },
  { dir: 'proof/spec-checks/S4', scene: 'life.kiln', file: 'life.ts', from: "(g.rng % 100) < 33", to: "(g.rng % 100) < 34" },
];
const only = opt('--only')?.split(','), GAMES = ALL.filter((g) => !only || only.includes(g.dir.split('/').at(-1)!));
const out: { game: string; file: string; ticks: number; frame: number[]; first: number[]; ms: number[]; over?: boolean }[] = [];
for (const played of TICKS) for (const g of GAMES) out.push({ game: g.dir.split('/').at(-1)!, file: g.file, ticks: played, frame: [], first: [], ms: [] });
for (let r = 0; r < rounds; r++) {
  const b = await chromium.launch();
  let k = 0;
  for (const played of TICKS) for (const g of GAMES) {
    const row = out[k++], dir = mkdtempSync(join(tmpdir(), 'kiln-saved-')); cpSync(join(ROOT, g.dir), dir, { recursive: true });
    const text = readFileSync(join(dir, g.file), 'utf8');
    if (!text.includes(g.from)) throw new Error(`${g.dir}/${g.file} has no '${g.from}'`);
    const site = await mount(join(dir, g.scene), undefined, { watch: true }), page = await b.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`http://127.0.0.1:${site.port}${site.base}`);
    await page.waitForFunction('window.kiln?.watching?.()', undefined, { timeout: 6000 });
    await page.evaluate((n: number) => (window as any).kiln.runTo(n), row.ticks);
    // When the state was there, by the page's clock: `news` tells it; without the patch, the line it logs just before it draws.
    await page.evaluate(() => { const w = window as any, say = console.info; console.info = (...a: unknown[]) => { if (/^reload /.test(String(a[0]))) w.there ??= Date.now(); say(...a); }; });
    // A game that has gone to its next scene by then has nothing of this row to show.
    if (await page.evaluate("kiln.world.events.some((e) => e.name === 'load')")) { row.over = true; await page.close(); site.close(); continue; }
    // It plays on by itself when the file is saved, as a window somebody watches does.
    await page.evaluate("document.getElementById('pause').click()"); await page.waitForTimeout(700);
    // How long this window takes for a frame, with nothing changed: a machine with no graphics card is slow at a 3D view.
    row.frame.push(await page.evaluate(async () => { const t = performance.now(); for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame); return Math.round((performance.now() - t) / 10); }));
    const cdp = await b.newBrowserCDPSession(), trace: { name: string; ts: number }[] = [];
    cdp.on('Tracing.dataCollected', (e: { value: typeof trace }) => void trace.push(...e.value.filter((v) => ['SAVED', 'Commit', 'Display::FrameDisplayed'].includes(v.name))));
    await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['blink.user_timing', 'devtools.timeline', 'viz', 'benchmark'] }, transferMode: 'ReportEvents' });
    writeFileSync(join(dir, g.file), text.replace(g.from, () => g.to));
    const t0 = Date.now();
    const has = 'kiln.news ? kiln.news()[0]?.there : window.there';
    await page.waitForFunction(has, undefined, { timeout: 180000, polling: 20 }).catch(async () => { throw new Error(`${g.dir} ${g.file}: nothing new was shown; reloads ${JSON.stringify(await page.evaluate('kiln.reloads()'))}`); });
    // Long enough for a slow window to put it out; the trace has the moment.
    await page.waitForTimeout(Math.max(200, 8 * row.frame.at(-1)!));
    const [first, there, now] = await page.evaluate("(() => { performance.mark('SAVED'); const n = kiln.news?.()[0]; return [n?.first ?? window.there, n?.there ?? window.there, Date.now()]; })()") as number[];
    const whole = new Promise((f) => cdp.once('Tracing.tracingComplete', f));
    await cdp.send('Tracing.end'); await whole;
    // The mark is the same moment on both clocks, to a millisecond.
    const zero = trace.find((e) => e.name === 'SAVED')!.ts, all = (name: string): number[] => trace.filter((e) => e.name === name).map((e) => now + (e.ts - zero) / 1000).sort((x, y) => x - y);
    const out1 = (at: number): number => { const c = all('Commit').find((t) => t >= at), d = c && all('Display::FrameDisplayed').find((t) => t >= c); if (!d) throw new Error(`${g.dir}: no picture in the trace`); return Math.round(d - t0); };
    row.first.push(out1(first)); row.ms.push(out1(there));
    // Which tick differs first is known a little later: it is the same answer as before the patch.
    if (process.env.SAY) { await page.waitForFunction('kiln.reloads().length > 0', undefined, { timeout: 60000 }); console.log(g.dir, played, row.first.at(-1), row.ms.at(-1), JSON.stringify(await page.evaluate('kiln.reloads()')), Date.now() - t0); }
    await page.close(); site.close();
  }
  await b.close();
}
const two = (v: number[]): string => { const x = [...v].sort((a, b) => a - b); return `${x[x.length >> 1]} / ${x.at(-1)}`; };
console.log(`| game | changed | played before (ticks) | a frame of this window, ms | first picture, ms (middle / slowest of ${rounds}) | at the same tick again, ms |\n|---|---|---:|---:|---:|---:|`);
for (const o of out) if (!o.over) console.log(`| ${o.game} | ${o.file} | ${o.ticks} | ${two(o.frame)} | ${two(o.first)} | ${two(o.ms)} |`);
console.log(`slowest first picture ${Math.max(...out.flatMap((o) => o.first))} ms, slowest at the same tick ${Math.max(...out.flatMap((o) => o.ms))} ms`);
if (opt('--json')) writeFileSync(opt('--json')!, `${JSON.stringify(out, null, 1)}\n`);
