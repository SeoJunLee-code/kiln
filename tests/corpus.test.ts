// The regression corpus (C0): some 600 games of seven kinds made from seeds, and change requests
// made on them (tests/corpusgen.ts). For each: check passes (or, for a change that breaks the
// scene, fails with the code it should); the edition is what its features need; what it did
// (state hash, expects, what solve found) is what tests/corpus.record says, on every OS CI runs;
// read back from its text, or restored from a save, in the middle of a run, it goes on the same;
// a won solve replays to its goals; and each change keeps what it should of the scene it changed.
// After an intended change: node scripts/corpus.ts --write, and say why in the commit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { restore, save } from '../src/net.ts';
import { run } from '../src/run.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { applySets, parseSets } from '../src/set.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { CHANGES, GENRES, corpus } from './corpusgen.ts';
import type { Case } from './corpusgen.ts';
import { RAPIER, evaluate, fileOf, inputsOf } from './corpusrun.ts';
import type { Done } from './corpusrun.ts';

const cases = corpus().filter((c) => RAPIER || !c.rapier);
const inputs = inputsOf(corpus());
const byName = new Map(cases.map((c) => [c.name, c]));
const done = new Map<string, Done>();
// Every case is run once, here, and the tests below read what came of it.
// The state at every tick is kept only where a change is compared tick by tick with its base.
const traced = new Set(cases.filter((c) => c.keep === 'hash').flatMap((c) => [c.name, c.base!]));
const ready = (async () => { for (const c of cases) done.set(c.name, await evaluate(c, inputs.get(c.name), traced.has(c.name))); })();

