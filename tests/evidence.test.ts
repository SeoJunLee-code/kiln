// The evidence record (ROADMAP N1) keeps its form, reads what the checks really print, and
// `kiln evidence A B` says what changed in a few lines.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GATES, diff, disagreements, make, problems } from '../src/evidence.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const node = (args: string[]) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });

const TESTS = 'ok 1 - a\nℹ tests 12\nℹ suites 0\nℹ pass 11\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 5\n';
const HASHES = 'alley.kiln tick=600 hash=09f25e21 expects=pass\nbounce.kiln tick=900 hash=f0ece14b expects=pass\nok hashes match\n';
const IMAGES = 'ok   alley.png renderer=canvas 0.0012\nFAIL bounce.png renderer=canvas 0.2 -- drifted\nreference environment: 1 failed\n';
const BENCH = JSON.stringify({ kilnbench: '0.1', quick: true, scenes: [
  { scene: 'crowd-drift', counts: { entities: 2000, hash: 'a3dfc108' }, times: { msPerTick: 0.1 } },
  { scene: 'build-bytes', counts: { 'lite2d.bytes': 80667, 'lite2d.gzip': 28193 }, times: {} },
] });

test('a record from every part: counts, hashes, pictures, bench counts without times, build bytes, eight release checks', () => {
  const e = make({ commit: 'a'.repeat(40), os: 'linux', tests: TESTS, hashes: HASHES, images: IMAGES, bench: BENCH });
  assert.deepEqual(problems(e), []);
  assert.deepEqual(e.tests, { tests: 12, pass: 11, fail: 1, skipped: 0 });
  assert.equal(e.hashes?.match, true);
  assert.equal(e.hashes?.scenes['bounce.kiln'].hash, 'f0ece14b');
  assert.deepEqual(e.images, { reference: true, failed: 1, scenes: { 'alley.png@canvas': 'ok', 'bounce.png@canvas': 'FAIL' } });
  assert.deepEqual(e.bench?.counts, { 'crowd-drift.entities': 2000, 'crowd-drift.hash': 'a3dfc108' });
  assert.deepEqual(e.build, { bytes: { 'lite2d.bytes': 80667, 'lite2d.gzip': 28193 }, manifest: null });
  assert.deepEqual(Object.keys(e.gates), [...GATES]);
  assert.equal(e.gates.tests.verdict, 'fail');
  assert.equal(e.gates.determinism.verdict, 'pass');
  assert.equal(e.gates.images.verdict, 'fail');
  assert.equal(e.gates.rollback.verdict, 'n/a');
});

test('a part the run did not do is null and its check says absent, never pass', () => {
  const e = make({ commit: 'x', os: 'darwin' });
  assert.deepEqual(problems(e), []);
  for (const k of ['tests', 'hashes', 'images', 'bench', 'build'] as const) assert.equal(e[k], null);
  for (const g of ['tests', 'determinism', 'performance', 'leaks', 'images', 'build'] as const) assert.equal(e.gates[g].verdict, 'absent', g);
  assert.equal(make({ commit: 'x', os: 'linux', hashes: HASHES.replace('ok hashes match', 'E K900 hashes differ') }).gates.determinism.verdict, 'fail');
  assert.ok(problems({ evidence: 1, commit: 'x' }).length >= 3);
});

test('diff: same records say same; a changed hash, picture, count, byte size and verdict each get named', () => {
  const a = make({ commit: 'a'.repeat(40), os: 'linux', tests: TESTS, hashes: HASHES, images: IMAGES, bench: BENCH });
  assert.deepEqual(diff(a, a).slice(1), ['same: counts, hashes, pictures and release checks']);
  const b = make({
    commit: 'b'.repeat(40), os: 'linux',
    tests: TESTS.replace('pass 11', 'pass 12').replace('fail 1', 'fail 0'),
    hashes: HASHES.replace('f0ece14b', '12345678'),
    images: IMAGES.replace('FAIL bounce', 'ok   bounce').replace('1 failed', '0 failed'),
    bench: BENCH.replace('80667', '80700'),
  });
  const d = diff(a, b).join('\n');
  assert.match(d, /^aaaaaaa \(linux\) -> bbbbbbb \(linux\)/);
  assert.match(d, /tests 11\/12 -> 12\/12/);
  assert.match(d, /state hash changed: bounce\.kiln f0ece14b -> 12345678/);
  assert.match(d, /pictures: bounce\.png@canvas FAIL -> ok/);
  assert.match(d, /build: lite2d\.bytes 80667 -> 80700 \(\+33\)/);
  assert.match(d, /release checks: tests fail -> pass, images fail -> pass/);
  assert.ok(diff(a, b).length <= 8, 'a few lines');
});

