import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUNDLE_PLATFORMS, KILN_FILES, NODE, engineProgram, kilnFiles, readme, tarFile, unixStart, windowsStart } from '../src/bundle.ts';
import { readFileSync } from 'node:fs';
import { bundled, fromPackage, kilnScript, nodeCommand } from '../src/bundled.ts';
import { AWAKE, electronArgs, isElectron, launchArgs } from '../src/chrome.ts';
import { ELECTRON } from '../src/package.ts';

/** A ustar archive of the given files, as `tar` writes one. */
function tar(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) {
    const head = Buffer.alloc(512);
    head.write(name, 0, 'utf8');
    head.write(text.length.toString(8).padStart(11, '0'), 124, 'utf8');
    head.write('0', 156, 'utf8');
    head.write('ustar', 257, 'utf8');
    const body = Buffer.alloc(Math.ceil(text.length / 512) * 512);
    body.write(text, 0, 'utf8');
    parts.push(head, body);
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

test('tarFile: finds one file among others and its exact bytes', () => {
  const t = tar({ 'node-v1/README.md': 'r'.repeat(700), 'node-v1/bin/node': 'ELF binary', 'node-v1/LICENSE': 'MIT' });
  assert.equal(tarFile(t, 'node-v1/bin/node')?.toString(), 'ELF binary');
  assert.equal(tarFile(t, 'node-v1/LICENSE')?.toString(), 'MIT');
  assert.equal(tarFile(t, 'node-v1/missing'), undefined);
});

test('every bundle platform has a pinned Node and Electron; the engine program is where each zip keeps it', () => {
  assert.deepEqual(BUNDLE_PLATFORMS.sort(), Object.keys(ELECTRON.sha256).sort());
  for (const p of BUNDLE_PLATFORMS) assert.match(NODE.archive[p].sha256, /^[0-9a-f]{64}$/);
  assert.equal(engineProgram('darwin-arm64'), 'Electron.app/Contents/MacOS/Electron');
  assert.equal(engineProgram('win32-x64'), 'electron.exe');
  assert.equal(engineProgram('linux-x64'), 'electron');
});

test('the launchers start the Node beside them on the Kiln beside them', () => {
  assert.match(unixStart, /^#!\/bin\/sh\n/);
  assert.match(unixStart, /exec "\$here\/node\/node" "\$here\/lib\/src\/cli\.ts" "\$@"/);
  assert.equal(windowsStart, '@echo off\r\n"%~dp0node\\node.exe" "%~dp0lib\\src\\cli.ts" %*\r\n');
});

test("README.txt solves the starter before it tests it: a new game's test fails without an input", () => {
  for (const p of BUNDLE_PLATFORMS) {
    const lines = readme(p, false).split(/\r?\n/), at = (c: string): number => lines.findIndex((l) => l.trim().startsWith(`${p.startsWith('win32') ? 'kiln.cmd' : './kiln'} ${c}`));
    assert.ok(at('new mygame') > 0 && at('new') < at('solve mygame/game.kiln --out mygame/game.input') && at('solve') < at('test mygame'), p);
    assert.match(lines.join('\n'), /Nothing here is signed/);
  }
});

test('the files a bundle takes: what the commands read, no tests or docs', () => {
  const files = kilnFiles();
  for (const f of ['package.json', 'src/cli.ts', 'src/engine.cjs', 'src/launcher.cjs', 'web/index.html', 'backends/box2d/kbox2d.wasm', 'backends/box3d/kbox3d.wasm', 'examples/alley.kiln', 'LICENSE']) assert.ok(files.includes(f), f);
  assert.ok(files.every((f) => KILN_FILES.includes(f.split('/')[0])));
  assert.ok(!files.some((f) => f.includes('node_modules') || f.split('/').some((p) => p.startsWith('.'))));
  assert.deepEqual(files, [...files].sort());
});

test("npm's package takes the bundle's files, and starts through bin/kiln.js", () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  // The same list, and a backend's node_modules left out (a checkout may have Rapier installed).
  assert.deepEqual(pkg.files, [...KILN_FILES, '!**/node_modules']);
  assert.equal(pkg.bin['kiln-engine'], 'bin/kiln.js');
  assert.ok(kilnFiles().includes('bin/kiln.js') && kilnFiles().includes('bin/hooks.js'));
  // In a checkout or a bundle, Node runs src/cli.ts; under node_modules, bin/kiln.js strips the types.
  assert.ok(!fromPackage());
  assert.match(kilnScript(), /\/src\/cli\.ts$/);
  if (process.platform !== 'win32') assert.equal(kilnScript('/home/a/.npm/_npx/1f/node_modules/kiln-engine/src/bundled.ts'), '/home/a/.npm/_npx/1f/node_modules/kiln-engine/bin/kiln.js');
  else assert.equal(kilnScript('C:\\u\\npm-cache\\_npx\\1f\\node_modules\\kiln-engine\\src\\bundled.ts'), 'C:/u/npm-cache/_npx/1f/node_modules/kiln-engine/bin/kiln.js');
});

test('a checkout is no bundle: its Node is the one on PATH', () => {
  assert.equal(bundled(), undefined);
  assert.equal(nodeCommand(), 'node');
});

test('Electron is told from Chrome, and started on engine.cjs without needing a display on Linux', () => {
  assert.ok(isElectron('/x/engine/electron'));
  assert.ok(isElectron('C:\\x\\engine\\electron.exe'));
  assert.ok(isElectron('/x/engine/Electron.app/Contents/MacOS/Electron'));
  assert.ok(!isElectron('/usr/bin/chromium'));
  assert.ok(!isElectron('C:/Program Files/Google/Chrome/Application/chrome.exe'));
  const args = electronArgs('/nowhere/electron', {}, '/tmp/p');
  assert.match(args[0], /engine\.cjs$/);
  assert.ok(args.includes('--remote-debugging-port=0') && args.includes('--user-data-dir=/tmp/p'));
  if (process.platform === 'linux') {
    assert.ok(args.includes('--ozone-platform=headless') && args.includes('--no-sandbox'));
    assert.ok(!electronArgs('/nowhere/electron', { window: { width: 9, height: 9 } }, '/tmp/p').includes('--ozone-platform=headless'));
  }
});

test('a browser is told not to hold back a page left behind another, whichever it is and with a window or none', () => {
  for (const o of [{}, { window: { width: 9, height: 9 } }]) for (const args of [launchArgs(o, '/tmp/p'), electronArgs('/nowhere/electron', o, '/tmp/p')]) {
    for (const a of AWAKE) assert.ok(args.includes(a), a);
  }
});
