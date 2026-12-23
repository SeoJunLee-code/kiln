// `kiln go`, `play` and `build` for a folder with a game.js.
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome } from '../chrome.ts';
import { buildPage, pageFiles } from './build.ts';
import { Eyes, go, write } from './go.ts';

export async function pageCommand(cmd: string, rest: string[]): Promise<number> {
  const dir = rest[0], flag = (n: string): string | undefined => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : undefined);
  if (!dir || dir.startsWith('--') || !existsSync(join(dir, 'game.js'))) { console.log(`E K002 ${cmd} needs a folder with a game.js`); return 2; }
  if (cmd === 'build') {
    const out = flag('--out'); if (!out) { console.log('E K002 build needs --out DIR'); return 2; }
    const files = buildPage(dir, out); console.log(`ok built files=${files.length} out=${out}`); return 0;
  }
  if (cmd === 'play') {
    const server = createServer((q, r) => { const path = (q.url ?? '/').split('?')[0].slice(1) || 'index.html', d = pageFiles(readFileSync(join(dir, 'game.js'), 'utf8')).get(path); r.writeHead(d === undefined ? 404 : 200, { 'content-type': path.endsWith('.html') ? 'text/html' : /\.m?js$/.test(path) ? 'text/javascript' : path.endsWith('.wasm') ? 'application/wasm' : 'text/plain' }); r.end(d ?? ''); });
    await new Promise<void>((ok) => server.listen(Number(flag('--port') ?? 5207), '127.0.0.1', ok)); console.log(`ok http://127.0.0.1:${Number(flag('--port') ?? 5207)}/`);
    await new Promise(() => {});
  }
  const verify = rest.includes('--verify'), file = flag('--picture'), eyes = findChrome() ? new Eyes() : undefined;
  eyes?.start(); if (!verify) write(dir, {});
  try {
    const r = await go(dir, { eyes, picture: !!file, slips: verify ? 0 : undefined });
    console.log(r.text); if (file && r.image) writeFileSync(file, r.image);
    return r.code;
  } finally { await eyes?.end(); }
}
