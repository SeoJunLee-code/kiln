// Which OSes a CI run leaves out (ci.yml, job `scope`). macOS runners are few and their tests end last, so a pull request
// goes without macOS unless it touches what has failed on macOS alone; the train it is merged by (scripts/train.ts) and
// every push to main run all three, and `land` merges nothing that all three have not passed. Plain JavaScript: the job
// runs it with the runner's own Node.
//
//   node scripts/cios.mjs EVENT < changed files       two lines for $GITHUB_OUTPUT: skip=[...] and oses=...
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// What a pull request must touch to run on macOS itself. By record (docs/EXP-DEVSPEED-2026-12-22.ko.md): of what failed on
// macOS alone, the faults that were real lay in a physics backend (#273) and the desktop package (#308). Beside them what
// is macOS's own: starting its Chrome, drawing on its GPU, the zips with a Node or Electron for it, and this CI.
export const MAC = /^(backends\/|src\/(chrome|desktop|package|bundle|zip)\.ts$|src\/[^/]+\.cjs$|web\/(gpu|gl)[^/]*\.ts$|scripts\/(bundle|npxcheck|cios|testparts)\.|\.github\/(workflows\/ci\.yml$|actions\/))/;

/** The OSes left out of a run for this event and these changed files. */
export function leftOut(event, files) {
  return event === 'pull_request' && !files.some((f) => MAC.test(f)) ? ['macos-latest'] : [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = leftOut(process.argv[2], readFileSync(0, 'utf8').split('\n').filter(Boolean));
  console.log(`skip=${JSON.stringify(out.map((os) => ({ os })))}`);
  console.log(`oses=${['ubuntu-latest', 'macos-latest', 'windows-latest'].filter((os) => !out.includes(os)).join(',')}`);
}
