// One agent, from its start to its last answer. The log is on the disk line by line, so that a machine that dies leaves what was spent. What an
// agent leaves running behind it (a web server, a game in a window) keeps Claude Code open for up to ten minutes and more; that is nobody's
// time: the run lasts until the last answer, after which nothing more was said, and then all it started is ended.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, readdirSync, readFileSync } from 'node:fs';
import { logVoid } from '../../scripts/answers.ts';
import { keptLine, runPrice } from '../../scripts/ttvg.ts';

/** How long an agent that has answered may still be called back by a command it left running: its own tests, say. Then it is over. */
export const LINGER = 180;
export interface Said { /** Until the last answer. */ seconds: number; /** Until its process was gone. */ wall: number; usd: number; turns: number; failures: number; priced: 'result' | 'usage'; reply: string; /** Stopped before it had answered. */ cut: boolean; /** The provider or the program failed, not the agent: nothing to count against a way. */ broke?: string; lingered: boolean }

/** Seconds from the first line of a log to an answer, the first or the `last`: a run that waits after it for a command left behind does not get longer. */
export function answered(log: string, last = false): number | undefined {
  let first: number | undefined, now: number | undefined, out: number | undefined;
  for (const l of log.split('\n')) {
    const at = /"timestamp":"([^"]+)"/.exec(l)?.[1];
    if (at && !Number.isNaN(Date.parse(at))) { now = Date.parse(at); first ??= now; }
    if (/"type":"result"/.test(l) && first !== undefined) { out = Math.round((now! - first) / 1000); if (!last) return out; }
  }
  return out;
}

/** End every process that has this run's name in its environment, whatever became of its parents: how many there were. It returns once they are
 * gone, two seconds at most: a killed process is there a while longer on a busy machine, and one it was just starting is seen the next time round. */
export function endAll(name: string): number {
  if (process.platform !== 'linux') return 0;
  const ended = new Set<string>(), nap = new Int32Array(new SharedArrayBuffer(4));
  for (const until = Date.now() + 2000; ;) {
    let there = 0;
    for (const p of readdirSync('/proc')) {
      if (!/^\d+$/.test(p) || Number(p) === process.pid) continue;
      try { if (readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`VERSUS3_RUN=${name}`)) { there++; ended.add(p); process.kill(Number(p), 'SIGKILL'); } } catch { /* gone, or not ours */ }
    }
    if (!there || Date.now() > until) return ended.size;
    Atomics.wait(nap, 0, 0, 10);
  }
}

/** What a log on the disk says was spent, also of a run that never ended. */
export const spentIn = (log: string): number => (existsSync(log) ? runPrice(readFileSync(log, 'utf8')).usd : 0);

/** A log line's own type; the keys come in any order. */
function kindOf(l: string): string | undefined { if (!/"type":"(result|assistant)"/.test(l)) return undefined; try { return (JSON.parse(l) as { type?: string }).type; } catch { return undefined; } }

export async function runAgent(o: { claude: string; args: string[]; cwd: string; log: string; seconds: number; env: NodeJS.ProcessEnv; name: string; linger?: number }): Promise<Said> {
  const began = Date.now(), out = createWriteStream(o.log), env = { ...o.env, VERSUS3_RUN: o.name };
  let cut = false, lingered = false, over: ReturnType<typeof setTimeout> | undefined, spoken = false, part = '';
  const child = spawn(o.claude, o.args, { cwd: o.cwd, stdio: ['ignore', 'pipe', 'pipe'], env });
  const line = (l: string): void => {
    if (keptLine(l)) out.write(`${l}\n`);
    if (kindOf(l) === 'result') { spoken = true; clearTimeout(over); over = setTimeout(() => { lingered = true; child.kill('SIGTERM'); }, (o.linger ?? LINGER) * 1000); } else if (over && kindOf(l) === 'assistant') { clearTimeout(over); over = undefined; spoken = false; }
  };
  child.stdout.on('data', (d: Buffer) => { const all = (part + d.toString('utf8')).split('\n'); part = all.pop()!; all.forEach(line); });
  child.stderr.on('data', (d: Buffer) => { out.write(d); });
  const cap = setTimeout(() => { cut = !spoken; child.kill('SIGTERM'); }, o.seconds * 1000);
  // Its own end, not that of its pipes: a command left behind holds them open.
  const why = await new Promise<string | undefined>((ok) => { child.on('error', (e) => ok(e.message)); child.on('exit', () => setTimeout(() => ok(undefined), 200)); const late = setInterval(() => { if (child.killed && child.exitCode === null && child.signalCode === null && Date.now() - began > (o.seconds + 20) * 1000) child.kill('SIGKILL'); }, 5000); child.on('exit', () => clearInterval(late)); child.on('error', () => clearInterval(late)); });
  clearTimeout(cap); clearTimeout(over);
  if (part) line(part);
  endAll(o.name);
  await new Promise<void>((ok) => out.end(() => ok()));
  const wall = Math.round((Date.now() - began) / 1000), text = readFileSync(o.log, 'utf8'), { usd, turns, priced, c } = runPrice(text), end = logVoid(text, cut), deaf = /"mcp_servers":(\[[^\]]*\])/.exec(text)?.[1], server = deaf && /"name":"([^"]*)","status":"failed"/.exec(deaf)?.[1];
  let reply = '';
  for (const l of text.split('\n')) if (l.includes('"type":"result"')) try { const j = JSON.parse(l) as { type: string; result?: unknown }; if (j.type === 'result' && typeof j.result === 'string') reply = j.result; } catch { /* half a line */ }
  return { seconds: answered(text, true) ?? wall, wall, usd, turns, failures: c.failures, priced, reply, cut, lingered, ...(why || server || end === 'error' || end === 'limit' ? { broke: why ?? (server ? `its tool server '${server}' did not start` : undefined) ?? `${end}: ${(reply || text.trim().split('\n').at(-1) || '').slice(0, 300)}` } : {}) };
}

/** A screen for a run that needs one, on a machine without: its name, and how to take it away. */
export async function screen(): Promise<{ display: string; close: () => void }> {
  for (let n = 90; n < 190; n++) {
    if (existsSync(`/tmp/.X${n}-lock`) || existsSync(`/tmp/.X11-unix/X${n}`)) continue;
    const x = spawn('Xvfb', [`:${n}`, '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
    for (let i = 0; i < 100 && x.exitCode === null; i++) { if (existsSync(`/tmp/.X11-unix/X${n}`)) return { display: `:${n}`, close: () => { x.kill(); } }; await new Promise((ok) => setTimeout(ok, 50)); }
    x.kill();
  }
  throw new Error('no Xvfb: apt-get install xvfb');
}
/** What a run needs of this machine besides .deps, asked for before any money is spent. */
export function missing(): string[] {
  const has = (c: string, a: string[]): boolean => spawnSync(c, a, { timeout: 20000 }).status === 0;
  const out: string[] = [];
  if (!has('sh', ['-c', 'command -v Xvfb'])) out.push('Xvfb (apt-get install xvfb)');
  // Claude Code runs the agent's commands in it, so that they do not get the key: without it every one is refused.
  if (!has('sh', ['-c', 'command -v socat'])) out.push('socat (apt-get install socat)');
  if (!has('bwrap', ['--ro-bind', '/', '/', '--proc', '/proc', '--dev', '/dev', '--unshare-pid', 'true'])) out.push('a bubblewrap that works (apt-get install bubblewrap; sysctl -w kernel.apparmor_restrict_unprivileged_userns=0)');
  return out;
}
