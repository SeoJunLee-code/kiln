// How much an agent reads back from the engine over one working session, replayed without an
// agent: the MCP server is started for real and sent a fixed list of calls shaped like the ones
// in the recorded runs (proof/compare/BASELINE.md, REMEASURE.md, PRETEST-RESULT.ko.md): read the
// guide, write a scene with a mistake, fix it, solve, save the input, test again without a
// change, look several times, try three changes that do not fix a failing expect, ask solve the
// same thing twice. It counts the characters of every answer, the pictures and their size, and
// the time. Run it against two engines to compare them:
//   node bench/mcpsession.ts [ENGINE_DIR ...] [--json]
// ENGINE_DIR defaults to this repository. An engine without a command answers it with an error
// line, which is counted like any other answer; the "common" total leaves those calls out.
// This measures what the engine sends back. It does not measure what an agent pays: whether an
// agent makes these calls, or fewer turns because of them, takes real agent runs.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(fileURLToPath(new URL('..', import.meta.url)));

type Call = { say: string; args: Record<string, unknown>; fresh?: boolean };

/** The calls, given the game folder. `fresh` marks calls an older engine does not have. */
export function script(dir: string, maze: string): Call[] {
  const f = (name: string): string => join(dir, name);
  const broken = maze.replace('  solid\nentity right', '  sollid\nentity right');
  const closed = maze.replace('entity inner\n  pos 4 1\n  box 1 3', 'entity inner\n  pos 4 1\n  box 1 5');
  return [
    { say: 'guide', args: { cmd: 'guide' } },
    { say: 'guide topic', args: { cmd: 'guide', topic: 'levels' } },
    { say: 'apply a scene with a typo', args: { cmd: 'apply', file: dir, files: [{ path: 'maze.kiln', content: broken }] } },
    { say: 'apply the fix (no input yet)', args: { cmd: 'apply', file: dir, edits: [{ path: 'maze.kiln', old: 'sollid', new: 'solid' }] } },
    { say: 'solve', args: { cmd: 'solve', file: f('maze.kiln') } },
    { say: 'solve again, nothing changed', args: { cmd: 'solve', file: f('maze.kiln') } },
    { say: 'apply the input', args: { cmd: 'apply', file: dir, files: [{ path: 'maze.input', content: readFileSync(join(HERE, 'examples', 'maze.input'), 'utf8') }] } },
    { say: 'test the scene', args: { cmd: 'test', file: f('maze.kiln'), input_file: f('maze.input') } },
    { say: 'test again, nothing changed', args: { cmd: 'test', file: f('maze.kiln'), input_file: f('maze.input') } },
    { say: 'check the folder', args: { cmd: 'check', file: dir } },
    { say: 'look at the start', args: { cmd: 'look', file: f('maze.kiln'), input_file: f('maze.input'), ticks: 0 } },
    { say: 'look later', args: { cmd: 'look', file: f('maze.kiln'), input_file: f('maze.input'), ticks: 120 } },
    { say: 'look again, same tick', args: { cmd: 'look', file: f('maze.kiln'), input_file: f('maze.input'), ticks: 120 } },
    { say: 'close the way (expects fail)', args: { cmd: 'apply', file: dir, files: [{ path: 'maze.kiln', content: closed }] } },
    { say: 'a change that does not help 1', args: { cmd: 'apply', file: dir, edits: [{ path: 'maze.kiln', old: 'ctrl 4', new: 'ctrl 5' }] } },
    { say: 'a change that does not help 2', args: { cmd: 'apply', file: dir, edits: [{ path: 'maze.kiln', old: 'ctrl 5', new: 'ctrl 6' }] } },
    { say: 'solve the closed level', args: { cmd: 'solve', file: f('maze.kiln'), budget: 5 } },
    { say: 'solve it again, nothing changed', args: { cmd: 'solve', file: f('maze.kiln'), budget: 5 } },
    { say: 'open it again', args: { cmd: 'apply', file: dir, files: [{ path: 'maze.kiln', content: maze }] } },
    { say: 'done', args: { cmd: 'done', file: dir }, fresh: true },
    { say: 'map', args: { cmd: 'map', file: dir }, fresh: true },
  ];
}

/** Width and height from a PNG's header. */
const pngSize = (b64: string): [number, number] => { const b = Buffer.from(b64.slice(0, 64), 'base64'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

export interface Row { say: string; chars: number; images: number; imageTokens: number; ms: number; fresh: boolean; failed: boolean }

/** Replay the calls against one engine; each call waits for the one before. */
export async function replay(engine: string): Promise<Row[]> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mcpsession-'));
  const maze = readFileSync(join(HERE, 'examples', 'maze.kiln'), 'utf8');
  writeFileSync(join(dir, 'maze.kiln'), maze);
  const child = spawn(process.execPath, [join(engine, 'src', 'cli.ts'), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (m: { result?: { content: { type: string; text?: string; data?: string }[]; isError?: boolean } }) => void>();
  let buf = '', id = 0;
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); waiting.get(m.id)?.(m); }
  });
  const rpc = (method: string, params: unknown): Promise<any> => new Promise((ok) => { waiting.set(++id, ok); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '0' } });
  const rows: Row[] = [];
  try {
    for (const c of script(dir, maze)) {
      const t = performance.now();
      const m = await rpc('tools/call', { name: 'kiln', arguments: c.args });
      const ms = performance.now() - t;
      const content = m.result?.content ?? [];
      const text = content.filter((x: { type: string }) => x.type === 'text').map((x: { text?: string }) => x.text ?? '').join('');
      const images = content.filter((x: { type: string }) => x.type === 'image');
      const imageTokens = images.reduce((n: number, x: { data?: string }) => { const [w, h] = pngSize(x.data ?? ''); return n + Math.round((w * h) / 750); }, 0);
      rows.push({ say: c.say, chars: text.length, images: images.length, imageTokens, ms: Math.round(ms), fresh: !!c.fresh, failed: /^E K003 unknown command/.test(text) });
      if (process.env.KILN_BENCH_SHOW) process.stderr.write(`--- ${c.say}\n${text}`);
    }
  } finally { child.kill(); }
  return rows;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const engines = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const all: Record<string, Row[]> = {};
  for (const e of engines.length ? engines : [HERE]) all[e] = await replay(resolve(e));
  if (process.argv.includes('--json')) { console.log(JSON.stringify(all, null, 2)); process.exit(0); }
  const names = Object.keys(all);
  console.log(['call', ...names.map((n, i) => `engine ${i + 1}: chars / image tokens / ms`)].join(' | '));
  const rows = all[names[0]];
  rows.forEach((r, i) => console.log([r.say, ...names.map((n) => { const x = all[n][i]; return `${x.chars} / ${x.imageTokens} / ${x.ms}${x.failed ? ' (no such command)' : ''}`; })].join(' | ')));
  for (const n of names) {
    const common = all[n].filter((r) => !r.fresh);
    const sum = (k: 'chars' | 'imageTokens' | 'ms', list: Row[]): number => list.reduce((s, r) => s + r[k], 0);
    console.log(`${n}: common calls ${common.length}: ${sum('chars', common)} chars (about ${Math.round(sum('chars', common) / 4)} tokens at 4 a token), ${sum('imageTokens', common)} image tokens, ${sum('ms', common)} ms; with the new calls ${sum('chars', all[n])} chars`);
  }
}
