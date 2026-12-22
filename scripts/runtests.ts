// `npm test`: every test file, or those named, with all of the machine at work. CI does not come through here (ci.yml).
//
//   node scripts/runtests.ts [FILE or node --test option ...]
//
// Against plain `node --test`: as many files at once as there are cores (Node leaves one idle: 2 cores 2 and not 1, 4 cores
// 4 and not 3, 8 cores 8 and not 7), and what Node compiled is kept for the next start (src/startcache.ts), of which a run
// makes thousands. Which tests run is the same. An option given here comes last and wins: --test-concurrency=2.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cacheFolder } from '../src/startcache.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Run these test files; the exit code. */
export function runTests(files: string[], options: string[] = []): number {
  const dir = process.env.NODE_COMPILE_CACHE || cacheFolder();
  return spawnSync(process.execPath, ['--test', `--test-concurrency=${availableParallelism()}`, ...options, ...files], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...dir && { NODE_COMPILE_CACHE: dir } } }).status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), files = args.filter((a) => !a.startsWith('-'));
  process.exitCode = runTests(files.length ? files : readdirSync(`${ROOT}tests`).filter((f) => f.endsWith('.test.ts')).sort().map((f) => `tests/${f}`), args.filter((a) => a.startsWith('-')));
}
