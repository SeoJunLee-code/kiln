// The one-line start as a stranger meets it: `npx kiln-engine new mygame`, before the package is
// on npm, from the tgz `npm pack` makes.
//
//   node scripts/npxcheck.ts [--tgz FILE] [--runs 3]
//
// Packs this checkout (or takes --tgz), then works only in fresh temporary folders with a fresh
// npm cache: `npx --yes ./kiln-engine-*.tgz new mygame` (the first run installs; its time is
// the cold start), the same in a second folder (warm), then in the made game `solve`, `test`, a
// starter template, and the MCP server started exactly as the written .mcp.json says, answering
// initialize. Nothing it runs is from the checkout: the paths the game is given are checked to
// be the installed package's. Sizes come from `npm pack --json`. Nothing is published.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const runs = Number(flag('--runs') ?? 3);
const win = process.platform === 'win32';
// No trailing separator: on Windows a quoted 'D:\kiln\' would end in an escaped quote.
const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const fail = (why: string): never => { console.log(`E npx check: ${why}`); process.exit(1); };
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const slash = (p: string): string => p.replace(/\\/g, '/');

const top = mkdtempSync(join(tmpdir(), 'kiln-npxcheck-'));
// A fresh npm cache: the first npx run downloads nothing (the tgz is local) but installs.
const env = { ...process.env, npm_config_cache: join(top, 'npm-cache'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };

/** npm or npx, the way a shell runs it (on Windows they are .cmd files, started through cmd.exe). */
function npm(tool: 'npm' | 'npx', a: string[], cwd: string): { out: string; code: number; ms: number } {
  const t = performance.now();
  const r = win ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${tool}.cmd ${a.map((x) => `"${x}"`).join(' ')}"`], { cwd, env, encoding: 'utf8', windowsVerbatimArguments: true, timeout: 600000 })
    : spawnSync(tool, a, { cwd, env, encoding: 'utf8', timeout: 600000 });
  return { out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`, code: r.status ?? -1, ms: Math.round(performance.now() - t) };
}

const result: Record<string, unknown> = { platform: `${process.platform}-${process.arch}`, node: process.version, npm: npm('npm', ['--version'], top).out.trim() };
try {
  // The package: packed here (into its own folder) unless one is given.
  const packs = join(top, 'pack');
  mkdirSync(packs);
  let tgz = flag('--tgz') ? resolve(flag('--tgz')!) : '';
  if (!tgz) {
    const p = npm('npm', ['pack', ROOT, '--json', '--pack-destination', packs], packs);
    if (p.code !== 0) fail(`npm pack failed:\n${p.out}`);
    const info = JSON.parse(p.out.slice(p.out.indexOf('[')))[0];
    tgz = join(packs, info.filename);
    result.tgz = { file: info.filename, bytes: info.size, unpackedBytes: info.unpackedSize, files: info.entryCount };
    const listed = (info.files as { path: string }[]).map((f) => f.path).sort();
    const { kilnFiles } = await import('../src/bundle.ts');
    const want = kilnFiles();
    // npm adds every README and licence at the top whatever `files` says (README.ko.md).
    const extra = listed.filter((f) => !want.includes(f) && !/^(README|LICEN[CS]E|COPYING|NOTICE)[^/]*$/i.test(f)), missing = want.filter((f) => !listed.includes(f));
    if (extra.length || missing.length) fail(`the package's files are not the bundle's (src/bundle.ts KILN_FILES): extra ${extra.join(' ')} missing ${missing.join(' ')}`);
  }
  console.log(`package ${JSON.stringify(result.tgz ?? tgz)}`);

  // Each run in its own empty folder, the tgz beside it, as `npx --yes ./kiln-engine-*.tgz`.
  const folder = (name: string): string => { const d = join(top, name); mkdirSync(d); copyFileSync(tgz, join(d, basename(tgz))); return d; };
  const npx = (cwd: string, ...a: string[]) => npm('npx', ['--yes', `./${basename(tgz)}`, ...a], cwd);
  const cold = folder('first'), made = npx(cold, 'new', 'mygame');
  console.log(made.out.trim());
  if (made.code !== 0) fail(`npx ... new mygame failed:\n${made.out}`);
  const warm: number[] = [];
  for (let i = 0; i < runs; i++) {
    const w = npx(folder(`again${i}`), 'new', 'mygame');
    if (w.code !== 0) fail(`npx ... new (run ${i + 2}) failed:\n${w.out}`);
    warm.push(w.ms);
  }
  result.npxNew = { firstMs: made.ms, againMs: warm, againMedian: median(warm) };

  // What `new` wrote names the installed package, not this checkout.
  const game = join(cold, 'mygame');
  const mcp = JSON.parse(readFileSync(join(game, '.mcp.json'), 'utf8')).mcpServers.kiln;
  const agents = readFileSync(join(game, 'AGENTS.md'), 'utf8');
  const script = slash(mcp.args[0]);
  if (!/\/node_modules\/kiln-engine\/bin\/kiln\.js$/.test(script)) fail(`.mcp.json starts ${script}, not the installed package's bin/kiln.js`);
  if (script.startsWith(slash(ROOT))) fail(`.mcp.json names the checkout: ${script}`);
  if (!agents.includes(`${script} test .`) && !agents.includes(`${script} check game.kiln`)) fail(`AGENTS.md does not give the commands as ${script}`);
  result.mcpJson = { command: mcp.command, args: mcp.args.map(slash) };

  // The game, through npx: the starter's input (solve), then its expects (test).
  const solved = npx(cold, 'solve', join('mygame', 'game.kiln'), '--out', join('mygame', 'game.input'));
  console.log(solved.out.trim().split('\n').slice(-1)[0]);
  if (solved.code !== 0) fail(`solve failed:\n${solved.out}`);
  const tests: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = npx(cold, 'test', 'mygame');
    if (i === 0) console.log(t.out.trim().split('\n').slice(-1)[0]);
    if (t.code !== 0) fail(`test failed:\n${t.out}`);
    tests.push(t.ms);
  }
  result.npxTest = { runs: tests, median: median(tests) };
  const from = npx(cold, 'new', 'plat', '--from', 'platformer');
  const played = from.code === 0 ? npx(cold, 'test', 'plat') : from;
  console.log(played.out.trim().split('\n').slice(-1)[0]);
  if (played.code !== 0) fail(`new --from platformer, then test:\n${played.out}`);

  // The MCP server exactly as .mcp.json starts it.
  const inits: number[] = [];
  for (let i = 0; i < runs; i++) inits.push(await initialize(mcp.command, mcp.args, game, i === 0));
  result.mcpInitialize = { runs: inits, median: median(inits) };
} finally { rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
console.log(`ok npx check ${JSON.stringify(result)}`);

/** Start the MCP server, send initialize, and return the ms until its answer. With `call`, then
 * also `cmd=guide`, which the server runs in a worker thread (the hook must reach it too). */
function initialize(command: string, argv: string[], cwd: string, call = false): Promise<number> {
  return new Promise((ok, no) => {
    const t = performance.now();
    const child = spawn(command, argv, { cwd, stdio: ['pipe', 'pipe', 'inherit'], shell: false });
    let out = '', ms = 0;
    const timer = setTimeout(() => { child.kill(); no(new Error(`no answer to initialize in 60 s: ${out}`)); }, 60000);
    child.stdout.on('data', (d) => {
      out += d;
      const line = out.split('\n').find((l) => l.includes('"id":1'));
      if (!line || ms) {
        const called = out.split('\n').find((l) => l.includes('"id":2') && l.endsWith('}'));
        if (!called) return;
        clearTimeout(timer);
        child.kill();
        if (!/COMMANDS/.test(JSON.parse(called).result?.content?.[0]?.text ?? '')) no(new Error(`cmd=guide answered ${called.slice(0, 400)}`));
        else ok(ms);
        return;
      }
      ms = Math.round(performance.now() - t);
      const reply = JSON.parse(line);
      if (!reply.result?.serverInfo) { clearTimeout(timer); child.kill(); no(new Error(`initialize answered ${line}`)); return; }
      if (call) child.stdin.write(['{"jsonrpc":"2.0","method":"notifications/initialized"}', JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'guide' } } })].join('\n') + '\n');
      else { clearTimeout(timer); child.kill(); ok(ms); }
    });
    child.on('error', (e) => { clearTimeout(timer); no(e); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'npxcheck', version: '1' } } }) + '\n');
  });
}
