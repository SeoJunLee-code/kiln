// What goes through what (the component `pass`, the part `pass`): an entity lists names and #tags, and it and they do not
// block, push or carry each other; everything else blocks as before. The same words mean the same with no backend (movers,
// solids, tiles, crates, nav) and in a world with one, for rigid bodies too, on every backend. Headless and a built page reach the same state, pinned for every OS. A game without the word carries none of it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { restore, save } from '../src/net.ts';
import { loadBackend } from '../src/physics.ts';
import { run as judged } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { host, openSite } from './site.ts';

const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
/** The backends whose rigid bodies can have `pass`. */
const BACKENDS = ['box2d', 'box3d', ...(existsSync(root('backends/rapier/node_modules')) ? ['rapier'] : [])];
const noRapier = BACKENDS.includes('rapier') ? false : 'needs npm ci --prefix backends/rapier';
const noBrowser = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { for (const b of BACKENDS) await loadBackend(b); if (!noBrowser) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!noBrowser) await browser.close(); });

const at = (w: World, n: string): { x: number; y: number } => { const p = w.get(w.ids.get(n)!, 'pos')!; return { x: (p.x as number) / 65536, y: (p.y as number) / 65536 }; };
const run = (text: string, ticks: number, each?: (w: World, t: number) => void): World => {
  const w = parseScene(text).world;
  for (let t = 0; t < ticks; t++) { each?.(w, t); step(w); }
  return w;
};
const near = (a: number, b: number, what: string, by = 0.05): void => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);

test('pass: a gate and a tile map let through who they list, whichever side says it, and stop the rest', () => {
  const movers = (g: string, h = ''): string => `entity g\n  pos 0 1\n  box 1 1\n  vel 6\n  tag ghost\n${g}entity h\n  pos 0 1\n  box 1 1\n  vel 6\n${h}`;
  const gate = (more: string): string => `entity gate\n  pos 5 0\n  box 1 4\n  solid\n${more}`;
  const map = (more: string): string => `entity gate\n  pos 0 0\n  tiles\n    .....#\n    .....#\n    .....#\n${more}`;
  for (const wall of [gate, map]) {
    for (const [mine, its] of [['  pass #ghost\n', ''], ['  pass h2,g\n', ''], ['', '  pass gate\n']]) {
      const w = run(wall(mine) + movers(its), 90);
      assert.deepEqual([at(w, 'g').x, at(w, 'h').x], [9, 4], `${wall(mine)}${its}`);
    }
    assert.equal(at(run(wall('') + movers(''), 90), 'g').x, 4);
  }
});

test('pass: a moving solid neither pushes nor carries it, a crate goes through what it lists', () => {
  const w = run(`entity s\n  pos 0 0\n  box 1 4\n  vel 3\n  solid\nentity g\n  pos 3 1\n  box 1 1\n  vel\n  pass s\nentity h\n  pos 3 1\n  box 1 1\n  vel\n`, 90);
  assert.deepEqual([at(w, 'g').x, at(w, 'h').x], [3, 5.5]);
  const lift = run(`world hz=60 gravity=0,20\nentity floor\n  pos -5 10\n  box 20 1\n  solid\nentity s\n  pos 0 5\n  box 8 1\n  vel\n  solid\n  pace y 2 5 2\nentity g\n  pos 1 1\n  box 1 1\n  vel\n  body\n  pass s\nentity h\n  pos 4 1\n  box 1 1\n  vel\n  body\n`, 90);
  assert.equal(at(lift, 'g').y, 9);
  assert.equal(at(lift, 'h').y, at(lift, 's').y - 1);
  const crates = (more: string): World => run(`entity c\n  pos 3 0\n  box 1 1\n  solid\n  push\n${more}entity wall\n  pos 5 -2\n  box 1 5\n  solid\nentity h\n  pos 0 0\n  box 1 1\n  vel 3\n`, 90);
  assert.deepEqual([at(crates('  pass wall\n'), 'c').x, at(crates('  pass wall\n'), 'h').x], [5, 4]);
  assert.deepEqual([at(crates(''), 'c').x, at(crates('  pass h\n'), 'c').x, at(crates('  pass h\n'), 'h').x], [4, 3, 4]);
});

test('pass: given by a script before the move, it counts in that same tick', () => {
  const w = parseScene('entity a\n  pos 0 0\n  box 1 1\n  vel 60\nentity b\n  pos 1 0\n  box 1 1\n  solid\n').world;
  w.pre.push((v) => { if (!v.tick) v.add(v.ids.get('a')!, 'pass', { what: 'b' }); });
  step(w);
  assert.equal(at(w, 'a').x, 1);
});

