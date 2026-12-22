// The compile cache of the command line (src/startcache.ts): a quicker start that changes no word a command says.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cacheFolder } from '../src/startcache.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url)), ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
const kiln = (temp: string, args: string[], more: NodeJS.ProcessEnv = {}): string => {
  const { NODE_COMPILE_CACHE: _, NODE_DISABLE_COMPILE_CACHE: __, ...env } = process.env;
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...env, TMPDIR: temp, TEMP: temp, TMP: temp, ...more } });
  return `${r.status}\n${r.stdout}\n${r.stderr}`;
};
const kept = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f)).filter((f) => statSync(f).isFile()) : []);

test('compile cache: kept in a folder of its own, and a command says the same with it, without it, where it cannot be written, and when it is damaged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-startcache-')), args = ['check', ex('patrol.kiln')];
  try {
    const mine = join(dir, 'a'), own = join(dir, 'own'), other = join(dir, 'b'), file = join(dir, 'file');
    for (const d of [mine, other]) mkdirSync(d);
    writeFileSync(file, '');
    const want = kiln(mine, args, { NODE_DISABLE_COMPILE_CACHE: '1' });
    assert.match(want, /^0\nok /);
    assert.deepEqual(kept(mine), [], 'turned off, nothing is written');
    for (let i = 0; i < 2; i++) assert.equal(kiln(mine, args), want);
    const files = kept(mine);
    assert.ok(files.length > 20 && files.every((f) => f.startsWith(join(mine, 'kiln-cache'))), `${files.length} files`);
    for (const f of files) truncateSync(f, 100);
    assert.equal(kiln(mine, args), want, 'damaged');
    for (const nowhere of [join(file, 'x'), file]) assert.equal(kiln(nowhere, args), want, 'no folder can be made');
    // The user's own setting is the one that is used.
    assert.equal(kiln(other, args, { NODE_COMPILE_CACHE: own }), want);
    assert.ok(kept(own).length > 20);
    assert.deepEqual(kept(other), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('compile cache: a script changed to the same length at the same time of change is the one that runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-startcache-')), script = join(dir, 'patrol.ts');
  try {
    for (const f of ['patrol.kiln', 'patrol.ts']) writeFileSync(join(dir, f), readFileSync(ex(f)));
    const run = (more?: NodeJS.ProcessEnv): string => kiln(dir, ['run', join(dir, 'patrol.kiln'), '--ticks', '300'], more), at = new Date(1e12), text = readFileSync(script, 'utf8');
    utimesSync(script, at, at);
    const was = run();
    assert.equal(run(), was);
    writeFileSync(script, text.replace('-(p.speed as number);', '-9*(p.speed as any) ;'));
    utimesSync(script, at, at);
    assert.equal(statSync(script).size, Buffer.byteLength(text));
    const now = run();
    assert.match(now, /^0\n/);
    assert.notEqual(now, was);
    assert.equal(now, run({ NODE_DISABLE_COMPILE_CACHE: '1' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('compile cache: a folder others can write, or that is a link, is not used', { skip: process.getuid ? false : 'folders have no owner here' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-startcache-'));
  try {
    const mine = cacheFolder(dir)!;
    assert.equal(statSync(mine).mode & 0o777, 0o700);
    assert.equal(cacheFolder(dir), mine);
    chmodSync(mine, 0o777);
    assert.equal(cacheFolder(dir), undefined);
    rmSync(mine, { recursive: true });
    mkdirSync(join(dir, 'elsewhere'), { mode: 0o700 });
    symlinkSync(join(dir, 'elsewhere'), mine);
    assert.equal(cacheFolder(dir), undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
