// `kiln build --isolate`: a built game on a host that sends no headers (GitHub Pages) isolates itself with a service worker, so that its
// rigid bodies run on threads, and reaches the hash headless does. Where that is refused the game runs on one thread and does not load
// for ever.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { loadBackend } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { listen } from './site.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const temp = (): string => mkdtempSync(join(tmpdir(), 'kiln-isolate-'));
const crates = (): string => {
  let t = 'world gravity=0,30\nentity floor\n  pos -2 41\n  box 64 1\n  solid\n';
  for (let i = 0; i < 1000; i++) t += `entity c${i}\n  pos ${(i % 50) * 1.2} ${40 - Math.floor(i / 50) * 1.1}\n  box 1 1\n  rigid\n`;
  return t;
};

test('build --isolate: a host without headers, the first visit loads twice and the bodies run on threads, as headless', { skip }, async () => {
  const src = temp(), out = temp(), text = crates();
  writeFileSync(join(src, 'crates.kiln'), text);
  const { written } = build(join(src, 'crates.kiln'), out, { isolate: true });
  assert.ok(written.includes('sw.js') && (JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')).files as { path: string }[]).some((f) => f.path === 'sw.js'));
  await loadBackend('box2d', 'crates.kiln', text);
  const want = run(text, { ticks: 30 }).hash;
  // `refused`: a browser that will not start a service worker. `kept`: one that keeps nothing in the tab (it would load for ever).
  const cases = [
    { how: 'plain', init: '', loads: 2, isolated: true },
    { how: 'refused', init: 'navigator.serviceWorker.register = () => Promise.reject(new Error("no"));', loads: 1, isolated: false },
    { how: 'nothing kept', init: 'Object.defineProperty(window, "sessionStorage", { get() { throw new Error("no"); } });', loads: 1, isolated: false },
  ];
  for (const { how, init, loads, isolated } of cases) {
    let seen = 0, page;
    const site = await listen((url) => {
      const path = new URL(url, 'http://x').pathname.slice(1) || 'index.html';
      if (path === 'index.html') seen++;
      return { path, body: readFileSync(join(out, path)) };
    });
    try {
      page = await browser.open(`${site.url}?paused&offscreen`, { width: 640, height: 400 }, { init });
      let got: { hash: string; isolated: boolean; threads: number } | undefined;
      // (Between two loads there is no page to ask.)
      for (let i = 0; i < 400 && !(got && got.isolated === isolated); i++) {
        await new Promise((r) => setTimeout(r, 50));
        got = await page.eval<typeof got>(`(async () => {
          if (!window.kiln || crossOriginIsolated !== ${isolated}) return undefined;
          const hash = kiln.runTo(30);
          await new Promise((r) => setTimeout(r, 500));
          return { hash, isolated: crossOriginIsolated, threads: (await import('./engine/backends/box2d/index.js')).THREADS };
        })()`).catch(() => undefined);
      }
      assert.deepEqual(got, { hash: want, isolated, threads: isolated ? Math.min(4, availableParallelism()) : 1 }, how);
      assert.equal(seen, loads, `${how}: times the page was asked for`);
    } finally { await page?.close(); site.close(); }
  }
});

test('build --isolate: a picture on another site is let in; no rigid bodies, and a zip, are refused', () => {
  const src = temp(), out = temp(), body = 'entity a\n  pos 0 0\n  box 1 1\n';
  writeFileSync(join(src, 'far.kiln'), `${body}  sprite @ white https://example.com/hero.png\n  rigid\n`);
  build(join(src, 'far.kiln'), out, { isolate: true });
  assert.match(readFileSync(join(out, 'sw.js'), 'utf8'), /'credentialless'/);
  build(join(src, 'far.kiln'), out);
  assert.ok(!readFileSync(join(out, 'index.html'), 'utf8').includes('serviceWorker'));
  const plain = temp();
  writeFileSync(join(plain, 'none.kiln'), body);
  const cli = (...a: string[]): string => spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'build', ...a, '--isolate'], { encoding: 'utf8' }).stdout;
  assert.match(cli(join(plain, 'none.kiln'), '--out', temp()), /^E K001 .*--isolate is for the threads of rigid bodies/m);
  const zip = join(temp(), 'a.zip');
  assert.match(cli(join(src, 'far.kiln'), '--out', zip), /^E K001 .*not a zip/m);
  assert.ok(!existsSync(zip));
});