test('pass: a nav walker plans through what it goes through, another of the same size round it', () => {
  for (const mesh of ['', ' mesh=1']) {
    const w = run(`entity wall\n  pos 5 -6\n  box 1 12\n  solid\n  pass #ghost\nentity goal\n  pos 10 0\n  box 1 1\nentity h\n  pos 0 0\n  box 0.8 0.8\n  vel\n  nav goal 4${mesh}\nentity g\n  pos 0 0\n  box 0.8 0.8\n  vel\n  tag ghost\n  nav goal 4${mesh}\n`, 110);
    assert.ok(at(w, 'g').x > 6 && Math.abs(at(w, 'g').y) < 0.5, `through${mesh}: ${JSON.stringify(at(w, 'g'))}`);
    assert.ok(at(w, 'h').x < 5 && Math.abs(at(w, 'h').y) > 2, `round${mesh}: ${JSON.stringify(at(w, 'h'))}`);
  }
});

const HEAP = (b: string): string => `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -10 10\n  box 30 1\n  solid\nprefab foe\n  box 1 1\n  rigid\n  tag foe\n  pass #foe\n`
  + [0, 1, 2].map((i) => `entity e${i}\n  pos 0 ${5 - 2 * i}\n  like foe\nentity k${i}\n  pos 8 ${5 - 2 * i}\n  box 1 1\n  rigid\n`).join('');
const SHOTS = (b: string): string => `world hz=60 gravity=0,0 physics=${b}\nentity hero\n  pos 0 0\n  box 1 1\n  vel\nentity foe\n  pos 8 0\n  box 1 1\n  vel\nentity mine\n  pos -3 0.2\n  box 0.2 0.2\n  rigid ball ccd=1\n  vel 20\n  pass hero\nentity yours\n  pos -3 0.6\n  box 0.2 0.2\n  rigid ball ccd=1\n  vel 20\n  pass foe\n`;
const FLOORS = (b: string): string => `world hz=60 gravity=0,20 physics=${b}\nentity m\n  pos 0 10\n  tiles\n    ########\nentity low\n  pos -10 20\n  box 40 1\n  solid\nentity c\n  pos 2 9\n  box 1 1\n  rigid\n  tag crate\nentity d\n  pos 5 9\n  box 1 1\n  rigid\n`;

test('pass: rigid bodies go through what they list and are stopped by the rest', () => {
  for (const b of BACKENDS) {
    // Three foes fall in one place and lie in each other on the floor; three crates stand on one another.
    const heap = run(HEAP(b), 240);
    for (let i = 0; i < 3; i++) { near(at(heap, `e${i}`).y, 9, `${b} foe ${i}`); near(at(heap, `k${i}`).y, 7 + i - 2 * (i - 1), `${b} crate ${i}`); }
    // A shot goes through who fired it and is stopped by the other.
    const shots = run(SHOTS(b), 60);
    assert.ok(at(shots, 'mine').x > 7 && at(shots, 'mine').x < 8, `${b}: ${at(shots, 'mine').x}`);
    assert.ok(at(shots, 'yours').x < 0, `${b}: ${at(shots, 'yours').x}`);
    // A walker goes through the crate it lists and is stopped by the other.
    const walk = run(`world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -10 10\n  box 40 1\n  solid\nentity c\n  pos 3 9\n  box 1 1\n  rigid\nentity g\n  pos 0 9\n  box 1 1\n  vel 4\n  body\n  pass c\nentity k\n  pos 13 9\n  box 1 1\n  rigid density=9999\nentity h\n  pos 10 9\n  box 1 1\n  vel 4\n  body\n`, 90);
    near(at(walk, 'g').x, 6, `${b} walker`); near(at(walk, 'c').x, 3, `${b} crate walked through`); near(at(walk, 'h').x, 12, `${b} walker stopped`);
  }
});

test('pass: given to tiles while a crate sleeps on them, the crate falls through; taken away, the next one is held', () => {
  for (const b of BACKENDS) {
    const w = run(FLOORS(b), 700, (v, t) => {
      if (t === 400) { v.add(v.ids.get('m')!, 'pass', { what: '#crate' }); }
      if (t === 550) { v.drop(v.ids.get('m')!, 'pass'); const p = v.get(v.ids.get('c')!, 'pos')!; p.x = 2 * 65536; p.y = 6 * 65536; }
      if (t === 549) near(at(v, 'c').y, 19, `${b} fell`);
    });
    near(at(w, 'c').y, 9, `${b} held again`); near(at(w, 'd').y, 9, `${b} never fell`);
  }
});

