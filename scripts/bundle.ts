// Kiln for one OS as one zip, Node inside (src/bundle.ts), and the check of an unpacked one.
//
//   node scripts/bundle.ts --platform linux-x64 [--engine] --out kiln.zip
//   DIR/node/node scripts/bundle.ts --check DIR [--engine] [--runs 3]
//
// --check runs the unpacked bundle the way a player would, with no Node on PATH (it stops if
// one is found): the licences of what is inside, `kiln new`, `kiln solve` (the starter's input), `kiln test`, a starter template, the MCP server's answer to initialize, and with
// --engine `kiln look` (drawn by the bundle's Electron) against the headless hash. It imports
// nothing of Kiln, so the Kiln checked is the bundle's. Times are wall-clock ms, every run and
// the median, as one JSON line at the end.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const win = process.platform === 'win32';

if (flag('--check')) await check(resolve(flag('--check')!), args.includes('--engine'), Number(flag('--runs') ?? 3));
else if (flag('--platform') && flag('--out')) {
  const { bundle } = await import('../src/bundle.ts');
  const t = performance.now();
  const b = await bundle(flag('--platform')!, flag('--out')!, { engine: args.includes('--engine') });
  console.log(`ok bundle platform=${b.platform} engine=${b.engine} top=${b.top} files=${b.files} bytes=${b.bytes} unpacked=${b.unpacked} ms=${Math.round(performance.now() - t)}`);
} else {
  console.log('usage: node scripts/bundle.ts --platform P [--engine] --out FILE.zip | --check DIR [--engine] [--runs N]');
  process.exitCode = 2;
}

