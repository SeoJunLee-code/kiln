import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { type AddressInfo, type Socket, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { canBuildSea, desktop, hideConsole, portOf, stage } from '../src/desktop.ts';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const LAUNCHER = here('../src/launcher.cjs');
const SCENE = here('../examples/maze.kiln');

const temp = (): string => mkdtempSync(join(tmpdir(), 'kiln-test-desktop-'));

/** A port nothing listens on. */
async function free(): Promise<number> {
  const s = createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address() as AddressInfo;
  s.close();
  await once(s, 'close');
  return port;
}
function setPort(dir: string, port: number): void {
  const at = join(dir, 'kiln-desktop.json');
  writeFileSync(at, JSON.stringify({ ...JSON.parse(readFileSync(at, 'utf8')), port }));
}
/** The launcher serving `dir`, its address, and all it says. */
async function serve(dir: string): Promise<{ child: ChildProcess; url: string; said: () => string }> {
  const child = spawn(process.execPath, [LAUNCHER, dir, '--serve']);
  let said = '';
  child.stderr.on('data', (d) => { said += d; });
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout.on('data', (d) => { said += d; const m = /http:\S+/.exec(said); if (m) resolve(m[0]); });
    child.once('exit', () => reject(new Error(`launcher stopped: ${said}`)));
  });
  return { child, url, said: () => said };
}

