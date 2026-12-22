// The npm package (scripts/npmpack.ts): the engine stripped of its types beside its source, in a folder under node_modules,
// where Node strips none itself. What it says and makes is what the checkout does.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepared, stage, twice } from '../scripts/npmpack.ts';
import { kilnFiles } from '../src/bundle.ts';
import { findChrome } from '../src/chrome.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
let top: string, kiln: string, game: string, files: string[];
before(() => {
  // A space and a letter outside ASCII, as a user's folder may have.
  top = mkdtempSync(join(tmpdir(), 'kiln pack é-'));
  kiln = join(top, 'node_modules', 'kiln-engine'); game = join(top, 'game');
  mkdirSync(kiln, { recursive: true });
  files = stage(kiln);
  cpSync(join(ROOT, 'templates/platformer'), game, { recursive: true });
});
after(() => rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

/** What a command says, from the package or the checkout: exit code and text, with each Kiln's own folder, its times and ports taken out. */
const say = (which: 'package' | 'checkout', args: string[]): string => {
  const cli = which === 'package' ? join(kiln, 'bin/kiln.js') : join(ROOT, 'src/cli.ts');
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: top, encoding: 'utf8', timeout: 120000 }), own = which === 'package' ? kiln : ROOT.replace(/[\\/]$/, '');
  return `${r.status}\n${r.stdout}${r.stderr}`.replaceAll('\\', '/').replaceAll(own.replaceAll('\\', '/'), 'KILN').replace(/\b\d+(\.\d+)?( ?ms| s)\b/g, 'TIME');
};
const same = (...args: string[]): string => { const p = say('package', args); assert.equal(p, say('checkout', args), args.join(' ')); return p; };

test('npm package: every engine file has its .js, each character where it was, and the checkout has none', () => {
  const ts = twice(files);
  assert.ok(ts.length > 100);
  assert.deepEqual(kilnFiles().filter((f) => /^(src|web|backends)\/.*\.js$/.test(f) && ts.includes(f.replace(/\.js$/, '.ts'))), []);
  for (const f of ts) {
    const a = readFileSync(join(kiln, f), 'utf8'), b = readFileSync(join(kiln, f.replace(/\.ts$/, '.js')), 'utf8');
    assert.equal(a, readFileSync(join(ROOT, f), 'utf8'), f);
    assert.equal(b, prepared(a), f);
    const A = a.split('\n'), B = b.split('\n');
    assert.equal(B.length, A.length, f);
    for (let i = 0; i < A.length; i++) for (let k = 0; k < B[i].length; k++) if (B[i][k] !== A[i][k] && B[i][k] !== ' ' && B[i].slice(k - 1, k + 2) !== '.js') assert.fail(`${f}:${i + 1}:${k + 1}`);
    assert.doesNotMatch(b, /(?:\bfrom|\bimport)\s*\(?\s*['"]\.[^'"\n]*\.ts['"]/, f);
  }
});

test('npm package: npm publish stops in a checkout and goes on in the package', () => {
  const scripts = (dir: string): Record<string, string> => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts, stop = scripts(ROOT).prepublishOnly.split(' ');
  const r = spawnSync(process.execPath, stop.slice(1), { cwd: ROOT, encoding: 'utf8' });
  assert.equal(stop[0], 'node');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^E npm publish: .*node scripts\/npmpack\.ts/);
  assert.equal(scripts(kiln).prepublishOnly, undefined);
});

test('npm package: commands say what they say in the checkout, a game script in TypeScript included', () => {
  writeFileSync(join(top, 'mine.ts'), "import type { Kiln } from 'kiln';\ninterface Speed { x: number }\nexport default (k: Kiln): void => {\n  k.system((w) => { const v = w.get(w.ids.get('a')!, 'vel') as Speed; v.x = k.fx(w.tick % 7); if (w.tick === 50) throw new Error('mine'); });\n};\n");
  writeFileSync(join(top, 'mine.kiln'), 'world hz=60\nuse ./mine.ts\nentity a\n  pos 1 1\n  vel\n  box 1 1\n');
  assert.match(same('run', 'mine.kiln', '--ticks', '40'), /^0\n[^]*hash=/);
  assert.match(same('run', 'mine.kiln', '--ticks', '60'), /mine\.ts:4 .*mine/);
  assert.match(same('test', 'game'), /^0\n/);
  // Threads: solve's, fuzz's and a physics backend's, each started from a file of the engine's.
  assert.match(same('solve', join('game', 'level.kiln'), '--threads', '2', '--out', 'found.input'), /^0\n/);
  assert.match(same('fuzz', join('game', 'level.kiln'), '--runs', '8', '--threads', '2', '--ticks', '120'), /runs=8/);
  process.env.KILN_PHYS_THREADS = '2';
  try { assert.match(same('run', join(ROOT, 'examples/marbles.kiln'), '--ticks', '60'), /^0\n[^]*hash=/); } finally { delete process.env.KILN_PHYS_THREADS; }
  assert.match(same('share', 'mine.kiln'), /^0\n[^]*https:/);
  // An executable needs a Node of 25.5 or later to make: here only that it gets as far as asking for one.
  assert.match(same('desktop', join('game', 'title.kiln'), '--out', 'game.bin', '--node', join(top, 'no-node')), /^[12]\nE K\d+ .*[Nn]ode/);
  same('guide'); same('schema');
});

test('npm package: its own examples run, scripts and all, by the folder\'s own name and through a link', () => {
  const want = /hash=\w+/.exec(say('checkout', ['run', join(ROOT, 'examples/patrol.kiln')]))![0], link = join(top, 'linked');
  // As pnpm and `npm link` install, and as macOS names its temporary folder. (A junction needs no rights on Windows.)
  symlinkSync(kiln, link, 'junction');
  for (const at of [kiln, link]) for (const scene of [kiln, link]) {
    const r = spawnSync(process.execPath, [join(at, 'bin/kiln.js'), 'run', join(scene, 'examples/patrol.kiln')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout);
    assert.equal(/hash=\w+/.exec(r.stdout)![0], want);
  }
});

test('npm package: a built game is byte for byte the one the checkout builds', () => {
  for (const [w, out] of [['package', 'built-p'], ['checkout', 'built-c']] as const) assert.match(say(w, ['build', join('game', 'title.kiln'), '--out', out]), /^0\n/);
  const list = readdirSync(join(top, 'built-c'), { recursive: true, encoding: 'utf8', withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  assert.ok(list.length > 20);
  for (const f of list) assert.deepEqual(readFileSync(f.replace('built-c', 'built-p')), readFileSync(f), f);
});

test('npm package: play serves the engine and the game, and look draws the checkout\'s state', async () => {
  const p = spawn(process.execPath, [join(kiln, 'bin/kiln.js'), 'play', join('game', 'title.kiln'), '--port', '0'], { cwd: top, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const at = await new Promise<string>((ok, fail) => { let s = ''; p.stdout.on('data', (d) => { s += d; const m = /http:\/\/localhost:\d+\//.exec(s); if (m) ok(m[0]); }); p.once('exit', () => fail(new Error(s))); });
    for (const f of ['', 'engine/web/player.ts', 'game/title.kiln']) assert.equal((await fetch(at + f)).status, 200, f);
  } finally { p.kill(); }
  if (!findChrome()) return;
  const args = (o: string): string[] => ['look', join('game', 'title.kiln'), '--tick', '30', '--out', o], hash = (s: string): string => { assert.match(s, /^0\n/); return /hash=\w+/.exec(s)![0]; };
  assert.equal(hash(say('package', args('p.png'))), hash(say('checkout', args('c.png'))));
});
