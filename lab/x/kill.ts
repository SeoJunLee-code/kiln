import { spawn, spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { launch, findChrome } from '../../src/chrome.ts';
import { GPU_SWITCHES } from '../../src/look.ts';
const sh = (c: string, ms = 90000): string => { const r = spawnSync('/bin/bash', ['-c', c], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: ms }); return `${r.stdout}${r.stderr ? `(err) ${r.stderr.slice(0, 500)}` : ''}`.trim(); };
const say = (t: string, x: unknown): void => console.log(`\n## ${t}\n${typeof x === 'string' ? x : JSON.stringify(x)}`);
const exe = findChrome()!, app = exe.replace(/\/Contents\/.*/, ''), X = join(dirname(sh('getconf DARWIN_USER_TEMP_DIR').replace(/\/$/, '')), 'X', 'com.google.Chrome.code_sign_clone');
const sys = (from: Date, n = 16): string => sh(`log show --start '${from.toISOString().slice(0, 19).replace('T', ' ')}+0000' --style compact --info --predicate '(process == "kernel" OR process == "amfid") AND (eventMessage CONTAINS[c] "not valid" OR eventMessage CONTAINS[c] "invalid" OR eventMessage CONTAINS "CODE SIGNING" OR eventMessage CONTAINS "ASP" OR eventMessage CONTAINS[c] "fatal" OR eventMessage CONTAINS "AMFI:")' | grep -vi "invalidated because\\|^Timestamp" | tail -${n} | cut -c1-420`);
const run = (f: string): string => { const r = spawnSync(f, ['--version'], { encoding: 'utf8', timeout: 20000 }); return `${r.status} ${r.signal} ${(r.stderr || '').slice(0, 500)}`; };

// 1. A second name of the program that comes and goes while the system looks at the program for the first time.
const CHURN = `const { linkSync, statSync, unlinkSync } = require('fs'); const [, a, b] = process.argv; console.log('go'); for (;;) { try { linkSync(a, b); statSync(b); unlinkSync(b); } catch {} }`;
const freshCopy = (): { dir: string; main: string } => { const dir = mkdtempSync('/tmp/fresh-'), copy = join(dir, 'Google Chrome.app'); sh(`cp -Rc "${app}" "${copy}"`); return { dir, main: join(copy, 'Contents/MacOS/Google Chrome') }; };
for (const churn of [false, true]) {
  const at = new Date(), got: Record<string, number> = {}, firsts: Record<string, string> = {};
  for (let i = 0; i < 60; i++) {
    const { dir, main } = freshCopy(), other = join(dir, 'other/Google Chrome.app.bundle/Contents');
    mkdirSync(dirname(other), { recursive: true }); sh(`cp -Rc "${dirname(dirname(main))}" "${other}"; rm "${other}/MacOS/Google Chrome"`);
    const p = churn ? spawn(process.execPath, ['-e', CHURN, main, join(other, 'MacOS/Google Chrome')], { stdio: ['ignore', 'pipe', 'ignore'] }) : undefined;
    if (p) await new Promise((ok) => p.stdout!.once('data', ok));
    const v = run(main), k = v.startsWith('0 ') ? 'ok' : v.split(' ').slice(0, 2).join(' '); got[k] = (got[k] ?? 0) + 1; firsts[k] ??= v;
    if (p) { p.kill('SIGKILL'); await new Promise((ok) => p.once('exit', ok)); }
    rmSync(dir, { recursive: true, force: true });
  }
  delete firsts.ok; say(`first run of a copy, second name ${churn ? 'coming and going' : 'never'}`, { got, firsts });
  if (churn) say('the system said', sys(at));
}

// 2. Why did B not die before? What is left of A's copy, and where the program is by the system's word.
{ const ON = '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets';
  const a = await launch({ args: [...GPU_SWITCHES, ON] }); await new Promise((r) => setTimeout(r, 1000));
  for (const d of readdirSync(X)) say('damage', sh(`cd "${X}/${d}"/*.bundle/Contents && rm -rf Frameworks; ls; codesign -dv "$PWD/MacOS/Google Chrome"; stat "$PWD/MacOS/Google Chrome"`));
  say('run after it', [run(exe), run(exe), run(exe)]); await a.close(); }

// 3. Chrome's own copies, by launch: four at once from a program the system has not looked at, the copy on and off in turns.
const tally = { on: { rounds: 0, starts: 0, died: [] as string[] }, off: { rounds: 0, starts: 0, died: [] as string[] } };
const real = process.stderr.write.bind(process.stderr); let now: 'on' | 'off' = 'on';
process.stderr.write = ((s: string) => { if (/started once more/.test(String(s))) tally[now].died.push(String(s).slice(0, 300)); return real(s); }) as typeof process.stderr.write;
const began = new Date(), until = Date.now() + 540000;
while (Date.now() < until) {
  const { dir, main } = freshCopy(); process.env.KILN_CHROME = main; const t = tally[now]; t.rounds++;
  const args = now === 'on' ? [...GPU_SWITCHES, '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'] : GPU_SWITCHES;
  await Promise.all([0, 1, 2, 3].map(async (k) => { await new Promise((r) => setTimeout(r, k * 150 + Math.random() * 150)); for (let i = 0; i < 2; i++) { t.starts++; try { const b = await launch({ args: [...args] }); await b.close(); } catch (e) { t.died.push(`threw: ${String((e as Error).message).slice(0, 300)}`); } } }));
  rmSync(dir, { recursive: true, force: true }); now = now === 'on' ? 'off' : 'on';
}
say('launch, four at once', { on: { ...tally.on, died: tally.on.died.length }, off: { ...tally.off, died: tally.off.died.length } });
say('deaths, first five each', [...tally.on.died.slice(0, 5), '--', ...tally.off.died.slice(0, 5)].join('\n'));
if (tally.on.died.length + tally.off.died.length) say('the system said', sys(began, 30));
process.exit(0);