test('build manifest hashes (N4): recorded per build, named by diff, and compared across OSes', () => {
  const m = (h: string) => BENCH.replace('"lite2d.gzip":28193', `"lite2d.gzip":28193,"lite2d.manifest":"${h}"`);
  const lin = make({ commit: 'a'.repeat(40), os: 'linux', hashes: HASHES, bench: m('ab'.repeat(32)) });
  assert.deepEqual(lin.build?.manifest, { lite2d: 'ab'.repeat(32) });
  assert.equal(lin.bench?.counts['build-bytes.lite2d.manifest'], undefined, 'a manifest hash is a build fact, not a bench count');
  assert.match(lin.gates.build.why, /manifest hashes of lite2d/);
  const win = make({ commit: 'a'.repeat(40), os: 'win32', hashes: HASHES, bench: m('cd'.repeat(32)) });
  assert.match(diff(lin, win).join('\n'), /build manifest: lite2d abababababab -> cdcdcdcdcdcd/);
  assert.deepEqual(disagreements([lin, { ...lin, os: 'darwin' }]), []);
  assert.deepEqual(disagreements([lin, win]), ['build manifest lite2d: linux=abababababab win32=cdcdcdcdcdcd']);
  const old = make({ commit: 'a'.repeat(40), os: 'darwin', hashes: HASHES.replace('f0ece14b', '00000000'), bench: BENCH });
  assert.deepEqual(disagreements([lin, old]), ['build manifest: missing on darwin', 'state hash bounce.kiln: linux=f0ece14b darwin=00000000']);
  assert.match(disagreements([lin, { ...lin, commit: 'b'.repeat(40) }])[0], /^not one commit/);
});

