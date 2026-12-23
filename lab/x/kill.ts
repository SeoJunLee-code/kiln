import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { launch, findChrome } from '../../src/chrome.ts';
import { GPU_SWITCHES } from '../../src/look.ts';
const sh = (c: string, ms = 90000): string => { const r = spawnSync('/bin/bash', ['-c', c], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: ms }); return `${r.stdout}${r.stderr ? `(err) ${r.stderr.slice(0, 500)}` : ''}`.trim(); };
const say = (t: string, x: unknown): void => console.log(`\n## ${t}\n${typeof x === 'string' ? x : JSON.stringify(x)}`);
const exe = findChrome()!, app = exe.replace(/\/Contents\/.*/, ''), X = join(dirname(sh('getconf DARWIN_USER_TEMP_DIR').replace(/\/$/, '')), 'X');
const id = (): object => { const s = statSync(exe); return { ino: s.ino, nlink: s.nlink, mtime: s.mtime, ctime: s.ctime }; };
const kernel = (from: Date, n = 40): string => { const p = (d: Date): string => d.toISOString().slice(0, 19).replace('T', ' ') + '+0000'; return sh(`log show --start '${p(from)}' --style compact --info --predicate '(process == "kernel" OR process == "amfid" OR process == "syspolicyd" OR process == "taskgated-helper") AND (eventMessage CONTAINS[c] "chrome" OR eventMessage CONTAINS[c] "code sign" OR eventMessage CONTAINS[c] "AMFI" OR eventMessage CONTAINS[c] "memorystatus" OR eventMessage CONTAINS[c] "jetsam")' | tail -${n} | cut -c1-420`); };
const version = (): string => { const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 20000 }); return `${r.status} ${r.signal} ${r.stdout?.trim()} ${r.stderr?.slice(0, 500)}`; };
const began = new Date();
say('chrome', { exe, id: id(), version: version() });
say('updater', sh('ls -la ~/Library/LaunchAgents /Library/LaunchAgents /Library/LaunchDaemons 2>/dev/null | grep -i google; ps ax | grep -i "[g]oogleupdate\\|[k]eystone"'));
const fw = sh(`ls -d "${app}"/Contents/Frameworks/*.framework/Versions/[0-9]*/"Google Chrome Framework" | head -1`);
say('names in the framework', sh(`strings -a "${fw}" | grep -iE "code.?sign.?clone" | sort -u | head -40`));

// 1. What the copy is.
const b = await launch({ args: GPU_SWITCHES });
await new Promise((r) => setTimeout(r, 1500));
say('exe while a browser runs', id());
say('the copy', sh(`cd "${X}" && find . -maxdepth 5 -path "*code_sign_clone*" -not -path "*/Versions/*" -exec ls -lid {} \\; | head -30; ls -li "${exe}"; ps axo pid,command | grep -i "[c]ode.sign.clone" | cut -c1-300`));
await b.close();
await new Promise((r) => setTimeout(r, 1500));
say('after close: exe, copies', JSON.stringify(id()) + '\n' + sh(`ls -la "${X}"/*code_sign_clone 2>/dev/null`));

// 2. Does --disable-features stop it, with the names found?
for (const names of ['MacAppCodeSignClone']) {
  const args = [...GPU_SWITCHES, `--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,${names}`];
  const c = await launch({ args }); await new Promise((r) => setTimeout(r, 1500));
  say(`with ${names} off`, JSON.stringify(id()) + '\n' + sh(`ls -la "${X}"/*code_sign_clone 2>/dev/null`)); await c.close(); await new Promise((r) => setTimeout(r, 1000));
}

// 3. By hand: a second name of the executable in a bundle that goes away or is half there; then the original is run.
const tries = 40;
const hand = (label: string, go: (dir: string) => void): void => {
  const at = new Date(), got: Record<string, number> = {}; let first = '';
  for (let i = 0; i < tries; i++) {
    const dir = mkdtempSync('/tmp/clone-'); const mac = join(dir, 'Google Chrome.app', 'Contents', 'MacOS'); mkdirSync(mac, { recursive: true });
    const link = join(mac, 'Google Chrome');
    try { linkSync(exe, link); } catch (e) { say(label, String(e)); return; }
    go(link);
    const v = version(), k = v.startsWith('0 ') ? 'ok' : v.split(' ').slice(0, 2).join(' '); got[k] = (got[k] ?? 0) + 1; if (k !== 'ok' && !first) first = v;
    rmSync(dir, { recursive: true, force: true });
  }
  say(label, `${JSON.stringify(got)} ${first}`);
  if (first) say(`${label}: the system said`, kernel(at, 25));
};
hand('a name in an empty bundle, looked up, still there', (l) => { statSync(l); });
hand('a name in an empty bundle, run once by it, still there', (l) => { spawnSync(l, ['--version'], { timeout: 10000 }); });
hand('a name in an empty bundle, looked up, then removed', (l) => { statSync(l); rmSync(l); });
hand('a name in an empty bundle, codesign asked, still there', (l) => { spawnSync('codesign', ['-dv', l]); });
say('exe after', id());

// 4. As the tests are: browsers that start, close and are killed beside one another, for the time left.
const until = Date.now() + 300000; let n = 0, killed = 0; const bad: string[] = [];
await Promise.all([0, 1, 2, 3].map(async (k) => {
  while (Date.now() < until && bad.length < 6) {
    n++; const at = new Date(), before = id();
    const p = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${mkdtempSync('/tmp/prof-')}`, '--no-sandbox', '--no-first-run', ...GPU_SWITCHES, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '', up = false; const t = performance.now();
    const end = new Promise<string>((ok) => p.once('exit', (c, s) => ok(`${c} ${s} at ${Math.round(performance.now() - t)} ms`)));
    await Promise.race([end, new Promise<void>((ok) => p.stderr.on('data', (d) => { err += d; if (/listening on/.test(err)) { up = true; ok(); } }))]);
    if (!up) { bad.push(`${at.toISOString()} ${await end} ${JSON.stringify(before)} ${err.slice(0, 600)}`); console.log(bad.at(-1)); continue; }
    await new Promise((r) => setTimeout(r, Math.random() * 500));
    if (k % 2) { p.kill('SIGKILL'); killed++; } else p.kill('SIGTERM');
    await end;
  }
}));
say('side by side', { n, killed, died: bad.length });
say('chrome at the end', { id: id(), version: version() });
say('crash reports', sh('ls -lt ~/Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports 2>/dev/null | head -20; for f in $(ls -t ~/Library/Logs/DiagnosticReports/*.ips 2>/dev/null | head -4 | tr " " "?"); do echo "== $f"; grep -E "\\"(termination|exception|procPath|captureTime)\\"" $f | cut -c1-700; done'));
say('the system, whole run', kernel(began, 60));
process.exit(0);
