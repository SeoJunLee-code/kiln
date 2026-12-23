// The page of a game of one file: index.html, game.js as it was written, and of the engine only what it uses. Any static host serves it.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { engineOf } from '../build.ts';
import { solidGame } from './judge.ts';
import { ready } from './words.ts';

/** The physics a game needs: none, or by whether it is seen in 3D. */
export function backendOf(src: string): '' | 'box2d' | 'box3d' {
  const r = ready(src, false);
  return !r.words.some((w, i) => w.t === 'body' && r.words[i + 1]?.t === '(' && r.words[i - 1]?.t !== '.') ? '' : solidGame(r) ? 'box3d' : 'box2d';
}
export const isPage = (dir: string): boolean => existsSync(join(dir, 'game.js'));
const engines = new Map<string, Map<string, string | Buffer>>();
export function pageFiles(src: string): Map<string, string | Buffer> {
  const backend = backendOf(src), name = /^\s*\/\/\s*([^\n]{1,60})/.exec(src)?.[1].replace(/[<&]/g, '').trim() ?? 'Game';
  let engine = engines.get(backend); if (!engine) engines.set(backend, engine = engineOf('web/page.ts', backend, backend === 'box3d' || backend === 'box2d' ? ['body', 'block'] : []));
  for (const f of ['big.woff2', 'text.woff2', 'OFL.txt']) engine.set(`engine/web/fonts/${f}`, readFileSync(new URL(`../../web/fonts/${f}`, import.meta.url)));
  const load = backend ? `,()=>import('./engine/backends/${backend}/index.js').then((m)=>m.default)` : '';
  return new Map<string, string | Buffer>([...engine, ['game.js', src],
    ['index.html', `<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>\n${['big', 'text'].map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="./engine/web/fonts/${f}.woff2">\n`).join('')}<body><script type="module">\nimport { play } from './engine/web/page.js';\nplay(await (await fetch('./game.js')).text()${load});\n</script>\n`]]);
}
export function buildPage(dir: string, out: string): string[] {
  const files = pageFiles(readFileSync(join(dir, 'game.js'), 'utf8'));
  rmSync(join(out, 'engine'), { recursive: true, force: true });
  for (const [rel, data] of files) { mkdirSync(dirname(join(out, rel)), { recursive: true }); writeFileSync(join(out, rel), data); }
  return [...files.keys()];
}
