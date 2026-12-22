// A quicker start: Node keeps what it compiled, and the types it stripped, for the next one (`module.enableCompileCache`).
// It is a help and never a need: where it cannot be written, or NODE_DISABLE_COMPILE_CACHE is set, all goes as without it.
import { lstatSync, mkdirSync } from 'node:fs';
import { enableCompileCache, flushCompileCache } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The folder for this user, made if need be, or undefined when it is not theirs alone. Node runs the code it finds in such a
 * folder whoever put it there, and on Linux every user can write in /tmp: so not Node's own default, which another user
 * could have made first, but one that belongs to this user and that nobody else can write.
 */
export function cacheFolder(temp = tmpdir()): string | undefined {
  const user = process.getuid?.(), dir = join(temp, `kiln-cache${user === undefined ? '' : `-${user}`}`);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const s = lstatSync(dir);
    return s.isDirectory() && (user === undefined || (s.uid === user && (s.mode & 0o022) === 0)) ? dir : undefined;
  } catch { return undefined; }
}

/** Turn it on for what is imported from here on, and for the threads and processes started from here. A folder the user has set is theirs to say. */
export function keepCompiled(): void {
  if (process.env.NODE_COMPILE_CACHE || process.env.NODE_DISABLE_COMPILE_CACHE) return;
  const dir = cacheFolder();
  if (dir && enableCompileCache(dir).directory) process.env.NODE_COMPILE_CACHE = dir;
}

/** Node writes the cache as it ends, which one that is stopped (`play`, `mcp`) never comes to: those write it once they are ready. */
export const saveCompiled = flushCompileCache;
