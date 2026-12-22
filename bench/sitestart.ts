// How often a built game's page does not start, and why: the same page opened over and over in one browser, as
// tests/browser.test.ts opens built folders. Found on Windows runners (docs/EXP-DEVSPEED-2026-12-22.ko.md).
//   node bench/sitestart.ts --minutes 10 [--tcp] [--scene wheel.kiln]
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { launch } from '../src/chrome.ts';
import { host, openSite } from '../tests/site.ts';

const argv = process.argv.slice(2), flag = (n: string, or: string): string => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : or);
const until = performance.now() + Number(flag('--minutes', '1')) * 60000, tcp = argv.includes('--tcp');
const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
build(fileURLToPath(new URL(`../examples/${flag('--scene', 'platformer.kiln')}`, import.meta.url)), out);
const browser = await launch();
let pages = 0, failed = 0;
while (performance.now() < until) {
  const site = await host(out);
  pages++;
  try { const page = await openSite(browser, site, '?paused&offscreen', { width: 640, height: 400 }, { tcp }); await page.close(); } catch (e) { failed++; console.log(`FAILED page ${pages}: ${(e as Error).message}`); }
  site.close();
}
await browser.close();
console.log(`ok sitestart tcp=${tcp} pages=${pages} failed=${failed}`);
