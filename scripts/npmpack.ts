// Kiln's npm package. Node does not strip the types of files under node_modules, which is where npm puts them, so the
// package carries each engine file twice: the .ts, which `build`, `play` and `share` read as source, and beside it the .js
// Node runs. Without the .js (a plain `npm pack`) bin/kiln.js starts Node a second time with a hook that strips them at
// every start: `kiln check` in 282 ms and not 132 (2026-12-22).
//
//   node scripts/npmpack.ts [--out DIR]     kiln-engine-VERSION.tgz in DIR (default: here). Publishes nothing
//
// The .js are made here each time, in a folder of their own: none is ever in the checkout, so none can be old. Stripping
// leaves spaces where the types were, so a line and column in x.js are those of x.ts.
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kilnFiles } from '../src/bundle.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** The engine files that get a .js beside them. Games in examples/ and templates/ stay as a user would write them. */
export const twice = (files: string[]): string[] => files.filter((f) => /^(src|web|backends)\/.*\.ts$/.test(f));
/** What Node runs of a .ts: no types, and the .js of the files it takes in (`from`, `import`, `new URL`), every character where it was. */
export const prepared = (ts: string): string => stripTypeScriptTypes(ts).replace(/((?:\bfrom|\bimport)\s*\(?\s*|\bnew URL\()(['"])(\.\.?\/[^'"\n]*)\.ts\2/g, '$1$2$3.js$2');

/** The package's folder, written to `dir`: its files' names. */
export function stage(dir: string): string[] {
  const files = kilnFiles(), js = twice(files).map((f) => f.replace(/\.ts$/, '.js'));
  const both = js.filter((f) => files.includes(f));
  if (both.length) throw new Error(`a .js is in the way of the one made here: ${both.join(' ')}`);
  for (const f of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); copyFileSync(join(ROOT, f), join(dir, f)); }
  for (const f of twice(files)) writeFileSync(join(dir, f.replace(/\.ts$/, '.js')), prepared(readFileSync(join(ROOT, f), 'utf8')));
  // npm runs `prepublishOnly` before it publishes a folder: it stops one that is a checkout (below), and is not in the package.
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  delete pkg.scripts.prepublishOnly;
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  appendFileSync(join(dir, 'README.md'), '\nIn this package an error inside Kiln names a file such as `src/sim.js:1680`: `src/sim.ts` beside it, with its types, has the same line.\n');
  return [...files, ...js].sort();
}

/** The package file in `out`, with what npm says of it. */
export function pack(out: string): { file: string; info: { size: number; unpackedSize: number; entryCount: number; files: { path: string }[] }; files: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-npmpack-'));
  try {
    const files = stage(dir), args = ['pack', '--json', '--pack-destination', out];
    const r = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"npm.cmd ${args.map((a) => `"${a}"`).join(' ')}"`], { cwd: dir, encoding: 'utf8', windowsVerbatimArguments: true })
      : spawnSync('npm', args, { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`npm pack failed:\n${r.stdout}${r.stderr}`);
    const info = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')))[0];
    return { file: join(out, info.filename), info, files };
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--not-from-here')) {
  console.log('E npm publish: a checkout makes the slower package, without the stripped engine (hint: node scripts/npmpack.ts, then npm publish the .tgz it names)');
  process.exitCode = 1;
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out'), { file, info } = pack(resolve(at < 0 ? '.' : process.argv[at + 1]));
  console.log(`ok package ${file} bytes=${info.size} unpacked=${info.unpackedSize} files=${info.entryCount} (nothing is published)`);
}
