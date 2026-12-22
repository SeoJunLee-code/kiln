// Where a page is when it stops answering: the steps of "browser: a model saved again is drawn in the
// running game (webgpu)" over and over, each call timed. When one has not answered in 8 s, macOS's
// `sample` writes down what every process of the browser is doing, so the page's main thread waiting on
// the GPU process, busy in script, or idle are told apart. A diagnosis, not a test: it changes nothing.
//   node spikes/reloadhang/run.ts [ROUNDS=20]
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, loadavg } from 'node:os';
import { join } from 'node:path';
import { launch } from '../../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../../src/look.ts';

const rounds = Number(process.argv[2] ?? 20), ex = (n: string): string => new URL(`../../examples/${n}`, import.meta.url).pathname;
const browser = await launch({ args: GPU_SWITCHES });
const sh = (cmd: string, ...a: string[]): string => { try { return execFileSync(cmd, a, { encoding: 'utf8', timeout: 20_000, maxBuffer: 1 << 26 }); } catch (e) { return `(${cmd}: ${(e as Error).message.split('\n')[0]})`; } };
let shown = 0, hung = 0;
function stacks(what: string): void {
  console.log(`HANG ${what}: load ${loadavg().map((v) => v.toFixed(1)).join(' ')}`);
  const ps = sh('ps', '-Ao', 'pid,pcpu,state,args').split('\n').filter((l) => /--type=(renderer|gpu-process)|MacOS\/Google Chrome( |$)/.test(l));
  for (const l of ps) {
    const [pid, cpu, state] = l.trim().split(/\s+/), type = /--type=([\w-]+)/.exec(l)?.[1] ?? 'browser';
    console.log(`  ${pid} ${type} cpu=${cpu} ${state}`);
    if (process.platform !== 'darwin' || shown > 12) continue;
    shown++;
    // The main threads only, and of each the way down that most samples took.
    const s = sh('sample', pid, '1', '-mayDie').split('\n'), at = s.findIndex((x) => /Thread_.*(CrRendererMain|CrGpuMain|CrBrowserMain|main-thread)/.test(x));
    if (at >= 0) console.log(s.slice(at, at + 60).map((x) => `    ${x.slice(0, 170)}`).join('\n'));
  }
}
for (let n = 1; n <= rounds; n++) {
  const dir = mkdtempSync(join(tmpdir(), 'reloadhang-')), scene = join(dir, 'm.kiln'), glb = join(dir, 'b.glb'), said: string[] = [];
  copyFileSync(ex('crate.glb'), glb);
  writeFileSync(scene, 'world hz=60\nentity b\n  pos 1 0 0\n  box 2 2 2\n  sprite mesh=b.glb\nentity eye\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -4 12\n');
  const timed = async <T>(what: string, f: () => Promise<T>): Promise<T | undefined> => {
    const t = performance.now(), dog = setTimeout(() => { hung++; stacks(`round ${n}, ${what}`); }, 8000);
    try { return await f(); } catch (e) { said.push(`${what} FAILED ${(e as Error).message.slice(0, 120)}`); return undefined; }
    finally { clearTimeout(dog); const ms = performance.now() - t; if (ms > 300) said.push(`${what} ${Math.round(ms)}`); }
  };
  const began = performance.now(), query = 'renderer=webgpu', player = await timed('open', () => openPlayer(scene, { browser, watch: true, query }));
  if (player) {
    const p = player.page;
    if (n === 1) console.log('adapter', await p.eval('navigator.gpu?.requestAdapter().then((a) => a ? JSON.stringify({ vendor: a.info?.vendor, architecture: a.info?.architecture, description: a.info?.description, fallback: a.info?.isFallbackAdapter }) : "none")'));
    await timed('first shot', () => p.eval('kiln.shot().then((s) => s.renderer)'));
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    let seen = 0;
    for (const [name, data] of [['ball', readFileSync(ex('ball.glb'))], ['crate', readFileSync(ex('crate.glb'))], ['cut', readFileSync(ex('ball.glb')).subarray(0, 900)]] as const) {
      writeFileSync(glb, data);
      await timed(`${name}: reload`, async () => { for (let i = 0; i < 1500 && (await p.eval<number>('kiln.reloads().length')) <= seen; i++) await new Promise((r) => setTimeout(r, 20)); seen++; });
      await timed(`${name}: shot`, () => p.eval('kiln.shot().then((s) => s.renderer)'));
      if (name === 'cut') continue;
      const fresh = await timed(`${name}: open another`, () => openPlayer(scene, { browser, query }));
      if (fresh) { await timed(`${name}: its shot`, () => fresh.page.eval('kiln.shot().then((s) => s.renderer)')); await timed(`${name}: close it`, () => fresh.close()); }
    }
    const bad = p.errors(); if (bad.length) said.push(`errors ${JSON.stringify(bad).slice(0, 300)}`);
    await timed('close', () => player.close());
  }
  console.log(`round ${n} ${((performance.now() - began) / 1000).toFixed(1)}s load ${loadavg()[0].toFixed(1)}: ${said.join(', ')}`);
}
console.log(`${hung} call(s) of ${rounds} rounds did not answer in 8 s`);
await browser.close();
process.exit(0);
