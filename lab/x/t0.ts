// What the first readings of a page's ThreadTime say: t0.ts ROOT MINUTES
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2], until = Date.now() + +process.argv[3] * 60000;
const from = (f: string): Promise<any> => import(pathToFileURL(join(root, f)).href);
const { launch } = await from('src/chrome.ts'), { GPU_SWITCHES } = await from('src/look.ts'), { serve } = await from('src/serve.ts');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
let n = 0, zero = 0;
while (Date.now() < until) {
  const browser = await launch({ args: [...GPU_SWITCHES] });
  for (const name of ['proof/lite/game/level3', 'proof/standard/game/level1', 'proof/standard/game/level2']) {
    const at = (x: string): string => join(root, `${name}${x}`), server = await serve(at('.kiln'), at('.input'), 0);
    const page = await browser.open(`http://127.0.0.1:${server.port}/${name.includes('lite') ? '' : '?renderer=webgl2'}`, { width: 960, height: 540 }, { serve: server.files });
    for (let i = 0; i < 400 && !(await page.eval('!!window.kiln')); i++) await sleep(50);
    await sleep(1000);
    await page.send('Performance.enable');
    const t0 = performance.now(), got: string[] = [];
    let first = -1;
    for (const wait of [0, 5, 20, 40, 60, 200]) {
      await sleep(wait);
      const v = (await page.send('Performance.getMetrics')).metrics.find((m: any) => m.name === 'ThreadTime').value * 1000;
      if (first < 0) first = v;
      got.push(`${Math.round(performance.now() - t0)}ms:${v.toFixed(1)}`);
    }
    n++; if (first === 0) zero++;
    if (first === 0 || n <= 6) console.log('T0', name.slice(-15), got.join('  '));
    await page.close(); server.close();
  }
  await browser.close();
}
console.log(`T0 pages ${n}, first reading 0: ${zero}`);
