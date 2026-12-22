// Whether a page left behind another one stops because the browser puts it in the background: the steps
// at which "a model saved again is drawn (webgpu)" stops on macOS, without the saves, beside busy
// processes, round about in a browser started as launch() does now and in one told not to hold back
// pages in the background. A diagnosis, not a test: it changes nothing.
//   node spikes/awake/run.ts [ROUNDS=16]
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../../src/look.ts';

const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const rounds = Number(process.argv[2] ?? 16), ex = (n: string): string => new URL(`../../examples/${n}`, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const busy = Array.from({ length: availableParallelism() }, () => spawn(process.execPath, ['-e', 'for (;;);'], { stdio: 'ignore' }));
process.on('exit', () => busy.forEach((b) => b.kill('SIGKILL')));
const dir = mkdtempSync(join(tmpdir(), 'awake-')), scene = join(dir, 'm.kiln');
copyFileSync(ex('crate.glb'), join(dir, 'b.glb'));
writeFileSync(scene, 'world hz=60\nentity b\n  pos 1 0 0\n  box 2 2 2\n  sprite mesh=b.glb\nentity eye\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -4 12\n');
const lost = { now: 0, awake: 0 }, worst = { now: 0, awake: 0 }, stopped = { now: 0, awake: 0 };
for (let n = 1; n <= rounds; n++) {
  // now, awake, awake, now: neither is always the later one.
  const kind = [1, 0].includes(n % 4) ? 'now' : 'awake', said: string[] = [];
  const browser = await launch({ args: [...GPU_SWITCHES, ...(kind === 'awake' ? AWAKE : [])], timeout: 10_000 });
  let bad = 0;
  const timed = async <T>(what: string, f: () => Promise<T>): Promise<T | undefined> => {
    const t = performance.now();
    try { return await f(); } catch (e) { bad++; said.push(`${what} FAILED ${(e as Error).message.slice(0, 60)}`); return undefined; }
    finally { const ms = performance.now() - t; worst[kind] = Math.max(worst[kind], ms); said.push(`${what} ${Math.round(ms)}`); }
  };
  const shot = 'kiln.shot().then((s) => s.renderer)', query = 'renderer=webgpu';
  const first = await timed('open', () => openPlayer(scene, { browser, query }));
  if (first) {
    await timed('shot', () => first.page.eval(shot));
    for (let i = 0; i < 2; i++) {
      const other = await timed('other', () => openPlayer(scene, { browser, query }));
      if (other) { await timed('its shot', () => other.page.eval(shot)); await timed('close', () => other.close()); }
      await timed('first again', () => first.page.eval(shot));
    }
    await timed('first close', () => first.close());
  }
  await browser.close().catch(() => {});
  lost[kind] += bad; if (bad) stopped[kind]++;
  console.log(`AWAKE round ${n} ${kind} load ${loadavg()[0].toFixed(1)}: ${said.join(', ')}`);
}
for (const k of ['now', 'awake'] as const) console.log(`AWAKE ${k}: ${stopped[k]} of ${rounds / 2} rounds with a call not answered in 10 s (${lost[k]} calls), slowest call ${Math.round(worst[k])} ms`);
process.exit(0);
