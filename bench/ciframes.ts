// Frame times in a headless browser, for the evidence record of each CI job (scripts/evidence.ts
// --frames). A 2D and a 3D scene replay their recorded input in the real player for a few
// seconds; every frame's work (the player's frame callback) and the time between frames are
// kept. Headless frames are not paced by a display and a CI machine is shared, so the numbers
// belong to that run and machine: the record holds them, and nothing compares them across machines.
// How often a busy machine's browser gives a frame is its own affair (8 a second on a macOS runner,
// with 1 ms of the player's work in each), so a scene is measured for the seconds asked and on
// until LEAST frames have come.
//
//   node bench/ciframes.ts [--seconds 4] > frames.json
//
// Without a browser it prints {"ciframes":1,"skipped":"..."} and exits 0.
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { serve } from '../src/serve.ts';
import { hook, summarize } from './frames.ts';

export const CIFRAMES = 1;
const at = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
/**
 * The scenes measured: the Lite proof game's largest level, a 3D example, and the three levels of
 * the Standard proof game (the third-person demo of docs/PARITY.md "Gates → Standard": skinned
 * glTF, rapier, lights, nav), the 3D ones drawn with WebGL2 (every CI OS has it; WebGPU it does not).
 */
export const STANDARD = ['level1', 'level2', 'level3'].map((l) => `proof/standard/game/${l}`);
export const SCENES = [{ scene: 'proof/lite/game/level3', query: '' }, { scene: 'examples/arena3d', query: '?renderer=webgl2' }, ...STANDARD.map((scene) => ({ scene, query: '?renderer=webgl2' }))];

export interface SceneFrames { scene: string; query: string; frames: number; frameMedian: number; frameP99: number; cpuMedian: number; cpuP99: number; cpuMean: number;
  /** Frames the browser gave the page while it was measured, and those the player's loop took. */
  offered: number; taken: number;
  /**
   * CPU time (ms) of the page's main thread for each frame: everything it did, the player's work
   * among it. The `cpu` times are by the clock, and grow when another process has the core.
   */
  thread: number }
export interface CiFrames { ciframes: number; seconds: number; browser?: string; gpu?: string; scenes: SceneFrames[]; skipped?: string }

/** The least frames a scene's numbers are made of. */
export const LEAST = 10;
/** A browser that gives a page no frame for this long (ms) has stopped drawing it: an error, not a slow machine. */
const STALLED = 20000;

/**
 * The first reading of a page's thread clock that says something. On Windows it now and then says 0 for some 50 ms from when it
 * is first asked, and then all the thread has used since it began. Taken from such a 0, the 280 to 600 ms that opening the page
 * took were counted as the frames' (8 of 501 pages, windows-latest, 2026-12-22): 18 and 19 ms a frame where there are 3.
 */
export async function clockSet(read: () => Promise<number>, wait = 10): Promise<number> {
  for (const since = performance.now(); ;) {
    const ms = await read();
    if (ms > 0) return ms;
    if (performance.now() - since > STALLED) throw new Error(`the page's thread clock says 0 for ${STALLED / 1000} s`);
    await sleep(wait);
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const two = (v: number): number => Math.round(v * 100) / 100;

export async function ciframes(seconds = 4, scenes = SCENES): Promise<CiFrames> {
  if (!findChrome()) return { ciframes: CIFRAMES, seconds, scenes: [], skipped: 'no Chrome or Edge on this machine' };
  const out: CiFrames = { ciframes: CIFRAMES, seconds, scenes: [] };
  const browser = await launch({ args: GPU_SWITCHES });
  try {
    for (const { scene: name, query } of scenes) {
      // A scene that loads another starts over a little before it would, as bench/frames.ts does.
      const r = await command('run', { file: at(`${name}.kiln`), inputFile: at(`${name}.input`) });
      const load = Number(/tick=(\d+) .*load=/.exec(r.text)?.[1]);
      const server = await serve(at(`${name}.kiln`), at(`${name}.input`), 0);
      try {
        const page = await browser.open(`http://127.0.0.1:${server.port}/${query}`, { width: 960, height: 540 }, { serve: server.files });
        for (let i = 0; i < 400 && !(await page.eval<boolean>('!!window.kiln')); i++) await sleep(50);
        await page.eval(hook(load ? load - 20 : 1e9));
        await sleep(1000);
        await page.send('Performance.enable');
        const threadTime = async (): Promise<number> => (await page.send('Performance.getMetrics')).metrics.find((m: { name: string }) => m.name === 'ThreadTime').value * 1000;
        const threadFrom = await clockSet(threadTime);
        await page.eval('bench.start()');
        await sleep(seconds * 1000);
        // One more than LEAST: a frame's time is from the one before it.
        for (let had = -1, since = performance.now(); ;) {
          const { offered } = await page.eval<{ offered: number }>('bench.count()');
          if (offered > LEAST) break;
          if (offered !== had) { had = offered; since = performance.now(); }
          if (performance.now() - since > STALLED) throw new Error(`${name}: no frame for ${STALLED / 1000} s after ${offered} frames`);
          await sleep(50);
        }
        const thread = await threadTime() - threadFrom;
        const { offered, taken } = await page.eval<{ offered: number; taken: number }>('bench.count()');
        const got = await page.eval<{ frame: number[]; cpu: number[]; gpu: string; browser: string }>('bench.stop()');
        if (page.errors().length) throw new Error(`${name}: ${page.errors()[0]}`);
        if (got.frame.length < 2) throw new Error(`${name}: the player took ${taken} of ${offered} frames`);
        const s = summarize(got);
        out.browser = got.browser;
        out.gpu = got.gpu;
        out.scenes.push({ scene: name, query, frames: s.frames, frameMedian: two(s.median), frameP99: two(s.p99), cpuMedian: two(s.cpuMedian), cpuP99: two(s.cpuP99), cpuMean: two(s.cpuMean), offered, taken, thread: two(thread / offered) });
      } finally { server.close() }
    }
  } finally { await browser.close() }
  return out;
}

if (/(^|[\\/])ciframes\.ts$/.test(process.argv[1] ?? '')) {
  const i = process.argv.indexOf('--seconds');
  process.stdout.write(`${JSON.stringify(await ciframes(i < 0 ? 4 : Number(process.argv[i + 1])), null, 2)}\n`);
  process.exit(0);
}
