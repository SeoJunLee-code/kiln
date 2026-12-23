import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { launch, findChrome } from '../../src/chrome.ts';
const app = findChrome()!.replace(/\/Contents\/.*/, ''), sh = (c: string): void => { spawnSync('/bin/bash', ['-c', c]); };
const CHURN = `const { linkSync, statSync, unlinkSync } = require('fs'); const [, a, b] = process.argv; console.log('go'); for (;;) { try { linkSync(a, b); statSync(b); unlinkSync(b); } catch {} }`;
let threw = 0;
for (let i = 0; i < 40; i++) {
  const dir = mkdtempSync('/tmp/fresh-'), copy = join(dir, 'Google Chrome.app'), main = join(copy, 'Contents/MacOS/Google Chrome'), other = join(dir, 'other/Google Chrome.app.bundle/Contents');
  sh(`cp -Rc "${app}" "${copy}"`); mkdirSync(dirname(other), { recursive: true }); sh(`cp -Rc "${copy}/Contents" "${other}"; rm "${other}/MacOS/Google Chrome"`);
  const p = spawn(process.execPath, ['-e', CHURN, main, join(other, 'MacOS/Google Chrome')], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((ok) => p.stdout!.once('data', ok));
  process.env.KILN_CHROME = main;
  try { await (await launch()).close(); } catch (e) { threw++; console.log('threw', String((e as Error).message).slice(0, 300)); }
  p.kill('SIGKILL'); await new Promise((ok) => p.once('exit', ok)); rmSync(dir, { recursive: true, force: true });
}
console.log('done, threw', threw); process.exit(0);