test('desktop: the launcher serves every file of the staged game and nothing else', async () => {
  const dir = temp();
  try {
    const { files, title } = stage(SCENE, dir);
    assert.equal(title, 'maze');
    assert.ok(files.includes('index.html') && files.includes('game/maze.kiln'));
    assert.match(execFileSync(process.execPath, [LAUNCHER, dir, '--selftest'], { encoding: 'utf8' }), new RegExp(`^ok selftest title=maze files=${files.length + 1} `));

    // A port that is free now, in place of the game's own: another program on this machine may hold that one.
    const own = await free();
    setPort(dir, own);
    const { child, url } = await serve(dir);
    try {
      assert.equal(new URL(url).port, String(own));
      const scene = await fetch(new URL('game/maze.kiln', url));
      assert.equal(await scene.text(), readFileSync(SCENE, 'utf8'));
      const page = await fetch(url);
      assert.equal(await page.clone().text(), readFileSync(join(dir, 'index.html'), 'utf8'), 'no notice on its own port');
      assert.match(page.headers.get('content-type')!, /^text\/html/);
      // Cross-origin isolated, so that a 2D physics game's Box2D runs on its threads; credentialless, so that a picture on
      // another site still loads (require-corp blocked every one whose site sends no Cross-Origin-Resource-Policy).
      assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.equal(page.headers.get('cross-origin-embedder-policy'), 'credentialless');
      for (const path of ['..%2f..%2fpackage.json', 'engine/../../x', 'nothing']) assert.equal((await fetch(new URL(path, url))).status, 404, path);
      // A request under another name (DNS rebinding) is refused.
      const status = await new Promise<number>((resolve) => request(url, { headers: { host: 'example.com' } }, (r) => r.resume().on('end', () => resolve(r.statusCode!))).end());
      assert.equal(status, 404);
      // A second start of the same game finds the first and stops.
      assert.match(execFileSync(process.execPath, [LAUNCHER, dir], { encoding: 'utf8', env: { ...process.env, KILN_BROWSER: '' } }), /already running/);
    } finally {
      child.kill();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("desktop: a game's port is its own every time, below what systems hand to outgoing connections, and no known program's", () => {
  assert.equal(portOf('maze'), portOf('maze'));
  assert.notEqual(portOf('maze'), portOf('maze2'));
  for (let i = 0; i < 30000; i++) {
    const p = portOf(`game${i}`);
    assert.ok(p >= 20000 && p < 30001 && p < 32768, String(p));
    assert.ok(![20000, 22000, 24800, 25565, 25575, 26257, 27015, 27017, 28015, 28017].includes(p), String(p));
  }
});

test('desktop: when another program holds the port the game still starts, and says that its saves are elsewhere', async () => {
  const dir = temp(), src = temp(), saves = join(src, 'saves.kiln');
  writeFileSync(saves, 'world hz=10\nentity hero\n  pos 0 0\n  box 1 1\n  vel 2 0\nentity coin\n  pos 3 0\n  box 1 1\n  trigger hero coin\nentity best\n  tally coin\n  save tally on=coin\n');
  // One that hangs up, and one that takes the connection and never answers (the game waited for it for ever).
  for (const [scene, hold] of [[saves, (s: Socket): void => { s.destroy(); }], [saves, (): void => {}], [SCENE, (s: Socket): void => { s.destroy(); }]] as [string, (s: Socket) => void][]) {
    const sockets: Socket[] = [], other = createServer((s) => { sockets.push(s); s.on('error', () => {}); hold(s); }).listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = other.address() as AddressInfo;
    try {
      stage(scene, dir);
      setPort(dir, port);
      const { child, url, said } = await serve(dir);
      try {
        assert.notEqual(new URL(url).port, String(port));
        assert.match(said(), new RegExp(`Another program is using port ${port}, so your saved progress is not here`));
        assert.doesNotMatch(said(), /already running/);
        const page = await (await fetch(url)).text();
        // In the window too, but not in a game that saves nothing.
        if (scene === saves) assert.match(page, new RegExp(`id="kiln-moved"[^]*port ${port}[^]*</body>`));
        else assert.doesNotMatch(page, /kiln-moved/);
      } finally { child.kill(); }
    } finally { for (const s of sockets) s.destroy(); other.close(); }
  }
  for (const d of [dir, src]) rmSync(d, { recursive: true, force: true });
});

test('desktop: a game that names files on another site is staged without them, and they are listed', () => {
  const src = temp(), dir = temp();
  try {
    writeFileSync(join(src, 'far.kiln'), 'entity a\n  pos 0 0\n  box 1 1\n  sprite @ white https://example.com/hero.png\n  sound hit:http://example.com/hit.wav@0.5\n  label "see https://example.com/about"\n');
    const { files, remote } = stage(join(src, 'far.kiln'), dir);
    assert.deepEqual(remote, ['http://example.com/hit.wav', 'https://example.com/hero.png']);
    assert.ok(!files.some((f) => f.includes('example.com')));
  } finally {
    rmSync(src, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('desktop: a 3D game on physics=box3d is staged with Box3D\'s compat build only', () => {
  const dir = temp(), src = temp();
  try {
    writeFileSync(join(src, 'drop.kiln'), 'world gravity=0,30 physics=box3d\nentity floor\n  pos 0 10 0\n  box 20 1 20\n  solid\nentity crate\n  pos 4 2 4\n  box 1 1 1\n  rigid\n');
    const { files } = stage(join(src, 'drop.kiln'), dir);
    for (const f of ['index.js', 'kbox3d-compat.mjs', 'kbox3d-compat.wasm', 'LICENSE']) assert.ok(files.includes(`engine/backends/box3d/${f}`), f);
    assert.ok(!files.some((f) => /^engine\/backends\/(rapier|box2d)\/|kbox3d\.(mjs|wasm)$/.test(f)), files.join(' '));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(src, { recursive: true, force: true });
  }
});

test('desktop: a 2D game whose rigid bodies name no backend is staged with Box2D, both builds and the worker', () => {
  const dir = temp(), src = temp();
  try {
    writeFileSync(join(src, 'drop.kiln'), 'world gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\nentity crate\n  pos 4 2\n  box 1 1\n  rigid\n');
    const { files } = stage(join(src, 'drop.kiln'), dir);
    for (const f of ['index.js', 'worker.js', 'kbox2d.wasm', 'kbox2d-compat.wasm', 'LICENSE']) assert.ok(files.includes(`engine/backends/box2d/${f}`), f);
    assert.ok(!files.some((f) => f.startsWith('engine/backends/rapier/')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(src, { recursive: true, force: true });
  }
});

test('desktop: the console flag of a Windows executable is the one field changed', () => {
  const dir = temp();
  try {
    const file = join(dir, 'a.exe');
    const bytes = Buffer.alloc(512);
    bytes.write('MZ', 0, 'latin1');
    bytes.writeUInt32LE(128, 0x3c);
    bytes.write('PE\0\0', 128, 'latin1');
    bytes.writeUInt16LE(3, 128 + 92);
    writeFileSync(file, bytes);
    hideConsole(file);
    const after = readFileSync(file);
    assert.equal(after.readUInt16LE(128 + 92), 2);
    after.writeUInt16LE(3, 128 + 92);
    assert.deepEqual(after, bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Building needs Node 25.5; CI has a job with it (.github/workflows/ci.yml, `package`).
test('desktop: one executable file that carries the whole game', { skip: canBuildSea(process.execPath) ? false : 'this Node cannot build one' }, () => {
  const dir = temp();
  try {
    const built = desktop(SCENE, join(dir, 'maze'), { console: true });
    assert.ok(built.bytes > 1_000_000);
    assert.match(execFileSync(built.out, ['--selftest'], { encoding: 'utf8', cwd: dir }), new RegExp(`^ok selftest title=maze files=${built.files + 1} `));
  } finally {
    // Windows can hold the executable that just ran for a moment after it exits (EPERM, EBUSY): try again.
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('desktop: an older Node says what is needed', { skip: canBuildSea(process.execPath) ? 'this Node can build' : false }, () => {
  assert.throws(() => desktop(SCENE, join(tmpdir(), 'kiln-never')), /Node 25\.5/);
});