test('pass: a world saved and put back goes on to the same state, groups and all', () => {
  for (const b of BACKENDS) {
    const shoot = (w: World, t: number): void => {
      if (t % 20 !== 5) return;
      const id = w.spawn(`shot${t}`);
      w.add(id, 'pos', { x: -4 * 65536, y: 8 * 65536, z: 0 }); w.add(id, 'box', { w: 19660, h: 19660, d: 65536 });
      w.add(id, 'rigid', { shape: 'ball', density: 65536, bounce: 0, friction: 32768, damp: 0, spin: 0, ccd: 0 });
      w.add(id, 'vel', { x: 12 * 65536, y: 0, z: 0 });
      w.add(id, 'pass', { what: t % 40 === 5 ? '#foe' : 'k0,k1' });
    };
    const w = parseScene(HEAP(b)).world;
    let snap: ReturnType<typeof save> | undefined;
    const go = (from: number, to: number): string => { for (let t = from; t < to; t++) { if (t === 70 && !snap) snap = save(w); shoot(w, t); step(w); } return hash(w); };
    const once = go(0, 160);
    restore(w, snap!);
    assert.equal(go(70, 160), once, b);
  }
});

test('pass: more kinds than a backend tells apart is said, not guessed', { skip: noRapier }, () => {
  const many = (n: number, b: string): string => `world hz=60 gravity=0,20 physics=${b}\n` + Array.from({ length: n }, (_, i) => `entity r${i}\n  pos ${2 * i} 0\n  box 1 1\n  rigid\n  pass r${(i + 1) % n}\n`).join('');
  run(many(15, 'rapier'), 2);
  assert.throws(() => run(many(16, 'rapier'), 2), (e: { diags?: { code: string; msg: string }[] }) => e.diags?.[0].code === 'K141' && /more than 15 kinds of bodies/.test(e.diags[0].msg));
});

test('pass: a run that lists more kinds over its time than a backend tells apart at once goes on', () => {
  for (const b of BACKENDS) {
    // Every tick the ghost is of a new kind, which the gate lists; the crate, on the gate too, is of none and stays up.
    const text = `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -10 20\n  box 40 1\n  solid\nentity gate\n  pos 0 10\n  box 9 1\n  solid\n  pass #t\nentity ghost\n  pos 1 5\n  box 1 1\n  rigid\n  tag t\nentity crate\n  pos 6 9\n  box 1 1\n  rigid\n`;
    const w = parseScene(text).world, id = (n: string): number => w.ids.get(n)!;
    let snap: ReturnType<typeof save> | undefined;
    const go = (from: number, to: number): string => {
      for (let t = from; t < to; t++) {
        if (t === 100 && !snap) snap = save(w);
        w.add(id('ghost'), 'tag', { name: `t${t}` }); w.add(id('gate'), 'pass', { what: `#t${t}` });
        step(w);
      }
      return hash(w);
    };
    const once = go(0, 200);
    near(at(w, 'ghost').y, 19, `${b} ghost`); near(at(w, 'crate').y, 9, `${b} crate`);
    restore(w, snap!);
    assert.equal(go(100, 200), once, b);
  }
});

test('pass: check says how to write a name that is a #tag, a tag nothing has, a pair that never blocked, and Godot\'s words', async () => {
  const warn = (await command('check', { scene: 'prefab shot\n  box 1 1\n  pass foe\nentity a\n  pos 0 0\n  box 1 1\n  solid\n  tag foe\n  pass hero,foe\nentity hero\n  pos 3 0\n  box 1 1\n  vel\n  pass #coin,#fo\nentity c\n  pos 5 0\n  box 1 1\n  tag coin\n' })).text;
  assert.match(warn, /^W K386 .*pass on 'shot' lists 'foe', but no entity has that name.*write 'pass #foe'/m);
  assert.match(warn, /^W K386 .*pass on 'a' lists 'foe'.*write 'pass hero,#foe'/m);
  assert.match(warn, /^W K386 .*pass on 'hero' lists '#coin', but neither is solid/m);
  assert.match(warn, /^W K386 .*pass on 'hero' lists '#fo', but no entity has that tag.*did you mean '#foe'/m);
  assert.equal(warn.match(/K386/g)!.length, 4);
  for (const word of ['layer', 'mask', 'collision_mask', 'ignore']) assert.match((await command('check', { scene: `entity a\n  pos 0 0\n  ${word} 2\n` })).text, /K102 .*a tag is the layer: 'pass #TAG'/);
});

