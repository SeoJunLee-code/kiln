import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { launch, findChrome } from '../../src/chrome.ts';
import { GPU_SWITCHES } from '../../src/look.ts';
const sh = (c: string, ms = 90000): string => { const r = spawnSync('/bin/bash', ['-c', c], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: ms }); return `${r.stdout}${r.stderr ? `(err) ${r.stderr.slice(0, 500)}` : ''}`.trim(); };
const say = (t: string, x: unknown): void => console.log(`\n## ${t}\n${typeof x === 'string' ? x : JSON.stringify(x)}`);
const exe = findChrome()!, app = exe.replace(/\/Contents\/.*/, ''), X = join(dirname(sh('getconf DARWIN_USER_TEMP_DIR').replace(/\/$/, '')), 'X', 'com.google.Chrome.code_sign_clone');
const sys = (from: Date, n = 14): string => sh(`log show --start '${from.toISOString().slice(0, 19).replace('T', ' ')}+0000' --style compact --info --predicate '(process == "kernel" OR process == "amfid" OR process == "syspolicyd") AND (eventMessage CONTAINS "AMFI" OR eventMessage CONTAINS[c] "code signature" OR eventMessage CONTAINS[c] "CODE SIGNING" OR eventMessage CONTAINS[c] "provision" OR process == "amfid")' | grep -v "^Timestamp" | tail -${n} | cut -c1-420`);
const run = (f: string): string => { const r = spawnSync(f, ['--version'], { encoding: 'utf8', timeout: 20000 }); return `${r.status} ${r.signal} ${(r.stderr || '').slice(0, 260)}`; };
const count = (label: string, n: number, one: (i: number) => string): void => {
  const at = new Date(), got: Record<string, number> = {}; let first = '';
  for (let i = 0; i < n; i++) { const v = one(i), k = v.startsWith('0 ') ? 'ok' : v.split(' ').slice(0, 2).join(' '); got[k] = (got[k] ?? 0) + 1; if (k !== 'ok' && !first) first = v; }
  say(label, `${JSON.stringify(got)} ${first}`); if (first) say(`${label}: the system said`, sys(at));
};
// A copy of Chrome nobody has run: the system has not looked at its signature yet, as when it has forgotten it.
const fresh = (second: (exe2: string, dir: string) => void) => (): string => {
  const dir = mkdtempSync('/tmp/fresh-'), copy = join(dir, 'Google Chrome.app');
  sh(`cp -Rc "${app}" "${copy}"`);
  const main = join(copy, 'Contents/MacOS/Google Chrome');
  second(main, dir);
  const v = run(main);
  rmSync(dir, { recursive: true, force: true });
  return v;
};
const other = (keep: string[]) => (main: string, dir: string): void => {
  const c = join(dir, 'other', 'Google Chrome.app.bundle', 'Contents'); mkdirSync(join(c, 'MacOS'), { recursive: true });
  for (const k of keep) sh(`cp -Rc "${join(dirname(dirname(main)), k)}" "${join(c, k)}"`);
  const l = join(c, 'MacOS', 'Google Chrome'); linkSync(main, l); sh(`codesign -dv "${l}"`); statSync(l);
};
count('fresh copy, no second name', 12, fresh(() => {}));
count('fresh copy, second name in a whole bundle', 12, fresh(other(['Frameworks', 'Info.plist', 'embedded.provisionprofile', '_CodeSignature', 'CodeResources', 'Resources', 'PkgInfo', 'Library'])));
count('fresh copy, second name, no profile yet', 12, fresh(other(['Frameworks', 'Info.plist'])));
count('fresh copy, second name, nothing else yet', 12, fresh(other([])));

// The engine's own launch: browser A runs; its copy is half gone, as while it is being removed; then B is started.
const ON = '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets';
for (const [how, args] of [['before (the copy on)', [...GPU_SWITCHES, ON]], ['after (launch as it is now)', GPU_SWITCHES]] as const) for (const gone of ['Frameworks', 'embedded.provisionprofile']) {
  const at = new Date(); let up = 0, copies = 0; const bad: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = await launch({ args: [...args] }); await new Promise((r) => setTimeout(r, 300));
    let dirs: string[] = []; try { dirs = readdirSync(X); } catch { /* none */ }
    if (statSync(exe).nlink > 1) copies++;
    for (const d of dirs) sh(`cd "${X}/${d}"/*.bundle/Contents 2>/dev/null && rm -rf "${gone}" && codesign -dv "MacOS/Google Chrome"`);
    try { const b = await launch({ args: [...args] }); up++; await b.close(); } catch (e) { bad.push(String((e as Error).message).slice(0, 300)); }
    await a.close();
    sh(`rm -rf "${X}"/*`);
  }
  say(`${how}, ${gone} of A's copy gone`, { up, died: bad.length, copies, first: bad[0] }); if (bad.length) say('the system said', sys(at));
}

// Beside one another, with the switch: do any die, and is there ever a second name?
const until = Date.now() + 240000; let n = 0, names = 0; const died: string[] = [];
await Promise.all([0, 1, 2, 3].map(async (k) => { while (Date.now() < until) { n++; try { const b = await launch({ args: GPU_SWITCHES }); names = Math.max(names, statSync(exe).nlink); await new Promise((r) => setTimeout(r, (k * 137 + n * 53) % 400)); await b.close(); } catch (e) { died.push(String((e as Error).message).slice(0, 300)); } } }));
say('side by side, as launch is now', { n, died, names });
process.exit(0);
