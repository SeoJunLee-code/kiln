import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ELECTRON, PLATFORMS, electron, hostPlatform, html5, layout, pinned } from '../src/package.ts';
import { entry, extractZip, readZip, unpack, writeZip } from '../src/zip.ts';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const temp = (): string => mkdtempSync(join(tmpdir(), 'kiln-test-package-'));
const unix = process.platform !== 'win32';

test('zip: what is written reads back the same, modes and a symlink kept, and the same files give the same bytes', () => {
  const dir = temp();
  try {
    const big = Buffer.alloc(5000, 'kiln ');
    const all = [entry('a/b.txt', big), entry('run.sh', Buffer.from('#!/bin/sh\n'), 0o100755), entry('link', Buffer.from('a/b.txt'), 0o120777), entry('empty', Buffer.alloc(0))];
    writeZip(join(dir, 'one.zip'), all);
    writeZip(join(dir, 'two.zip'), all);
    assert.deepEqual(readFileSync(join(dir, 'one.zip')), readFileSync(join(dir, 'two.zip')));
    const back = readZip(join(dir, 'one.zip'));
    assert.deepEqual(back.map((e) => [e.name, e.mode, unpack(e).length]), [['a/b.txt', 0o100644, 5000], ['run.sh', 0o100755, 10], ['link', 0o120777, 7], ['empty', 0o100644, 0]]);
    assert.equal(back[0].method, 8);
    // Entries copied as they are (how a package takes Electron's) read the same.
    writeZip(join(dir, 'copy.zip'), back.map((e) => ({ ...e, name: `x/${e.name}` })));
    const out = join(dir, 'out');
    extractZip(join(dir, 'copy.zip'), out);
    assert.deepEqual(readFileSync(join(out, 'x/a/b.txt')), big);
    if (unix) {
      assert.equal(statSync(join(out, 'x/run.sh')).mode & 0o777, 0o755);
      assert.ok(lstatSync(join(out, 'x/link')).isSymbolicLink());
      assert.equal(readlinkSync(join(out, 'x/link')), 'a/b.txt');
    }
    // A name that climbs out of the folder is refused.
    writeZip(join(dir, 'bad.zip'), [entry('../escape', Buffer.from('x'))]);
    assert.throws(() => extractZip(join(dir, 'bad.zip'), join(dir, 'bad')), /outside/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('package: the HTML5 zip has index.html at its root and every file of the build, by relative names', () => {
  const dir = temp();
  try {
    const r = html5(here('../examples/maze.kiln'), join(dir, 'maze.zip'));
    const names = readZip(join(dir, 'maze.zip')).map((e) => e.name);
    assert.equal(names.length, r.files);
    assert.ok(names.includes('index.html'), 'index.html at the root');
    assert.ok(names.includes('game/maze.kiln'));
    for (const n of names) assert.ok(!n.startsWith('/') && !n.includes('\\') && !n.split('/').includes('..'), n);
    // Kept well under what game sites take (itch.io is said to stop at 1000 files).
    assert.ok(names.length < 1000, `${names.length} files`);
    // The page names its files relatively, so it runs from any folder a site puts it in.
    const page = unpack(readZip(join(dir, 'maze.zip')).find((e) => e.name === 'index.html')!).toString('utf8');
    assert.doesNotMatch(page, /(src|href)="\//);
    // Built twice, the same bytes.
    html5(here('../examples/maze.kiln'), join(dir, 'again.zip'));
    assert.deepEqual(readFileSync(join(dir, 'maze.zip')), readFileSync(join(dir, 'again.zip')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('package: a 2D physics game\'s HTML5 zip carries Box2D\'s build without threads, for a site that is not cross-origin isolated', () => {
  const dir = temp(), src = temp();
  try {
    writeFileSync(join(src, 'drop.kiln'), 'world gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\nentity crate\n  pos 4 2\n  box 1 1\n  rigid\n');
    html5(join(src, 'drop.kiln'), join(dir, 'drop.zip'));
    const names = readZip(join(dir, 'drop.zip')).map((e) => e.name);
    assert.ok(names.includes('engine/backends/box2d/kbox2d-compat.wasm'), names.join(' '));
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(src, { recursive: true, force: true }); }
});

test('package: where Electron, the program and the game go on each platform', () => {
  assert.deepEqual(PLATFORMS.sort(), ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']);
  for (const p of PLATFORMS) assert.match(ELECTRON.sha256[p], /^[0-9a-f]{64}$/);
  const win = layout('win32-x64', 'maze');
  assert.equal(win.rename('electron.exe'), 'maze/maze.exe');
  assert.equal(win.rename('resources/default_app.asar'), undefined);
  assert.equal(win.rename('locales/en-US.pak'), 'maze/locales/en-US.pak');
  assert.equal(win.app, 'maze/resources/app/');
  const linux = layout('linux-x64', 'maze');
  assert.equal(linux.program, 'maze/maze');
  assert.equal(linux.rename('electron'), 'maze/maze.bin');
  const mac = layout('darwin-arm64', 'maze');
  assert.equal(mac.rename('Electron.app/Contents/MacOS/Electron'), 'maze.app/Contents/MacOS/Electron');
  assert.equal(mac.rename('LICENSE'), undefined);
  assert.equal(mac.app, 'maze.app/Contents/Resources/app/');
});

// The packaged game, run with its own engine to the tick, reaches the hash headless Kiln
// reaches. Fetches Electron (about 110 MB), so it runs where KILN_ELECTRON_TEST=1 asks
// (CI's desktop job, on each OS). The report comes from inside Electron, with its version:
// the window was Electron's, not a Chrome or Edge the machine may have.
const SCENES: [string, string, number][] = [
  ['maze.kiln', readFileSync(here('../examples/maze.kiln'), 'utf8'), 240],
  // Box2D on its threads: needs the page cross-origin isolated.
  ['drop.kiln', 'world gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\n' +
    Array.from({ length: 12 }, (_, i) => `entity crate${i}\n  pos ${4 + (i % 4) * 1.1} ${-2 - Math.floor(i / 4) * 1.5}\n  box 1 1\n  rigid\n`).join(''), 300],
  ['tumble3d.kiln', readFileSync(here('../examples/tumble3d.kiln'), 'utf8'), 300],
];
if (existsSync(here('../backends/box3d/kbox3d.wasm'))) {
  SCENES.push(['stack3d.kiln', 'world gravity=0,30 physics=box3d\nentity eye\n  pos 0 4 12\n  eye 0 0 0\nentity floor\n  pos 0 10 0\n  box 20 1 20\n  solid\n' +
    Array.from({ length: 6 }, (_, i) => `entity crate${i}\n  pos ${i * 0.3} ${-i * 1.2} 0\n  box 1 1 1\n  rigid\n`).join(''), 300]);
}

test('package: the game in Electron reaches the same state hash as headless, with no browser of the machine', { skip: process.env.KILN_ELECTRON_TEST === '1' ? false : 'set KILN_ELECTRON_TEST=1 (fetches Electron)', timeout: 600_000 }, async () => {
  const dir = temp();
  try {
    for (const [name, text, tick] of SCENES) {
      const src = join(dir, name.replace('.kiln', ''));
      mkdirSync(src);
      writeFileSync(join(src, name), text);
      const want = /hash=(\w+)/.exec(execFileSync(process.execPath, [here('../src/cli.ts'), 'run', join(src, name), '--ticks', String(tick)], { encoding: 'utf8' }))![1];
      const pkg = await electron(join(src, name), join(dir, `${name}.zip`));
      assert.equal(pkg.platform, hostPlatform());
      const out = join(dir, `${name}-app`);
      extractZip(pkg.out, out);
      // Adding the game to Electron's app breaks its signature's seal; a Mac on Apple silicon runs
      // only signed code, so it is signed ad hoc here as `kiln desktop` does (no identity, out of scope).
      if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(out, pkg.program.split('/')[0])]);
      const report = join(dir, `${name}.json`);
      const program = join(out, pkg.program);
      const args = ['--report', report, '--hash', String(tick)];
      const linux = process.platform === 'linux' && !process.env.DISPLAY;
      const r = spawnSync(linux ? 'xvfb-run' : program, linux ? ['-a', program, ...args] : args, { encoding: 'utf8', timeout: 120_000, env: { ...process.env, KILN_BROWSER: '/nonexistent' } });
      assert.ok(existsSync(report), `${name}: no report (exit ${r.status}) ${r.stderr?.slice(-2000)}`);
      const seen = JSON.parse(readFileSync(report, 'utf8'));
      console.log(`# ${name} ${JSON.stringify(seen)}`);
      assert.equal(seen.error, undefined, name);
      assert.equal(seen.electron, ELECTRON.version, name);
      assert.equal(seen.isolated, true, name);
      assert.equal(seen.tick, tick, name);
      assert.equal(seen.hash, want, name);
    }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('pinned: a 5xx or a cut connection is tried again, a 404 and a wrong SHA-256 are not, and giving up says what to do', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pinned-')), body = 'the pinned bytes', sha = createHash('sha256').update(body).digest('hex'), was = process.env.KILN_CACHE;
  // What the server does on each request, in order; the last one goes on.
  let plan: (number | 'drop' | 'cut')[] = [], asked = 0;
  const server = createServer((_, res) => {
    const act = plan[Math.min(asked++, plan.length - 1)];
    if (act === 'drop') res.socket!.destroy();
    else if (act === 'cut') { res.writeHead(200, { 'content-length': body.length }); res.write(body.slice(0, 4), () => res.socket!.destroy()); } else { res.writeHead(act); res.end(act === 200 ? body : 'no'); }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/f`;
  const get = (name: string, does: typeof plan, want = sha): Promise<string> => { plan = does; asked = 0; return pinned(name, url, want, [1, 1, 1]); };
  try {
    process.env.KILN_CACHE = dir;
    assert.equal(readFileSync(await get('a', [502, 'drop', 'cut', 200]), 'utf8'), body);
    assert.equal(asked, 4);
    await get('a', [500]);
    assert.equal(asked, 0, 'the kept file is used');
    await assert.rejects(get('b', [502]), (e: Error) => /: 502, after 4 tries \(hint: .*save it as /.test(e.message) && e.message.includes(join(dir, 'kiln', 'b')));
    assert.equal(asked, 4);
    await assert.rejects(get('b', ['drop']), /after 4 tries/);
    await assert.rejects(get('b', [404]), /: 404$/);
    assert.equal(asked, 1);
    await assert.rejects(get('b', [200], '0'.repeat(64)), /SHA-256 .* expected 0000/);
    assert.equal(asked, 1);
    assert.ok(!existsSync(join(dir, 'kiln', 'b')), 'nothing wrong is kept');
  } finally {
    if (was === undefined) delete process.env.KILN_CACHE; else process.env.KILN_CACHE = was;
    server.closeAllConnections(); server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