test('pass: up to 63 kinds on Box2D and Box3D, and a body asleep on one falls when that one lets it through', () => {
  for (const b of ['box2d', 'box3d']) {
    const many = (n: number): string => `world hz=60 gravity=0,20 physics=${b}\n` + Array.from({ length: n }, (_, i) => `entity r${i}\n  pos ${2 * i} 9\n  box 1 1\n  rigid\n  pass r${(i + 1) % n}\n`).join('');
    // r33 comes down on r34, which it lists (past the 32 that one half of a filter holds), and r50 on r52, which it does not.
    const put = (s: string, n: number, x: number, y: number): string => s.replace(`entity r${n}\n  pos ${2 * n} 9\n`, `entity r${n}\n  pos ${x} ${y}\n`);
    const w = run(put(put(`${many(63)}entity floor\n  pos -10 10\n  box 200 1\n  solid\n`, 33, 68, 5), 50, 104, 5), 120);
    near(at(w, 'r33').y, 9, `${b} r33 into r34`); near(at(w, 'r50').y, 8, `${b} r50 on r52`);
    // The 64th kind is one too many.
    assert.throws(() => run(many(64), 2), (e: { diags?: { code: string; msg: string }[] }) => e.diags?.[0].code === 'K141' && /more than 63 kinds of bodies/.test(e.diags[0].msg), b);
    // One crate asleep on another: the lower one lists it, and it wakes and falls to the floor, into the lower one.
    const pile = `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -10 10\n  box 40 1\n  solid\nentity low\n  pos 0 9\n  box 1 1\n  rigid\nentity top\n  pos 0 8\n  box 1 1\n  rigid\n`;
    const v = run(pile, 500, (u, t) => { if (t === 300) { near(at(u, 'top').y, 8, `${b} on top`); u.add(u.ids.get('low')!, 'pass', { what: 'top' }); } });
    near(at(v, 'top').y, 9, `${b} fell`);
  }
});

test('pass: two whole scenes keep their promises, and the end states are pinned for every OS', () => {
  // gate: ghosts through a gate, a guard stopped by it, the hero through a hedge. ghosts: the same with walkers that plan (nav).
  for (const [name, want] of [['gate', 'a872fcb1'], ['ghosts', 'fa4c02b6']]) {
    const [text, input] = ['kiln', 'input'].map((x) => readFileSync(root(`tests/fixtures/pass/${name}.${x}`), 'utf8')), r = judged(text, { input });
    assert.ok(r.ok, r.expects.filter((e) => !e.ok).map((e) => `${e.text}: ${e.note}`).join('\n'));
    assert.equal(r.hash, want, name);
  }
  if (!noRapier) assert.equal(judged(HEAP('rapier'), { ticks: 240 }).hash, '28b13e66');
  for (const [b, want] of [['box2d', 'da8c1ea0'], ['box3d', 'fbeba8dc']]) assert.equal(judged(HEAP(b), { ticks: 240 }).hash, want, b);
});

test('pass: a built game carries it only when a scene or script names it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pass-')), scene = (more: string): string => `entity a\n  pos 0 0\n  box 1 1\n  solid\n${more}entity hero\n  pos 3 0\n  box 1 1\n  vel\n`;
  const sim = (name: string, text: string): string => { writeFileSync(join(dir, `${name}.kiln`), text); build(join(dir, `${name}.kiln`), join(dir, name)); return readFileSync(join(dir, name, 'engine/src/sim.js'), 'utf8') + readFileSync(join(dir, name, 'engine/src/world.js'), 'utf8'); };
  assert.doesNotMatch(sim('without', scene('')), /["']pass["']|passes/);
  assert.match(sim('with', scene('  pass hero\n')), /passes/);
  writeFileSync(join(dir, 's.ts'), "export default (k) => { k.system((w) => { w.add(0, 'pass', { what: 'hero' }); }); };\n");
  assert.match(sim('script', `use ./s.ts\n${scene('')}`), /passes/);
});

test('browser: a built game with pass reaches the headless hash, without a backend and on Rapier', { skip: noBrowser }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pass-')), out = join(dir, 'site');
  for (const [name, text] of [['plain', readFileSync(root('tests/fixtures/pass/ghosts.kiln'), 'utf8')], ...BACKENDS.map((b) => [b, HEAP(b)])]) {
    writeFileSync(join(dir, 'g.kiln'), text);
    build(join(dir, 'g.kiln'), join(out, name));
    const site = await host(join(out, name), false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen', { width: 640, height: 400 });
      assert.equal(await page.eval<string>('kiln.runTo(150)'), judged(text, { ticks: 150 }).hash, name);
      assert.deepEqual(page.errors(), [], name);
    } finally { site.close(); }
  }
});
