// Superseded: the change is on its own branch from main, claude/reload-first-picture. Kept with fast.patch as the first trial.
// The engine as it is, copied to a folder of its own with `fast.patch` on it. `src/` and `web/` here are not
// touched: the patch is what they would have to change for a saved file to show within 0.1 s.
//   node lab/verify-proof/engine.ts   prints the folder (for a look by hand: node FOLDER/src/cli.ts play GAME)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname, PATCH = new URL('fast.patch', import.meta.url).pathname;
export function engine(patch = PATCH): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-fast-'));
  // Linked whole but for the two folders the patch is on, and what no engine reads.
  for (const f of readdirSync(ROOT)) if (!['src', 'web', '.git'].includes(f)) symlinkSync(join(ROOT, f), join(dir, f));
  for (const f of ['src', 'web']) cpSync(join(ROOT, f), join(dir, f), { recursive: true });
  if (patch) execFileSync('git', ['apply', '--unsafe-paths', `--directory=${dir}`, patch], { cwd: '/' });
  return dir;
}
if (import.meta.main) console.log(engine());