/** The features that lift a scene above Lite (src/edition.ts): a lamp, a turned box in 3D, a hunter that finds its way, rigid bodies. */
const STANDARD = ['light', 'ramp', 'nav', 'rigid'];
/** Up to three failures, each with the case's name. */
function none(what: string, bad: string[]): void {
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} cases: ${what}`);
}
/** An entity's block of a serialized world, by name; the state line (overlaps by id) is left out. */
function blocks(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of text.split(/^(?=entity )/m).slice(1)) out.set(b.slice(7, b.indexOf('\n')), b.replace(/^state .*\n?/m, ''));
  return out;
}
/** Plays the scene from its text to `end`; at tick `at` it calls `then`, which may hand back another world to go on with. */
async function play(text: string, file: string, input: string, end: number, at = -1, then?: (w: World) => World): Promise<World> {
  // A scene's scripts are loaded once and given to each world it plays in (one read back from text too).
  const mods = /^use /m.test(text) ? await loadMods(text, file) : { pre: [], post: [] };
  const mod = (w: World): World => { w.pre = mods.pre; w.post = mods.post; return w; };
  let w = mod(parseScene(text, file).world);
  const script = parseInput(input);
  while (w.tick < end) {
    if (w.tick === at && then) w = mod(then(w));
    step(w, script);
  }
  return w;
}

test('corpus: hundreds of cases, of every kind, feature and change', async () => {
  const all = corpus();
  assert.ok(all.length >= 500, `${all.length} cases`);
  for (const g of GENRES) assert.ok(all.filter((c) => c.genre === g && !c.base).length >= 32, `${g}: too few`);
  for (const k of CHANGES) assert.ok(all.filter((c) => c.change === k).length >= 10, `change ${k}: too few`);
  // Each feature in some cases and not in others, so a fault can be laid at its door.
  const feats = new Map<string, number>();
  for (const c of all) if (!c.base) for (const f of c.features) feats.set(f, (feats.get(f) ?? 0) + 1);
  for (const [f, n] of feats) assert.ok(n >= 4 && n <= all.length - 4, `feature ${f} in ${n} cases`);
  // The same text from the same seed: a case is its name.
  assert.deepEqual(corpus().map((c) => c.scene), all.map((c) => c.scene));
  assert.equal(new Set(all.map((c) => c.name)).size, all.length, 'two cases share a name');
});

test('corpus: every case does what tests/corpus.record says (state hash, expects, solve)', { timeout: 600000 }, async () => {
  await ready;
  const want = new Map(readFileSync(new URL('./corpus.record', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n').map((l) => [l.split(' ')[0], l]));
  const bad = cases.filter((c) => done.get(c.name)!.line !== want.get(c.name)).map((c) => `now ${done.get(c.name)!.line}\nwas ${want.get(c.name) ?? '(no line)'}`);
  none('differ from tests/corpus.record (node scripts/corpus.ts --write after an intended change)', bad);
  assert.equal(want.size, corpus().length, 'the record has lines for cases that are gone, or lacks some (node scripts/corpus.ts --write)');
});

test('corpus: an example plays as scripts/hashes.ts plays it, to the hash examples/HASHES has', async () => {
  await ready;
  const hashes = new Map(readFileSync(new URL('../examples/HASHES', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n').map((l) => [l.split(' ')[0], l.split(' ').slice(1, 3).join(' ')]));
  const ex = cases.filter((c) => c.genre === 'example' && !c.base);
  assert.equal(ex.length, hashes.size);
  none('example', ex.map((c) => [c.name, `${c.name.slice(8)}.kiln`, / (tick=\d+ hash=\w+)/.exec(done.get(c.name)!.line)?.[1]]).filter(([, f, got]) => hashes.get(f!) !== got).map(([n, f, got]) => `${n}: ${got}, HASHES says ${hashes.get(f!)}`));
});

test('corpus: check passes on every scene made and every change, but the ones that break it, with the code they should', async () => {
  await ready;
  none('check', cases.filter((c) => done.get(c.name)!.check !== (c.error ?? 'ok')).map((c) => `${c.name}: check=${done.get(c.name)!.check}, wanted ${c.error ?? 'ok'}`));
  none('the run stopped on an error', cases.filter((c) => / run=/.test(done.get(c.name)!.line)).map((c) => done.get(c.name)!.line));
  assert.ok(cases.filter((c) => c.error).length >= 10);
});

test('corpus: the edition is what the features need; a change that lifts it is refused under a Lite ceiling', async () => {
  await ready;
  // An example's own edition is tests/edition.test.ts's to say; a change made on it keeps it.
  const want = (c: Case): string | undefined => (c.genre === 'example' ? (c.base ? done.get(c.base)!.edition : undefined)
    : c.change === 'standard' || c.features.some((f) => STANDARD.includes(f)) ? 'standard' : 'lite');
  none('edition', cases.filter((c) => !c.error && want(c) && done.get(c.name)!.edition !== want(c)).map((c) => `${c.name}: ${done.get(c.name)!.edition}, wanted ${want(c)} (${c.features.join(',')})`));
  const bad: string[] = [];
  for (const c of cases.filter((x) => x.above)) {
    const r = await command('check', { scene: c.scene, file: fileOf(c), edition: c.above });
    if (r.code !== 2 || !/^E K140 /m.test(r.text)) bad.push(`${c.name}: ${r.text.trimEnd().split('\n').at(-1)}`);
  }
  none('lifted above Lite, and check --edition lite let it through', bad);
});

test('corpus: read back from its text, or restored from a save, in the middle of the run, a scene goes on the same', async () => {
  await ready;
  const bad: string[] = [];
  for (const c of cases) {
    const d = done.get(c.name)!;
    if (c.base || !d.run) continue;
    const end = d.run.world.tick, mid = Math.floor(end / 2) + (c.name.length % 7), file = fileOf(c);
    // From the text alone, to the tick the run ended: as run plays it.
    if (hash(await play(c.scene, file, d.input, end)) !== d.hash) { bad.push(`${c.name}: stepping from the text ends elsewhere than run`); continue; }
    // A physics backend's own state is not in the text (guide physics), so its scenes are only saved and restored.
    if (!c.rapier) {
      const back = await play(c.scene, file, d.input, end, mid, (w) => {
        const t = serialize(w), w2 = parseScene(t, file).world;
        if (serialize(w2) !== t) bad.push(`${c.name}: the text of tick ${mid} reads back as another text`);
        return w2;
      });
      if (hash(back) !== d.hash) bad.push(`${c.name}: read back from its text at tick ${mid}, it ends elsewhere`);
    }
    const restored = await play(c.scene, file, d.input, end, mid, (w) => {
      const snap = save(w), before = serialize(w), script = parseInput(d.input);
      for (let i = 0; i < 20; i++) step(w, script);
      restore(w, snap);
      if (serialize(w) !== before) bad.push(`${c.name}: the save of tick ${mid} restores as another state`);
      return w;
    });
    if (hash(restored) !== d.hash) bad.push(`${c.name}: restored at tick ${mid} after 20 ticks more, it ends elsewhere`);
  }
  none('round trip', bad);
});

test('corpus: an input solve found replays to every goal', async () => {
  await ready;
  const won = cases.filter((c) => done.get(c.name)!.solved);
  assert.ok(won.length >= 30, `only ${won.length} solved`);
  const bad: string[] = [];
  for (const c of won) {
    const r = run(c.scene, { input: done.get(c.name)!.solved, file: fileOf(c) });
    const open = r.expects.filter((e) => ['reach', 'gone', 'event'].includes(e.kind) && !e.ok);
    if (open.length) bad.push(`${c.name}: ${open.map((e) => e.text).join('; ')}`);
  }
  none('a won input misses a goal', bad);
});

test('corpus: each change keeps what it should of the scene it changed', async () => {
  await ready;
  const bad: string[] = [];
  for (const c of cases) {
    const d = done.get(c.name)!, b = c.base ? done.get(c.base) : undefined;
    if (!b?.run || !d.run || !c.keep) continue;
    const base = byName.get(c.base!)!;
    if (c.keep === 'hash') {
      const at = d.hashes!.findIndex((h, i) => h !== b.hashes![i]);
      if (at >= 0 || d.hashes!.length !== b.hashes!.length) bad.push(`${c.name}: layout and comments only, but the state parts at tick ${at}`);
    } else if (c.keep === 'renamed') {
      // The scene as it began (for reset:) is in the state too, written as a URI component.
      const name = (t: string): string => t.replace(new RegExp(`(?<![\\w.])${c.to}(?![\\w])`, 'g'), c.from!);
      const back = name(serialize(d.run.world)).replace(/origin=(\S+)/, (_, o: string) => `origin=${encodeURIComponent(name(decodeURIComponent(o)))}`);
      if (back !== serialize(b.run.world)) bad.push(`${c.name}: ${c.from} renamed ${c.to}, and the game ends otherwise`);
    } else if (c.keep === 'others') {
      const now = blocks(serialize(d.run.world)), was = blocks(serialize(b.run.world));
      for (const [name, text] of was) if (!c.free!.includes(name) && now.get(name) !== text) { bad.push(`${c.name}: ${name} ends otherwise:\n${was.get(name)}--- now:\n${now.get(name) ?? '(gone)'}`); break; }
    } else if (c.keep === 'set') {
      const { sets } = parseSets(c.set!);
      const w = await play(base.scene, fileOf(base), d.input, d.run.world.tick, 0, (w0) => { const e = applySets(w0, sets); if (e.length) bad.push(`${c.name}: ${e[0]}`); return w0; });
      if (hash(w) !== d.hash) bad.push(`${c.name}: '${c.set}' at tick 0 and the same change written in the scene end apart`);
    }
  }
  for (const c of cases.filter((x) => x.passes)) {
    const e = done.get(c.name)!.run?.expects.find((x) => `expect ${x.text}` === c.passes);
    if (!e?.ok) bad.push(`${c.name}: the rule it added did not do what it says: ${c.passes}`);
  }
  none('a change did more than it asked', bad);
});
