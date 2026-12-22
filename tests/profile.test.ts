// `profile` (src/commands.ts) and the stage marks of step() it reads (sim.ts `probe`): measuring
// must not change a game, the marks name the stages STAGES lists, and a built game has none of it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LEAST, SCENES as FRAME_SCENES, ciframes, clockSet } from '../bench/ciframes.ts';
import { build } from '../src/build.ts';
import { findChrome } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { loadBackend } from '../src/physics.ts';
import '../src/run.ts'; // the parts: nav, round, rules
import { parseScene } from '../src/scene.ts';
import { STAGES, hash, parseInput, probe, step } from '../src/sim.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const ex = (f: string): string => root(`examples/${f}`);
const rapier = existsSync(root('backends/rapier/node_modules'));
before(async () => { if (rapier) await loadBackend('rapier'); });

/** Hashes of a scene with its input after every tick, with the stage marks on or off; with them on, the marks of each tick. */
async function play(name: string, ticks: number, marked: boolean): Promise<{ hashes: string[]; marks: string[][] }> {
  const file = ex(`${name}.kiln`), text = readFileSync(file, 'utf8');
  const script = parseInput(readFileSync(ex(`${name}.input`), 'utf8'));
  const mods = await loadMods(text, file);
  const w = parseScene(text, file).world;
  w.pre = mods.pre;
  w.post = mods.post;
  const hashes: string[] = [], marks: string[][] = [];
  let now: string[] = [];
  if (marked) probe.at = (stage) => void now.push(stage);
  try {
    for (let i = 0; i < ticks; i++) {
      now = [];
      step(w, script);
      hashes.push(hash(w));
      marks.push(now);
    }
  } finally { probe.at = undefined; }
  return { hashes, marks };
}

const SCENES = ['maze', 'platformer', 'patrol', 'bounce', 'arena3d', ...(rapier ? ['tumble3d'] : [])];

test('profile: a run with the stage marks timed hashes as one without, tick by tick', async () => {
  for (const name of SCENES) {
    const on = await play(name, 240, true), off = await play(name, 240, false);
    assert.deepEqual(on.hashes, off.hashes, name);
    for (const [i, m] of on.marks.entries()) {
      assert.ok(m.every((s) => STAGES.includes(s)), `${name} tick ${i}: ${m.join(' ')}`);
      // In the order STAGES has them, each once, and `rules` last.
      assert.deepEqual(m, STAGES.filter((s) => m.includes(s)), `${name} tick ${i}: ${m.join(' ')}`);
      assert.equal(m.at(-1), 'rules', `${name} tick ${i}`);
      assert.equal(m.filter((s) => s === 'rules').length, 1);
    }
    // The backend's own stages are marked when there is one.
    const backend = name === 'tumble3d';
    assert.equal(on.marks[10].includes('solver'), backend, name);
  }
  if (!rapier) console.log('# tumble3d left out: the rapier backend is not installed (npm ci --prefix backends/rapier)');
});

