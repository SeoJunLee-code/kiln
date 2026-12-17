import { launch } from '/tmp/claude-0/s/211552092789/scratchpad/wtx/src/chrome.ts';
import { serve } from '/tmp/claude-0/s/211552092789/scratchpad/wtx/src/serve.ts';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = await serve('/tmp/claude-0/s/211552092789/scratchpad/wtx/examples/title.kiln', '/tmp/claude-0/s/211552092789/scratchpad/g/game.input', 0);
const b = await launch({});
try {
  const page = await b.open(`http://127.0.0.1:${server.port}/`, { width: 640, height: 400 });
  let href = '';
  for (let i = 0; i < 300; i++) { await sleep(100); try { href = await page.eval<string>('location.search'); } catch {} if (href.includes('level2')) break; }
  console.log('at', href);
  for (let i = 0; i < 100 && !(await page.eval<boolean>('!!window.kiln').catch(() => false)); i++) await sleep(50);
  console.log('hash', await page.eval<string>('kiln.runTo(600)'), page.errors());
} finally { await b.close(); server.close(); }
