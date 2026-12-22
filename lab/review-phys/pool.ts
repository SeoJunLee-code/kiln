// Child processes, at most `many` at once. Timing uses one at a time; the quality ruler does not read a clock.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function child(file: string, args: string[], env: Record<string, string> = {}, limitS = 600): Promise<any> {
  return new Promise((done) => {
    const p = spawn(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), ...args], { env: { ...process.env, REVIEW_SPAWNED: String(performance.timeOrigin + performance.now()), ...env } });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => p.kill('SIGKILL'), limitS * 1000);
    p.on('close', (status, signal) => {
      clearTimeout(timer);
      const line = out.trim().split('\n').pop()!;
      if (status === 0 && line.startsWith('{')) done(JSON.parse(line));
      else done({ ok: false, args, status, signal, err: err.slice(-800) });
    });
  });
}
export async function pool<T>(jobs: (() => Promise<T>)[], many: number): Promise<T[]> {
  const out: T[] = []; let next = 0;
  await Promise.all(Array.from({ length: many }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}
