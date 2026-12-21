// Electron and Tauri side by side for one game: size, first start (median of 3), and what
// the page says (state hash against headless Kiln, cross-origin isolation, SharedArrayBuffer,
// WebGPU). `node spikes/tauri/measure.ts [TAURI_EXE] [--out FILE.json]`
//
// Electron: `kiln desktop --engine electron`, unzipped, run with --report (its own server).
// Tauri: the spike in this folder (cargo build --release), opened on a server run here with
// the same headers the launcher sends. Start = spawn to the page reporting `window.kiln`
// ready; for Tauri the server is already up, for Electron it starts in the measured time.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync, lstatSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stage } from '../../src/desktop.ts';
import { electron } from '../../src/package.ts';
import { extractZip } from '../../src/zip.ts';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : undefined;
const tauriExe = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const temp = mkdtempSync(join(tmpdir(), 'kiln-measure-'));

// Box2D on its threads (needs cross-origin isolation), the same scene as tests/package.test.ts.
const SCENE = 'world gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\n' +
  Array.from({ length: 12 }, (_, i) => `entity crate${i}\n  pos ${4 + (i % 4) * 1.1} ${-2 - Math.floor(i / 4) * 1.5}\n  box 1 1\n  rigid\n`).join('');
const TICK = 300;

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const du = (p: string): number => {
  const s = lstatSync(p);
  if (s.isSymbolicLink()) return 0;
  return s.isDirectory() ? readdirSync(p).reduce((n, f) => n + du(join(p, f)), 0) : s.size;
};
const linuxX = process.platform === 'linux' && !process.env.DISPLAY;
const launch = (program: string, a: string[], env: NodeJS.ProcessEnv = {}) =>
  spawn(linuxX ? 'xvfb-run' : program, linuxX ? ['-a', program, ...a] : a, { stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, ...env } });

type Seen = Record<string, unknown> & { hash?: string; ms?: number };
const result: Record<string, unknown> = { platform: `${process.platform}-${process.arch}`, scene: 'box2d 12 crates', tick: TICK };

try {
  writeFileSync(join(temp, 'drop.kiln'), SCENE);
  const want = /hash=(\w+)/.exec(execFileSync(process.execPath, [here('../../src/cli.ts'), 'run', join(temp, 'drop.kiln'), '--ticks', String(TICK)], { encoding: 'utf8' }))![1];
  result.headless = want;

  // Electron.
  {
    const pkg = await electron(join(temp, 'drop.kiln'), join(temp, 'drop-electron.zip'));
    const dir = join(temp, 'electron');
    extractZip(pkg.out, dir);
    const top = join(dir, pkg.program.split('/')[0]);
    if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', top]);
    const runs: Seen[] = [];
    for (let i = 0; i < 3; i++) {
      const report = join(temp, `e${i}.json`);
      const a = ['--report', report, '--hash', String(TICK), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])];
      const t0 = performance.now();
      const child = launch(join(dir, pkg.program), a);
      // Timed to the report appearing (as Tauri's is timed to its report), not to the program's exit.
      let ms = 0;
      const poll = setInterval(() => { if (!ms && existsSync(report)) ms = Math.round(performance.now() - t0); }, 5);
      await new Promise((r) => child.on('exit', r));
      clearInterval(poll);
      const seen: Seen = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : { error: `no report, exit ${child.exitCode}` };
      seen.ms = ms || Math.round(performance.now() - t0);
      runs.push(seen);
    }
    result.electron = { version: runs[0].electron, zipBytes: statSync(pkg.out).size, unpackedBytes: du(top), startMs: runs.map((r) => r.ms), startMedianMs: median(runs.map((r) => r.ms!)), readyMs: runs.map((r) => r.readyMs), ...runs[runs.length - 1], sameHash: runs.every((r) => r.hash === want) };
  }

  // Tauri.
  if (tauriExe) {
    const dir = join(temp, 'game');
    const { files } = stage(join(temp, 'drop.kiln'), dir);
    const served = new Set([...files, 'kiln-desktop.json']);
    let got: ((s: Seen) => void) | undefined;
    const server = createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/__report') {
        let body = '';
        req.on('data', (d) => (body += d)).on('end', () => { res.end('ok'); got?.(JSON.parse(body)); });
        return;
      }
      const name = decodeURIComponent(new URL(req.url!, 'http://x').pathname).slice(1) || 'index.html';
      if (!served.has(name)) { res.writeHead(404).end(); return; }
      const ext = name.slice(name.lastIndexOf('.') + 1);
      const type = ({ html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm' } as Record<string, string>)[ext] ?? 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' });
      res.end(readFileSync(join(dir, name)));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
    const runs: Seen[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const child = launch(tauriExe, [], { KILN_URL: url, KILN_TICK: String(TICK), KILN_HIDDEN: '1' });
      const seen = await new Promise<Seen>((resolve) => {
        const timer = setTimeout(() => resolve({ error: 'no report in 90 s' }), 90_000);
        got = (s) => { clearTimeout(timer); resolve(s); };
        child.on('exit', (c) => { clearTimeout(timer); resolve({ error: `exited ${c} before reporting` }); });
      });
      seen.ms = Math.round(performance.now() - t0);
      got = undefined;
      child.removeAllListeners('exit');
      // The whole group: xvfb-run, its X server and the program it started.
      try { if (process.platform === 'win32') child.kill(); else process.kill(-child.pid!, 'SIGTERM'); } catch { /* gone */ }
      await new Promise((r) => setTimeout(r, 500));
      runs.push(seen);
    }
    server.close();
    result.tauri = { exeBytes: statSync(tauriExe).size, startMs: runs.map((r) => r.ms), startMedianMs: median(runs.map((r) => r.ms!)), readyMs: runs.map((r) => r.readyMs), ...runs[runs.length - 1], sameHash: runs.every((r) => r.hash === want) };
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

console.log(JSON.stringify(result, null, 2));
if (outFile) writeFileSync(outFile, JSON.stringify(result) + '\n');
