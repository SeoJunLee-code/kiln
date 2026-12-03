// Bytes of the four render files as a build ships them (types stripped, /*play*/ spans dropped,
// squeezed), at HEAD and in the working tree; then the whole engine of a 2D and a 3D build now.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from '/home/user/kiln/src/build.ts';
import { squeeze } from '/home/user/kiln/src/squeeze.ts';

const ROOT = '/home/user/kiln';
const shipped = (ts: string): string => squeeze(stripTypeScriptTypes(ts).replace(/\/\*play\*\/[^]*?\/\*\/play\*\//g, '').replace(/((?:from|import)\s+')(\.\.?\/[^']+)\.ts'/g, "$1$2.js'").replace(/(import\(')(\.\.?\/[^']+)\.ts'/g, "$1$2.js'"));
let before = 0, after = 0, gzBefore = 0, gzAfter = 0;
for (const f of ['web/gpu.ts', 'web/gl.ts', 'web/mesh.ts', 'web/view3.ts']) {
  const head = shipped(execFileSync('git', ['show', `HEAD:${f}`], { cwd: ROOT, encoding: 'utf8' })), now = shipped(readFileSync(join(ROOT, f), 'utf8'));
  const a = Buffer.byteLength(head), b = Buffer.byteLength(now), ga = gzipSync(head, { level: 9 }).length, gb = gzipSync(now, { level: 9 }).length;
  before += a; after += b; gzBefore += ga; gzAfter += gb;
  console.log(`${f}: ${a} -> ${b} (${b - a >= 0 ? '+' : ''}${b - a}), gzip ${ga} -> ${gb} (${gb - ga >= 0 ? '+' : ''}${gb - ga})`);
}
console.log(`four files: ${before} -> ${after} (+${after - before}), gzip ${gzBefore} -> ${gzAfter} (+${gzAfter - gzBefore})`);

const game = (files: string[]): string => { const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')); for (const f of files) copyFileSync(join(ROOT, 'examples', f), join(dir, f)); return dir; };
const flat = build(join(game(['maze.kiln', 'platformer.kiln', 'hero.svg']), 'maze.kiln'), mkdtempSync(join(tmpdir(), 'kiln-out-')));
const solid = build(join(game(['arena3d.kiln', 'gem.obj']), 'arena3d.kiln'), mkdtempSync(join(tmpdir(), 'kiln-out-')));
console.log(`whole engine now (with whatever else is being changed in the tree): 2D ${flat.engineBytes} (gzip ${flat.engineGzip}), 3D ${solid.engineBytes} (gzip ${solid.engineGzip})`);
