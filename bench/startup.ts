// How long a kiln command takes from its start to its end, and the MCP server's first answers, with and without Node's
// compile cache (src/cli.ts). Two Kilns can be held against each other, run in turn.
//   node bench/startup.ts [--runs 7] [LABEL=PATH/cli.ts|kiln.js ...]        default: this checkout's src/cli.ts
// "first" is the first start with an empty cache (its folder is new for each Kiln); the others are middle values. "off" is NODE_DISABLE_COMPILE_CACHE=1.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2), at = argv.indexOf('--runs'), runs = at < 0 ? 7 : Number(argv.splice(at, 2)[1]), root = fileURLToPath(new URL('../', import.meta.url));
const kilns = (argv.length ? argv : [`this=${join(root, 'src/cli.ts')}`]).map((a) => { const i = a.indexOf('='); return { name: a.slice(0, i), cli: a.slice(i + 1), dir: mkdtempSync(join(tmpdir(), 'kiln-startup-')) }; });
const mid = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1], scene = join(root, 'examples/patrol.kiln');
const env = (dir: string, off: boolean): NodeJS.ProcessEnv => { const { NODE_COMPILE_CACHE: _, ...e } = process.env; return { ...e, TMPDIR: dir, TEMP: dir, TMP: dir, ...off && { NODE_DISABLE_COMPILE_CACHE: '1' } }; };
type Times = Record<string, number>;
const COMMANDS: [string, string[]][] = [['guide', ['guide']], ['check', ['check', scene]], ['run', ['run', scene]], ['test', ['test', scene, '--input', scene.replace('.kiln', '.input')]]];
const said = new Map<string, string>();
const one = (cli: string, name: string, args: string[], e: NodeJS.ProcessEnv): number => {
  const t = performance.now(), r = spawnSync(process.execPath, [cli, ...args], { env: e, encoding: 'utf8' }), ms = performance.now() - t, out = `${r.status}\n${r.stdout}\n${r.stderr}`;
  // The same words whatever the cache does.
  if (r.status !== 0 || (said.get(name) ?? out) !== out) throw new Error(`${name}: ${out}\nbefore: ${said.get(name)}`);
  said.set(name, out);
  return ms;
};
/** The server from its start to its answer to initialize, then to two calls, each in a thread of its own. */
async function mcp(cli: string, e: NodeJS.ProcessEnv): Promise<Times> {
  const p = spawn(process.execPath, [cli, 'mcp'], { env: e, stdio: ['pipe', 'pipe', 'inherit'] }), lines = createInterface({ input: p.stdout })[Symbol.asyncIterator](), t: Times = {};
  let from = performance.now(), id = 0;
  const ask = async (name: string, method: string, params: object): Promise<void> => { p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`); await lines.next(); t[name] = performance.now() - from; from = performance.now(); };
  await ask('mcp start', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'startup', version: '0' } });
  for (const n of ['mcp 1st call', 'mcp 2nd call']) await ask(n, 'tools/call', { name: 'kiln', arguments: { cmd: 'run', file: scene } });
  await new Promise((ok) => { p.once('exit', ok); p.stdin.end(); });
  return t;
}
const all = async (cli: string, e: NodeJS.ProcessEnv): Promise<Times> => ({ ...Object.fromEntries(COMMANDS.map(([n, a]) => [n, one(cli, n, a, e)])), ...await mcp(cli, e) });
const size = (d: string): number => readdirSync(d, { recursive: true, encoding: 'utf8' }).reduce((n, f) => { const s = statSync(join(d, f)); return n + (s.isFile() ? s.size : 0); }, 0);

const got = kilns.map((k) => ({ ...k, first: one(k.cli, 'check', COMMANDS[1][1], env(k.dir, false)), on: [] as Times[], off: [] as Times[] }));
for (let r = 0; r <= runs; r++) for (const g of got) for (const off of [false, true]) { const t = await all(g.cli, env(g.dir, off)); if (r) g[off ? 'off' : 'on'].push(t); }
console.log(`${process.platform}-${process.arch}, Node ${process.version}, ms, middle of ${runs}\n| | first check, empty cache | ${Object.keys(got[0].on[0]).join(' | ')} | cache |\n|---|${'---:|'.repeat(Object.keys(got[0].on[0]).length + 2)}`);
for (const g of got) for (const k of ['on', 'off'] as const) console.log(`| ${g.name}, ${k} | ${k === 'on' ? Math.round(g.first) : ''} | ${Object.keys(g[k][0]).map((n) => Math.round(mid(g[k].map((t) => t[n])))).join(' | ')} | ${k === 'on' ? `${(size(g.dir) / 1e6).toFixed(1)} MB` : ''} |`);
for (const g of got) rmSync(g.dir, { recursive: true, force: true });
