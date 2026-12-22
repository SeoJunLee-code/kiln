// The files of the part that hung, as CI runs them, again and again; when nothing is said for 4 minutes: what is alive, and stop.
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const files = readFileSync('lab/x/part.txt', 'utf8').trim().split(/\r?\n/), until = Date.now() + Number(process.argv[2]) * 60000;
for (let r = 1; Date.now() < until; r++) {
  const dir = `${process.cwd()}/tell${r}`; mkdirSync(dir);
  const p = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', ...files], { env: { ...process.env, TELL_DIR: dir, NODE_OPTIONS: `--import=${pathToFileURL('lab/x/tell.mjs').href}` } });
  let out = '', last = Date.now(); const began = Date.now();
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; last = Date.now(); });
  const code = await new Promise((ok) => {
    const w = setInterval(() => { if (Date.now() - last > 240000) { clearInterval(w); ok('HUNG'); } }, 5000);
    p.once('exit', (c) => { clearInterval(w); ok(c); });
  });
  console.log(`RESULT round ${r}: ${code} after ${Math.round((Date.now() - began) / 1000)} s; ${(out.match(/^ℹ (pass|fail) \d+/gm) ?? []).join(' ')}`);
  if (code === 0) continue;
  console.log(`LAST ${out.split('\n').slice(-25).join('\nLAST ')}`);
  for (const f of readdirSync(dir)) if (Date.now() - statSync(`${dir}/${f}`).mtimeMs < 45000) console.log(`ALIVE ${f} ${readFileSync(`${dir}/${f}`, 'utf8').replaceAll('\n', '\nALIVE ')}`);
  if (code === 'HUNG') { console.log(execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process | ? { $_.Name -match \'node|chrome|msedge\' } | % { \'PROC {0} parent {1} {2} {3}\' -f $_.ProcessId, $_.ParentProcessId, $_.Name, ($_.CommandLine -replace \'\\s+\', \' \').Substring(0, [Math]::Min(170, $_.CommandLine.Length)) }"', { encoding: 'utf8' })); process.exit(1); }
}
