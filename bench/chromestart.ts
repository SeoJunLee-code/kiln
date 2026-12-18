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
//
//   node bench/chromestart.ts --warm
//
// --warm starts the browser once as the tests do (src/chrome.ts `launch`, the GPU switches),
// opens a page and has it make a WebGL2 context and a WebGPU device, and prints how long each
// took. CI runs it before the tests: the first start on a fresh runner then happens here, with
// its time in the log, and not inside a test's limit. It always exits 0.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, launch, launchArgs } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';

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
    { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } });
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

if (argv.includes('--warm')) {
  const t0 = performance.now(), ms = (): number => Math.round(performance.now() - t0);
  const said: Record<string, unknown> = { uptime: uptime() };
  try {
    const browser = await launch({ args: GPU_SWITCHES });
    said.started = browser.started;
    // WebGPU is only offered to a secure context, which about:blank is not: a page of our own on loopback is.
    const server = createServer((_, res) => res.end('<!doctype html><title>warm</title>'));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const page = await browser.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    server.close();
    said.opened = ms();
    said.webgl2 = await page.eval(`!!document.createElement('canvas').getContext('webgl2')`);
    said.webgl2At = ms();
    said.webgpu = await page.eval(`(async () => { const a = await navigator.gpu?.requestAdapter(); const d = await a?.requestDevice(); return !!d; })()`);
    said.webgpuAt = ms();
    await browser.close();
  } catch (e) { said.error = String((e as Error).message ?? e).slice(0, 2000); }
  said.ms = ms();
  console.log(JSON.stringify(said));
  process.exit(0);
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
