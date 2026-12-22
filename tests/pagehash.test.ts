// A built page and headless Node reach the same state, tick by tick, with each physics backend, on a plain host (the page then
// runs an engine's build without SIMD or threads) and on a cross-origin isolated one.
// Until 2026-12-22 a crate that fell on a mover (`vel`, not solid) had one hash in a Box2D page and another headless. Headless
// read the bodies from one block, which still held the crate's speed from before the mover pushed it back; a page read each
// body and was right. #371 has the push write the block again, and since #373 a page reads the block too. tests/box2d.test.ts
// holds one such scene to its built files run in Node; here a browser plays them.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { host, openSite } from './site.ts';

const noBrowser = findChrome() ? false : 'no Chrome or Edge on this machine', TICKS = 90;
const noRapier = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? false : 'needs npm ci --prefix backends/rapier';
let browser: Browser;
before(async () => { if (!noBrowser) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!noBrowser) await browser.close(); });

/** The scene of the flaw: a crate falls on a guard that has a speed, stands still and is not solid; then `n` more, mixed by a seed. */
function scenes(b: string, n: number): string[] {
  const d3 = b !== 'box2d', z = (v: number): string => (d3 ? ` ${v}` : '');
  const head = (g: number): string => `world hz=60 gravity=0,${g} physics=${b}\n${d3 ? 'entity eye\n  pos 0 -4 -14\n  eye 0 0 0\n' : ''}entity floor\n  pos -9 1${z(-9)}\n  box 24 1${z(18)}\n  solid\n`;
  const out = [`${head(15)}entity guard\n  pos 0 -1${z(0)}\n  box 1 1${z(1)}\n  vel\nentity crate\n  pos 0.3 -4${z(0)}\n  box 1 1${z(1)}\n  rigid\n`];
  let seed = 9;
  const r = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m, pick = <T,>(a: T[]): T => a[r(a.length)], tenth = (from: number, m: number): string => ((from * 10 + r(m)) / 10).toFixed(1);
  while (out.length <= n) {
    let t = head(pick([15, 20, 30]));
    if (r(3) === 0) t += `entity map\n  pos 6 -3${z(0)}\n  tiles\n    #..\n    #..\n    ###\n`;
    for (let m = 1 + r(3); m; m--) {
      t += `entity g${m}\n  pos ${tenth(m * 3 - 6, 10)} ${pick(['-1', '-0.5', '-2', '0'])}${z(r(3) - 1)}\n  box ${pick(['1 1', '1 2', '2 1', '3 0.5'])}${z(pick([1, 2]))}\n  vel ${pick(['', '1 0', '-2 0', '0 1', '3 -4'])}\n`
        + pick(['', '  body\n', '  body\n  pace x -4 6 3\n', '  pace x -4 6 2\n', '  solid\n  pace x -4 6 2\n', '  solid\n  pace y -4 0 2\n', '  body\n  bounce 0.6\n']);
    }
    for (let c = 1 + r(6); c; c--) {
      t += `entity c${c}\n  pos ${tenth(-4, 90)} ${tenth(-8, 50)}${z(r(3) - 1)}\n  box ${pick(['1 1', '0.7 0.7', '1 0.5'])}${z(pick([1, 0.6]))}\n  rigid ${pick(['', 'ball', 'capsule', 'box bounce=0.5', 'box damp=0.3 spin=0.2', 'ball ccd=1'])}\n`
        + pick(['', '', '  impulse 2 -3\n', '  force 1 0\n', '  vel -3 2\n', '  joint rope world length=2\n']);
    }
    out.push(t);
  }
  return out;
}

for (const b of ['box2d', 'box3d', 'rapier']) {
  test(`browser: a built page of ${b} has the state headless has at every tick, on a plain host and an isolated one`, { skip: noBrowser || (b === 'rapier' && noRapier) }, async () => {
    await loadBackend(b);
    const all = scenes(b, 40);
    // (Each world is freed: an engine holds 128 at once.)
    const here = all.map((t) => { const w = parseScene(t).world, o: string[] = []; for (let k = 0; k < TICKS; k++) { step(w); o.push(hash(w)); } freeLink(w); return o; });
    const dir = mkdtempSync(join(tmpdir(), 'kiln-pagehash-'));
    all.forEach((t, i) => writeFileSync(join(dir, `s${i}.kiln`), t));
    build(join(dir, 's0.kiln'), join(dir, 'out'));
    for (const isolated of [false, true]) {
      const site = await host(join(dir, 'out'), isolated);
      try {
        const page = await openSite(browser, site, '?paused&offscreen', { width: 320, height: 200 });
        assert.equal(await page.eval<string>(`kiln.runTo(${TICKS})`), here[0][TICKS - 1], 'the game itself');
        // The others through the same modules, without opening a page for each.
        const there = await page.eval<string[][]>(`(async () => {
          const { parseScene } = await import('./engine/src/scene.js'), { step, hash } = await import('./engine/src/sim.js'), { freeLink } = await import('./engine/src/physics.js');
          return ${JSON.stringify(all)}.map((t) => { const w = parseScene(t).world, o = []; for (let k = 0; k < ${TICKS}; k++) { step(w); o.push(hash(w)); } freeLink(w); return o; });
        })()`);
        here.forEach((h, i) => { const k = h.findIndex((x, n) => x !== there[i][n]); assert.ok(k < 0, `apart from tick ${k + 1} (isolated: ${isolated})\n${all[i]}`); });
        assert.deepEqual(page.errors(), []);
      } finally { site.close(); }
    }
  });
}
