import { launch } from '/tmp/claude-0/s/211552092789/scratchpad/wtx/src/chrome.ts';
import { serve } from '/tmp/claude-0/s/211552092789/scratchpad/wtx/src/serve.ts';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = await serve('/tmp/claude-0/s/211552092789/scratchpad/wtx/examples/title.kiln', undefined, 0);
const b = await launch({});
const ready = async (page: any) => { for (let i = 0; i < 200 && !(await page.eval('!!window.kiln').catch(() => false)); i++) await sleep(50); };
const key = (k: string, c: string, t: string) => `dispatchEvent(new KeyboardEvent('${t}', { key: '${k}', code: '${c}' }))`;
try {
  const page = await b.open(`http://127.0.0.1:${server.port}/`, { width: 640, height: 400 });
  await ready(page); await sleep(300);
  await page.eval(key('z', 'KeyZ', 'keydown')); await sleep(50); await page.eval(key('z', 'KeyZ', 'keyup'));
  let href = '';
  for (let i = 0; i < 50; i++) { await sleep(100); href = await page.eval<string>('location.search').catch(() => ''); if (href.includes('level1')) break; }
  await ready(page); await sleep(300);
  await page.eval(key('ArrowRight', 'ArrowRight', 'keydown')); await sleep(500); await page.eval(key('ArrowRight', 'ArrowRight', 'keyup')); await sleep(100);
  console.log(href); console.log(await page.eval<string>('kiln.inputLog()'));
} finally { await b.close(); server.close(); }
