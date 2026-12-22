// Is this Kiln running out of a bundle (src/bundle.ts)? Then its Node is the one beside it, not
// one on PATH, and the engine edition has a browser engine of its own.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface Bundled {
  platform: string;
  node: string;
  electron?: string;
  /** Absolute path of the engine's program (Electron), in the engine edition. */
  engine?: string;
}

let known: Bundled | null | undefined;

/** The bundle this Kiln came in, or undefined when it runs from a checkout or a package. */
export function bundled(): Bundled | undefined {
  if (known !== undefined) return known ?? undefined;
  const at = new URL('../bundle.json', import.meta.url);
  known = null;
  if (existsSync(at)) {
    try {
      const b = JSON.parse(readFileSync(at, 'utf8'));
      known = { ...b, ...(b.engine ? { engine: fileURLToPath(new URL(b.engine, at)) } : {}) };
    } catch { /* a broken marker is no bundle */ }
  }
  return known ?? undefined;
}

/** The command that starts Node for Kiln: this process's own Node in a bundle, else `node` on PATH. */
export function nodeCommand(): string {
  return bundled() ? process.execPath.replace(/\\/g, '/') : 'node';
}

/** Is this Kiln an npm package (npx, `npm i`)? Then Node will not strip its types by itself. */
export const fromPackage = (src = fileURLToPath(import.meta.url)): boolean => /[\\/]node_modules[\\/]/.test(src);

/** The file Node runs for a Kiln command: src/cli.ts, or bin/kiln.js in an npm package (it strips the types). */
export function kilnScript(src = fileURLToPath(import.meta.url)): string {
  return fileURLToPath(new URL(fromPackage(src) ? '../bin/kiln.js' : './cli.ts', pathToFileURL(src))).replace(/\\/g, '/');
}