test('scripts/evidence.ts writes a record from real check output, and kiln evidence compares two', { timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-evidence-'));
  try {
    const hashes = node(['scripts/hashes.ts', '--check']);
    writeFileSync(join(dir, 'hashes.log'), hashes.stdout);
    writeFileSync(join(dir, 'bench.json'), execFileSync(process.execPath, ['bench/kilnbench.ts', '--quick'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    writeFileSync(join(dir, 'tests.log'), TESTS.replace('fail 1', 'fail 0').replace('pass 11', 'pass 12'));
    const a = join(dir, 'a.json');
    const w = node(['scripts/evidence.ts', '--out', a, '--tests', join(dir, 'tests.log'), '--hashes', join(dir, 'hashes.log'), '--bench', join(dir, 'bench.json')]);
    assert.equal(w.status, 0, w.stdout + w.stderr);
    assert.match(w.stdout, /^pass +determinism /m);
    const rec = JSON.parse(readFileSync(a, 'utf8'));
    assert.deepEqual(problems(rec), []);
    assert.ok(Object.keys(rec.hashes.scenes).length >= 3);
    assert.ok(rec.build.bytes['lite2d.bytes'] > 0);
    // KilnBench v0.2 cases keep apart: one scene at three sizes, the grid off and on.
    assert.equal(rec.bench.counts['solids@grid off.hash'], rec.bench.counts['solids@grid on.hash']);
    assert.equal(Object.keys(rec.bench.counts).filter((k) => /^crowd-fall@\d+\.hash$/.test(k)).length, 3);
    assert.match(rec.build.manifest.lite2d, /^[0-9a-f]{64}$/);
    const same = node(['scripts/evidence.ts', '--same', a, a]);
    assert.equal(same.status, 0, same.stdout);
    assert.match(same.stdout, /^ok same build on .* assets=none$/m, 'no asset report in these records: said, not hidden');
    assert.equal(rec.images, null);
    assert.ok(!readFileSync(a, 'utf8').includes(root.replace(/[\\/]$/, '')), 'a path of this machine is in the record');
    const same2 = node(['src/cli.ts', 'evidence', a, a]);
    assert.equal(same2.status, 0, same2.stdout);
    assert.match(same2.stdout, /same: counts, hashes, pictures and release checks/);
    writeFileSync(join(dir, 'bad.json'), '{"evidence":1}');
    const bad = node(['src/cli.ts', 'evidence', a, join(dir, 'bad.json')]);
    assert.equal(bad.status, 2);
    assert.match(bad.stdout, /^E K901 /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Frame time held by CI (PARITY "Profiler"): each CI job measures frames in a headless browser
// (bench/ciframes.ts) and its evidence record keeps them, as a record of that machine.
test('frames: the record keeps each scene\'s frame times, and the CI job measures and passes them', () => {
  const frames = JSON.stringify({ ciframes: 1, seconds: 4, browser: 'Chrome/1', gpu: 'soft', scenes: [{ scene: 'proof/lite/game/level3', query: '', frames: 240, frameMedian: 16.7, frameP99: 17, cpuMedian: 0.5, cpuP99: 1.1, cpuMean: 0.52 }] });
  const e = make({ commit: 'c', os: 'linux', frames });
  assert.deepEqual(e.frames, { browser: 'Chrome/1', gpu: 'soft', seconds: 4, scenes: { 'proof/lite/game/level3': { frames: 240, frameMedian: 16.7, frameP99: 17, cpuMedian: 0.5, cpuP99: 1.1 } } });
  assert.equal(e.gates.performance.verdict, 'recorded');
  assert.match(e.gates.performance.why, /level3 0\.5 ms \(p99 1\.1\)/);
  assert.deepEqual(problems(e), []);
  // No browser, or no run: null, and the check says what it did without them.
  assert.equal(make({ commit: 'c', os: 'linux', frames: JSON.stringify({ ciframes: 1, seconds: 4, scenes: [], skipped: 'no Chrome' }) }).frames, null);
  assert.equal(make({ commit: 'c', os: 'linux' }).gates.performance.verdict, 'absent');
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /node bench\/ciframes\.ts > frames\.json/);
  assert.match(ci, /--frames frames\.json/);
});

test('assets: the record keeps what check says of each 3D part, diff names a change, and the OSes must agree', () => {
  const r = node(['scripts/assetreport.ts']);
  assert.equal(r.status, 0, r.stderr);
  const bench = BENCH.replace('"lite2d.gzip":28193', '"lite2d.gzip":28193,"lite2d.manifest":"' + 'ab'.repeat(32) + '"');
  const lin = make({ commit: 'a'.repeat(40), os: 'linux', hashes: HASHES, bench, assets: r.stdout });
  const crate = lin.assets?.files['examples/crate.glb'];
  assert.deepEqual([crate?.triangles, crate?.bytes, crate?.collider], [12, 33608, 'box']);
  assert.match(crate?.digest ?? '', /^[0-9a-f]{64}$/);
  assert.ok(lin.assets?.files['examples/rock.glb'], 'every part under examples/ is in the report');
  assert.deepEqual(problems(lin), []);
  // The same bytes on another OS: nothing to say. A part whose check changed: diff and --same name it.
  assert.deepEqual(disagreements([lin, { ...lin, os: 'darwin' }]), []);
  const changed = structuredClone(lin);
  changed.os = 'win32';
  changed.assets!.files['examples/crate.glb'] = { ...crate!, codes: ['K380'], digest: '0'.repeat(64) };
  assert.match(diff(lin, changed).join('\n'), /assets: examples\/crate\.glb (clean|K\d+(\+K\d+)*) -> K380/);
  assert.deepEqual(disagreements([lin, changed]), [`asset report examples/crate.glb: linux=${crate!.digest.slice(0, 12)} win32=000000000000`]);
  assert.deepEqual(disagreements([lin, { ...lin, os: 'darwin', assets: null }]), ['asset report: missing on darwin']);
  // Not run: null, and a record without the field (before 2026-12-21) is still a record.
  assert.equal(make({ commit: 'c', os: 'linux' }).assets, null);
  assert.equal(make({ commit: 'c', os: 'linux', assets: '{"kilnAssets":1,"files":{}}' }).assets, null);
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /node scripts\/assetreport\.ts > assets\.json/);
  assert.match(ci, /--assets assets\.json/);
});