test('profile: the command says stages, counts, bytes and the hash run gives', async () => {
  const r = await command('profile', { file: ex('level1.kiln') });
  assert.equal(r.code, 0, r.text);
  const lines = r.text.trimEnd().split('\n');
  // The scene's own input, to the tick a trigger loads the next scene, as run stops there.
  assert.match(lines[0], /^profile level1\.kiln: \d+ ticks from tick 0, input level1\.input, ended by load level2\.kiln \(times: this machine, this one run\)$/);
  assert.match(r.text, /^time \d+\.\d+ ms\/tick, slowest \d+\.\d+ ms \(tick \d+/m);
  assert.match(r.text, /^stages ms\/tick: \w+ [\d.e-]+ \(\d+%\)/m);
  for (const s of r.text.match(/^stages ms\/tick: (.*)$/m)![1].split(', ')) assert.ok(STAGES.includes(s.split(' ')[0]), s);
  assert.match(r.text, /^per tick: entities [\d.]+, solids [\d.]+, moved [\d.]+, queries [\d.]+, triggers [\d.]+, pairs [\d.]+; index made anew \d+ times?$/m);
  assert.match(r.text, /^alloc -?\d+ bytes\/tick /m);
  const [, ticks, h] = /^ok profile ticks=(\d+) tick=\d+ hash=([0-9a-f]{8})$/.exec(lines.at(-1)!)!;
  const run = await command('run', { file: ex('level1.kiln'), inputFile: ex('level1.input'), ticks: +ticks });
  assert.match(run.text, new RegExp(`^ok tick=${ticks} hash=${h} `, 'm'));

  // --ticks, and a scene with no input of its own: 600 ticks unless told.
  const short = await command('profile', { file: ex('maze.kiln'), ticks: 30 });
  assert.match(short.text, /^ok profile ticks=30 tick=30 /m);
  const plain = await command('profile', { scene: 'world hz=60\nentity a\n  pos 0 0\n  box 1 1\n  vel 1 0\n' });
  assert.match(plain.text, /^profile scene: 600 ticks from tick 0, no input /);
  assert.equal((await command('profile', { file: ex('maze.kiln'), ticks: 0 })).code, 2);

  // An input that ends early does not end the profile: it plays as long as test plays the scene
  // (to tick 240, the last tick maze's expect lines name), with the same hash.
  const short1 = await command('profile', { file: ex('maze.kiln'), input: '0 right down\n' });
  const tested = await command('test', { file: ex('maze.kiln'), input: '0 right down\n' });
  const [, tick, th] = /tick=(\d+) hash=(\w+)/.exec(tested.text.trimEnd().split('\n').at(-1)!)!;
  assert.equal(tick, '240');
  assert.match(short1.text, new RegExp(`^ok profile ticks=240 tick=240 hash=${th}$`, 'm'));
  // An input that goes on past the expects is played to its end; one with expect lines of its own, as far as they need.
  assert.match((await command('profile', { file: ex('maze.kiln'), input: '0 right down\n400 right up\n' })).text, /^ok profile ticks=401 tick=401 /m);
  assert.match((await command('profile', { file: ex('maze.kiln'), input: '0 right down\nexpect at 90 player.pos.x > 0\n' })).text, /^ok profile ticks=90 tick=90 /m);
});

// A game with two systems: one spends its time in a loop, the other makes a new
// array every tick. The profile names both by function, file and line, and the run still hashes as run's.
// (busy is given enough to do that the sampler, which reads the stack now and then, sees it on a busy machine too: with a
// fifth of it a Windows run saw nothing, "none sampled".)
test('profile: the game\'s functions by time, and the functions that make bytes, each by file and line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-profile-'));
  writeFileSync(join(dir, 'game.ts'), [
    "export default (k: any): void => {",
    "  let kept: number[] = [];",
    "  function slowSum(n: number): number { let s = 0; for (let i = 0; i < n; i++) s = (s + i * i) % 1000003; return s; }",
    "  k.system(function busy(w: any) { if (slowSum(100000) < 0) w.tick = -1; });",
    "  k.system(function hoard() { kept = new Array(64).fill(0).map((x, i) => x + i); });",
    "};",
    "",
  ].join('\n'));
  writeFileSync(join(dir, 'a.kiln'), 'use ./game.ts\nworld hz=60\nentity a\n  pos 0 0\n  box 1 1\n');
  const r = await command('profile', { file: join(dir, 'a.kiln'), ticks: 300 });
  assert.equal(r.code, 0, r.text);
  const scripts = /^scripts ms\/tick [^:]*: (.*)$/m.exec(r.text)![1];
  // busy and slowSum, which it calls, take the time; V8 may fold slowSum into busy, so either can be
  // first and slowSum can be missing. hoard is too quick to be sure of a sample: below them, if there.
  const rows = [...scripts.matchAll(/(\w+) (game\.ts:\d+) ([\d.e-]+) \(([\d.e-]+)\)/g)].map((m) => ({ at: `${m[1]} ${m[2]}`, total: +m[3], self: +m[4] }));
  const place = (at: string): number => rows.findIndex((x) => x.at === at), heavy = ['busy game.ts:4', 'slowSum game.ts:3'];
  assert.ok(heavy.includes(rows[0]?.at) && scripts.startsWith(rows[0].at), scripts);
  const busy = rows[place('busy game.ts:4')];
  assert.ok(busy && busy.total > 0 && busy.self <= busy.total, scripts);
  if (place('hoard game.ts:5') >= 0) for (const h of heavy) assert.ok(place(h) < place('hoard game.ts:5'), scripts);
  assert.match(scripts, /; \d+% of the run$/);
  const memory = /^memory: heap [\d.]+ MB in use after the run; bytes\/tick made by: (.*) \(sampled\)$/m.exec(r.text)![1];
  // 64 numbers and the array the map makes: some hundreds of bytes a tick, from hoard's line.
  const [, hoard] = /hoard game\.ts:5 (\d+)/.exec(memory)!;
  assert.ok(+hoard >= 200, memory);
  const [, ticks, h] = /^ok profile ticks=(\d+) tick=\d+ hash=([0-9a-f]{8})$/m.exec(r.text)!;
  assert.match((await command('run', { file: join(dir, 'a.kiln'), ticks: +ticks })).text, new RegExp(`hash=${h}\\b`));
});

