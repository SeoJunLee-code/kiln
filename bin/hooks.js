// Strip the TypeScript types of Kiln's own files (this package's folder) when they load. Node
// does this itself everywhere but under node_modules; bin/kiln.js starts Node with this file
// through --import when Kiln was installed there. Positions are kept, so stack traces point at
// the right lines.
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url).href;

registerHooks({
  load(url, context, next) {
    if (url.startsWith(ROOT) && url.endsWith('.ts')) {
      return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8')), shortCircuit: true };
    }
    return next(url, context);
  },
});
