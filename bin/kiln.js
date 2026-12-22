#!/usr/bin/env node
// `npx kiln-engine ...` and `kiln ...` after `npm i -g kiln-engine`: the same commands as
// `node src/cli.ts ...` in a checkout.
//
// Node strips TypeScript types itself, except in files under node_modules, which is where npm
// puts this package. So the package carries the engine stripped, a .js beside each .ts
// (scripts/npmpack.ts), and that is what runs there. A package made by a plain `npm pack` has none:
// then this starts Node again with a hook (hooks.js) that strips the types of Kiln's own files. It
// goes in through --import, because a hook registered in this process would not reach the worker
// threads Kiln starts, and worker threads take their parent's --import.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cli = new URL('../src/cli.ts', import.meta.url), prepared = new URL('../src/cli.js', import.meta.url);
if (existsSync(prepared)) {
  await import(prepared.href);
} else if (!/[\\/]node_modules[\\/]/.test(fileURLToPath(cli))) {
  await import(cli.href);
} else {
  const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', '--import', new URL('./hooks.js', import.meta.url).href, fileURLToPath(cli), ...process.argv.slice(2)], { stdio: 'inherit' });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => child.kill(s));
  child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exit(code ?? 1); });
}