test('profile: --trace writes Chrome Trace Event JSON with a span for each tick and its stages', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'kiln-trace-')), 'trace.json');
  const r = await command('profile', { file: ex('bounce.kiln'), ticks: 50, trace: out });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^trace .*trace\.json: \d+ events \(open it in ui\.perfetto\.dev/m);
  const { traceEvents } = JSON.parse(readFileSync(out, 'utf8')) as { traceEvents: { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number; cat?: string; args?: Record<string, number> }[] };
  const ticks = traceEvents.filter((e) => e.ph === 'X' && e.cat === 'tick');
  assert.equal(ticks.length, 50);
  assert.deepEqual(ticks.map((e) => e.args!.tick), [...Array(50).keys()]);
  const stages = traceEvents.filter((e) => e.ph === 'X' && e.cat === 'stage');
  assert.ok(stages.length >= 50 * 10 && stages.every((e) => STAGES.includes(e.name)));
  for (const e of [...ticks, ...stages]) assert.ok(e.ts >= 0 && e.dur! >= 0 && e.pid === 1 && e.tid === 1);
  // Each stage lies inside a tick.
  for (const s of stages) assert.ok(ticks.some((t) => s.ts >= t.ts && s.ts + s.dur! <= t.ts + t.dur! + 0.002), `${s.name} at ${s.ts}`);
  const counts = traceEvents.filter((e) => e.ph === 'C');
  assert.equal(counts.length, 50);
  assert.deepEqual(Object.keys(counts[0].args!).sort(), ['entities', 'moved', 'pairs', 'queries', 'rebuilt', 'solids', 'triggers']);
});

test('profile: the command line takes the input after the scene', () => {
  const r = spawnSync(process.execPath, [root('src/cli.ts'), 'profile', ex('maze.kiln'), ex('maze.input'), '--ticks', '20'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^profile maze\.kiln: 20 ticks from tick 0, input maze\.input /);
});

test('profile: a built game carries no stage marks', () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-game-'));
  for (const f of ['maze.kiln', 'platformer.kiln', 'hero.svg']) copyFileSync(ex(f), join(game, f));
  const out = mkdtempSync(join(tmpdir(), 'kiln-out-'));
  build(join(game, 'maze.kiln'), out);
  const sim = readFileSync(join(out, 'engine/src/sim.js'), 'utf8');
  assert.ok(sim.length > 10000);
  assert.doesNotMatch(sim, /probe|STAGES/);
  // A physics game: rigid.ts marks the backend's stages, and leaves them out of a build the same way.
  const body = mkdtempSync(join(tmpdir(), 'kiln-game-'));
  copyFileSync(ex('tumble3d.kiln'), join(body, 'tumble3d.kiln'));
  const out3 = mkdtempSync(join(tmpdir(), 'kiln-out-'));
  const files = build(join(body, 'tumble3d.kiln'), out3).written.filter((f) => /^engine\/src\/.*\.js$/.test(f));
  assert.ok(files.includes('engine/src/rigid.js'), files.join(' '));
  for (const f of files) assert.doesNotMatch(readFileSync(join(out3, f), 'utf8'), /probe|STAGES/, f);
});

test('ciframes: the thread clock is read from once it is set, not from the 0 it says before', async () => {
  const says = [0, 0, 0, 286.7, 293.4];
  assert.equal(await clockSet(async () => says.shift()!, 1), 286.7);
  assert.deepEqual(says, [293.4]);
});

// The frame times CI keeps: a short run of bench/ciframes.ts in a headless browser measures every
// scene it names, each with frames and the work in them.
test('ciframes: a 2D scene, a 3D one and the Standard proof levels each give frame times in a headless browser', { skip: findChrome() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const r = await ciframes(1);
  assert.equal(r.skipped, undefined);
  assert.deepEqual(r.scenes.map((s) => s.scene), FRAME_SCENES.map((s) => s.scene));
  for (const s of r.scenes) {
    // How many frames a second the browser gives is the shared machine's (8 on a busy macOS runner);
    // that the player's loop takes every one of them, and enough to measure, is ours.
    assert.equal(s.taken, s.offered, JSON.stringify(s));
    assert.ok(s.frames >= LEAST, JSON.stringify(s));
    assert.ok(s.cpuMedian > 0 && s.cpuP99 >= s.cpuMedian && s.frameMedian > 0, JSON.stringify(s));
  }
  // In every scene, and so in the third-person demo (PARITY "A third-person demo at 60 fps"), the
  // engine's own work in a frame fits in a 60 fps frame: the CPU time its page's main thread used, which
  // other programs on the machine do not add to (by the clock, 2 ms of work took 24 on a busy one).
  // The time between frames is the shared machine's software GPU and is kept in the record, not
  // held here.
  for (const s of r.scenes) assert.ok(s.thread > 0 && s.thread < 1000 / 60, `${s.scene}: ${s.thread} ms of work per frame`);
});
