// How long Chrome takes to start, from spawn to its "DevTools listening" line, on this machine
// and right now: for "browser did not start in 30000ms" in CI. Each launch is spawned the way
// src/chrome.ts `launch` spawns it (same switches), its stderr is kept whole with each line's
// time since spawn, and one JSON line per launch is printed. The first launch of a fresh CI
// machine is the one to watch: the run's first launches are the ones that failed.
//
//   node bench/chromestart.ts [--n 6] [--together 1] [--verbose] [--out FILE] [--env NAME=VALUE ...]
//
// --together K starts K browsers at once (the tests' files start theirs side by side).
// --verbose adds Chrome's own startup log (--enable-logging=stderr --v=1).
// --env sets a variable for the browser only (e.g. DBUS_SYSTEM_BUS_ADDRESS=disabled:).
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, launchArgs, browserEnv } from '../src/chrome.ts';

const argv = process.argv.slice(2);
const opt = (name: string, d: string): string => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : d; };
const n = Number(opt('n', '6')), together = Number(opt('together', '1')), out = opt('out', '');
const verbose = argv.includes('--verbose');
const env: Record<string, string> = {};
argv.forEach((a, i) => { if (a === '--env') { const [k, ...v] = argv[i + 1].split('='); env[k] = v.join('='); } });

const exe = findChrome();
if (!exe) { console.error('no Chrome found'); process.exit(1); }
const uptime = (): number => { try { return Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]); } catch { return -1; } };

interface Start { i: number; firstByte: number; listening: number; exited: number | null; ms: number; uptime: number; lines: string[] }

function one(i: number, limit = 60000): Promise<Start> {
  const profile = mkdtempSync(join(tmpdir(), 'kiln-chromestart-'));
  const up = uptime(), t0 = performance.now();
  const child = spawn(exe!, launchArgs({ args: verbose ? ['--enable-logging=stderr', '--v=1'] : [] }, profile),
    { stdio: ['ignore', 'ignore', 'pipe'], env: { ...browserEnv(), ...env } });
  const s: Start = { i, firstByte: -1, listening: -1, exited: null, ms: 0, uptime: up, lines: [] };
  let buf = '';
  return new Promise((done) => {
    const finish = (): void => {
      clearTimeout(timer); s.ms = Math.round(performance.now() - t0);
      child.kill(); setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 3000).unref();
      child.once('exit', () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left */ } });
      done(s);
    };
    const timer = setTimeout(finish, limit);
    child.stderr.on('data', (c: Buffer) => {
      const at = Math.round(performance.now() - t0);
      if (s.firstByte < 0) s.firstByte = at;
      buf += c.toString('utf8');
      let k: number;
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 1);
        if (line.trim() && s.lines.length < 400) s.lines.push(`${at} ${line.slice(0, 300)}`);
        if (s.listening < 0 && line.includes('DevTools listening')) { s.listening = at; finish(); }
      }
    });
    child.once('exit', (code) => { if (s.listening < 0) { s.exited = code; finish(); } });
  });
}

for (let i = 0; i < n; i += together) {
  const batch = await Promise.all(Array.from({ length: Math.min(together, n - i) }, (_, j) => one(i + j)));
  for (const s of batch) {
    const slow = s.listening < 0 || s.listening > 5000;
    const line = JSON.stringify({ ...s, lines: slow ? s.lines : s.lines.length });
    console.log(slow ? line : `{"i":${s.i},"firstByte":${s.firstByte},"listening":${s.listening},"uptime":${s.uptime},"lines":${s.lines.length}}`);
    if (out) appendFileSync(out, line + '\n');
  }
}
