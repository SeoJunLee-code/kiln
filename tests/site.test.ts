import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import { host, openSite } from './site.ts';

// The four failures of 2026-12-18..22 said only "kiln is not defined".
test('site: a player that does not start fails with the file it was waiting for', { skip: findChrome() ? false : 'no Chrome or Edge on this machine' }, async () => {
  const src = mkdtempSync(join(tmpdir(), 'kiln-site-src-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  writeFileSync(join(src, 'one.kiln'), 'entity a\n  pos 0 0\n  box 1 1\n');
  build(join(src, 'one.kiln'), out);
  const browser = await launch(), good = await host(out), size = { width: 320, height: 200 };
  // The same folder with one module of the player gone.
  const bad = { ...good, files: { ...good.files, answer: async (url: string) => (url.endsWith('/engine/src/sim.js') ? { status: 404, headers: {}, body: Buffer.alloc(0) } : good.files.answer(url)) } };
  try {
    const page = await openSite(browser, good, '?paused', size);
    assert.equal(await page.eval('typeof kiln.runTo'), 'function');
    await page.close();
    assert.equal((await fetch(good.url)).status, 200);
    await (await openSite(browser, good, '?paused', size, { tcp: true })).close();
    await assert.rejects(openSite(browser, bad, '?paused', size, { wait: 1 }), (e: Error) => {
      assert.match(e.message, /^the player did not start: \{"waited":\d+,"frames":\d+,"readyState":"complete"/);
      assert.match(e.message, /engine\/src\/sim\.js asked at \d+ms 404, net::ERR_ABORTED at \d+ms/);
      assert.match(e.message, /one of its files did not arrive/);
      return true;
    });
  } finally {
    await browser.close(); good.close();
    for (const d of [src, out]) rmSync(d, { recursive: true, force: true });
  }
});