async function check(dir: string, engine: boolean, runs: number): Promise<void> {
  const fail = (why: string): never => { console.log(`E bundle check: ${why}`); process.exit(1); };
  // No other Node: `node` on PATH must not start.
  const other = spawnSync(win ? 'node.exe' : 'node', ['--version'], { encoding: 'utf8' });
  if (!other.error) fail(`a node is on PATH (${other.stdout.trim()}); the check runs without one`);
  if (process.execPath !== resolve(dir, 'node', win ? 'node.exe' : 'node')) fail(`run this with the bundle's own node, not ${process.execPath}`);
  const launcher = join(dir, win ? 'kiln.cmd' : 'kiln');
  if (!existsSync(launcher)) fail(`no ${launcher}`);
  // A public download carries the notices of everything in it: each file, and names it must hold.
  const notices: [string, string[]][] = [
    ['lib/LICENSE-MIT', ['Permission is hereby granted']], ['lib/LICENSE-APACHE', ['Apache License']], ['lib/THIRD-PARTY.md', ['Box2D', 'Box3D', 'Emscripten', 'Node.js', 'Electron']],
    ['node/LICENSE', ['Node.js is licensed', 'OpenSSL', 'V8']],
    ['lib/backends/box2d/LICENSE', ['Erin Catto', 'Alexey Tourbin', 'Jackson L. Allan']],
    ['lib/backends/box3d/LICENSE', ['Erin Catto', 'Alexey Tourbin', 'Jackson L. Allan', 'Nicolas De Carli', 'Emscripten authors', 'Rich Felker']],
    ...(engine ? [['engine/LICENSE', ['Electron contributors']], ['engine/LICENSES.chromium.html', ['Chromium', 'FFmpeg']]] as [string, string[]][] : []),
  ];
  for (const [f, names] of notices) {
    const text = existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : fail(`no licence file ${f}`);
    for (const n of names) if (!text.toLowerCase().includes(n.toLowerCase())) fail(`${f} does not name '${n}'`);
  }
  console.log(`ok licences ${notices.map(([f]) => f).join(' ')}`);
  const work = mkdtempSync(join(tmpdir(), 'kiln-bundlecheck-'));
  // The launcher is what a player runs. A .cmd starts only through cmd.exe.
  const kiln = (...a: string[]): { out: string; code: number; ms: number } => {
    const t = performance.now();
    const r = win ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${launcher}" ${a.map((x) => `"${x}"`).join(' ')}"`], { cwd: work, encoding: 'utf8', windowsVerbatimArguments: true, timeout: 300000 })
      : spawnSync(launcher, a, { cwd: work, encoding: 'utf8', timeout: 300000 });
    return { out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`, code: r.status ?? -1, ms: Math.round(performance.now() - t) };
  };
  const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const result: Record<string, unknown> = { platform: `${process.platform}-${process.arch}`, node: process.version, engine };
  try {
    const made = kiln('new', 'game');
    console.log(made.out.trim());
    if (made.code !== 0) fail('kiln new failed');
    const mcp = JSON.parse(readFileSync(join(work, 'game', '.mcp.json'), 'utf8')).mcpServers.kiln;
    if (mcp.command !== process.execPath.replace(/\\/g, '/')) fail(`.mcp.json starts '${mcp.command}', not this bundle's node`);
    // The starter's expects need a player: solve writes its input, which test then plays.
    const solved = kiln('solve', join('game', 'game.kiln'), '--out', join('game', 'game.input'));
    console.log(solved.out.trim().split('\n').slice(-2).join('\n'));
    if (solved.code !== 0) fail(`kiln solve failed:\n${solved.out}`);
    result.solveMs = solved.ms;
    const tests: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t = kiln('test', 'game');
      if (i === 0) console.log(t.out.trim().split('\n').slice(-3).join('\n'));
      if (t.code !== 0) fail(`kiln test failed:\n${t.out}`);
      tests.push(t.ms);
    }
    result.test = { runs: tests, median: median(tests) };
    // A starter template (templates/ in the bundle) plays as it comes.
    const from = kiln('new', 'game2', '--from', 'platformer');
    const played = from.code === 0 ? kiln('test', 'game2') : from;
    console.log(played.out.trim().split('\n').slice(-1)[0]);
    if (played.code !== 0) fail(`kiln new --from platformer, then test:\n${played.out}`);
    // The MCP server as .mcp.json starts it: the time to its answer to initialize.
    const inits: number[] = [];
    for (let i = 0; i < runs; i++) inits.push(await initialize(mcp.command, mcp.args, join(work, 'game')));
    result.mcpInitialize = { runs: inits, median: median(inits) };
    if (engine) {
      const scene = join(dir, 'lib', 'examples', 'arena3d.kiln'), ticks = '120';
      const head = kiln('run', scene, '--ticks', ticks);
      const want = /hash=(\w+)/.exec(head.out)?.[1];
      if (!want) fail(`kiln run gave no hash:\n${head.out}`);
      const looks: number[] = [];
      for (let i = 0; i < runs; i++) {
        const l = kiln('look', scene, '--tick', ticks, '--out', join(work, `look${i}.png`));
        if (i === 0) console.log(l.out.trim());
        const got = /hash=(\w+)/.exec(l.out)?.[1];
        if (l.code !== 0 || got !== want) fail(`kiln look: hash ${got}, headless ${want}:\n${l.out}`);
        looks.push(l.ms);
      }
      result.look = { scene: 'arena3d', tick: +ticks, hash: want, renderer: /renderer=(\w+)/.exec(kiln('look', scene, '--tick', '0').out)?.[1], runs: looks, median: median(looks) };
    }
  } finally { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  console.log(`ok bundle check ${JSON.stringify(result)}`);
}

/** Start the MCP server, send initialize, and return the ms until its answer. */
function initialize(command: string, argv: string[], cwd: string): Promise<number> {
  return new Promise((ok, fail) => {
    const t = performance.now();
    const child = spawn(command, argv, { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    const timer = setTimeout(() => { child.kill(); fail(new Error(`no answer to initialize in 60 s: ${out}`)); }, 60000);
    child.stdout.on('data', (d) => {
      out += d;
      const line = out.split('\n').find((l) => l.includes('"id":1'));
      if (!line) return;
      clearTimeout(timer);
      const ms = Math.round(performance.now() - t);
      const reply = JSON.parse(line);
      child.kill();
      if (!reply.result?.serverInfo) fail(new Error(`initialize answered ${line}`));
      else ok(ms);
    });
    child.on('error', (e) => { clearTimeout(timer); fail(e); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bundlecheck', version: '1' } } }) + '\n');
  });
}
