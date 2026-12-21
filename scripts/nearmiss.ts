// How many failed expects and solves of the recorded builds were small misses (src/nearmiss.ts):
// the build logs under proof/ttvg are played again, call by call, with today's engine.
//   node scripts/nearmiss.ts [LOG.jsonl ...] [--budget SECONDS] [--json]
//
// The logs hold every file the agent wrote (apply, Write, Edit), so each build is made again in a
// temporary folder and its apply, new, tune, test, solve and done calls are sent as they were
// recorded to `kiln mcp`. A series' builds follow one another in one folder. Nothing asks a model.
//   miss      a FAIL FILE:LINE line, or a solve that ended with a goal still open, in a recorded reply
//   rebuilt   the same call fails with the same line and expect (for a solve: the same open goal) today.
//             Others are not judged: the engine, or a file a shell command made, has changed since.
//   near      a rebuilt miss whose reply now carries a near: note
// Needs the rapier backend (npm ci --prefix backends/rapier): the S2 builds of protocol 1.3 use it. A solve gets
// at most --budget seconds (default 5, for a run of about a minute; the recorded ones ran up to 120).
// Calls of one build that repeat a miss count each time; `distinct` counts a build's expect once.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultLogs } from './failnext.ts';

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown };
type Call = { tool: string; input: Record<string, unknown>; reply: string };
export type Miss = { key: string; near: string };

const SENT = new Set(['apply', 'new', 'tune', 'test', 'solve', 'done']);
const text = (c: unknown): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b as Block).text ?? '').join('') : '';

function calls(log: string): { cwd: string; calls: Call[] } {
  const out: Call[] = [], open = new Map<string, Call>();
  let cwd = '';
  for (const raw of log.split('\n')) {
    let m: { cwd?: string; message?: { content?: unknown } };
    try { m = JSON.parse(raw); } catch { continue; }
    cwd ||= m.cwd ?? '';
    for (const b of Array.isArray(m.message?.content) ? m.message!.content as (Block & { text?: string })[] : []) {
      if (b.type === 'tool_use' && b.id) { const c = { tool: b.name ?? '', input: b.input ?? {}, reply: '' }; open.set(b.id, c); out.push(c); }
      else if (b.type === 'tool_result' && b.tool_use_id && open.has(b.tool_use_id)) open.get(b.tool_use_id)!.reply = text(b.content);
    }
  }
  return { cwd, calls: out };
}

/** The misses a reply tells of, each with its near: note ('' for none). */
export function misses(reply: string): Miss[] {
  const out: Miss[] = [], lines = reply.split('\n');
  for (const l of lines) {
    const m = /FAIL (?:\S*[\\/])?([^\s\\/]+:\d+) (.*?)(?: -- (.*))?$/.exec(l);
    if (m) out.push({ key: `${m[1]} ${m[2]}`, near: /(?:^|; )near: (.*)$/.exec(m[3] ?? '')?.[1] ?? '' });
    const s = /^fail .*(?:still open|and then fails): (.+?)(?: \(|;|$)/.exec(l);
    if (s) out.push({ key: `solve ${s[1]}`, near: lines.flatMap((x) => /^near: .*? -- (.*)$/.exec(x)?.[1] ?? [])[0] ?? '' });
  }
  return out;
}

/** `kiln mcp` in a folder: one call at a time, as an agent makes them. */
function server(cwd: string): { ask: (args: unknown) => Promise<string>; end: () => void } {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'mcp'], { cwd, stdio: ['pipe', 'pipe', 'ignore'] });
  const wait = new Map<number, (s: string) => void>();
  let buf = '', n = 0;
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); wait.get(m.id)?.(m.result ? text(m.result.content) : ''); wait.delete(m.id); }
  });
  child.on('exit', () => { for (const f of wait.values()) f(''); wait.clear(); });
  return {
    ask: (args) => new Promise((res) => { wait.set(++n, res); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method: 'tools/call', params: { name: 'kiln', arguments: args } }) + '\n'); }),
    end: () => { child.kill(); },
  };
}

export type Judged = { log: string; key: string; rebuilt: boolean; near: string };

async function series(logs: string[], budget: number): Promise<Judged[]> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-near-')), out: Judged[] = [];
  mkdirSync(join(dir, 'game'));
  for (const log of logs) {
    const { cwd, calls: all } = calls(readFileSync(log, 'utf8')), s = server(dir);
    // The recorded folder, wherever a call names it, is this one; nothing is written outside it.
    const here = (v: unknown): any => JSON.parse(cwd ? JSON.stringify(v).split(JSON.stringify(cwd).slice(1, -1)).join(JSON.stringify(dir).slice(1, -1)) : JSON.stringify(v));
    const inside = (f: unknown): string | null => { const p = resolve(dir, String(f ?? '')); return p.startsWith(dir) ? p : null; };
    for (const c of all) {
      const a = here(c.input);
      if (c.tool === 'Write') { const f = inside(a.file_path); if (f) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, String(a.content ?? '')); } continue; }
      if (c.tool === 'Edit') {
        const f = inside(a.file_path);
        if (f && existsSync(f)) { const t = readFileSync(f, 'utf8'); writeFileSync(f, a.replace_all ? t.split(a.old_string).join(a.new_string) : t.replace(a.old_string, () => a.new_string)); }
        continue;
      }
      if (c.tool !== 'mcp__kiln__kiln' || !SENT.has(String(a.cmd))) continue;
      if ([a.file, a.out, a.input_file].some((f) => f !== undefined && !inside(f))) continue;
      const was = misses(c.reply);
      const reply = await s.ask(a.cmd === 'solve' || a.solve ? { ...a, budget: Math.min(Number(a.budget ?? 45), budget) } : a), now = misses(reply);
      if (/E K130 .*could not be loaded/.test(reply)) throw new Error(`${log}: ${/E K130 .*/.exec(reply)![0]}`);
      for (const m of was) { const same = now.find((x) => x.key === m.key); out.push({ log, key: m.key, rebuilt: !!same, near: same?.near ?? '' }); }
    }
    s.end();
  }
  rmSync(dir, { recursive: true, force: true });
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2), b = args.indexOf('--budget'), budget = b < 0 ? 5 : Number(args[b + 1]);
  const logs = args.filter((a, i) => !a.startsWith('--') && (b < 0 || i !== b + 1)), used = logs.length ? logs : defaultLogs();
  const by = new Map<string, string[]>();
  for (const l of used) by.set(dirname(l), [...(by.get(dirname(l)) ?? []), l]);
  // Series are apart from one another: as many at a time as there are cores, told in the order of the logs.
  const groups = [...by.values()], told: Judged[][] = groups.map(() => []);
  let next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => { for (let i; (i = next++) < groups.length;) told[i] = await series(groups[i], budget); }));
  const all = told.flat();
  const re = all.filter((m) => m.rebuilt), near = re.filter((m) => m.near), once = (ms: Judged[]): number => new Set(ms.map((m) => `${m.log} ${m.key}`)).size;
  if (args.includes('--json')) console.log(JSON.stringify({ builds: used.length, misses: all }, null, 1));
  else {
    for (const m of all) console.log(`${m.log.replace('proof/ttvg/', '')} ${m.key}: ${!m.rebuilt ? 'not rebuilt' : m.near ? `near: ${m.near}` : 'far'}`);
    console.log(`builds=${used.length} with a miss=${new Set(all.map((m) => m.log)).size} misses=${all.length} rebuilt=${re.length} near=${near.length}; distinct: misses=${once(all)} rebuilt=${once(re)} near=${once(near)}`);
  }
}
