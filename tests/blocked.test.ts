// What stopped a mover on each side (the component `blocked`, the part `blocked`; Godot's is_on_wall and get_slide_collision): the
// engine writes the name each tick. Held for solids, tiles, crates, rigid bodies, several at once, slopes and steps, for a state
// saved and put back, for the kernel and the general way alike, and in a built page.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { parseExpects } from '../src/expect.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { restore, save } from '../src/net.ts';
import { loadBackend } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { host, openSite } from './site.ts';

const F = 65536, SIDES = ['left', 'right', 'up', 'down', 'back', 'front'], noBrowser = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { for (const b of ['box2d', 'box3d']) await loadBackend(b); if (!noBrowser) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!noBrowser) await browser.close(); });

const thing = (name: string, pos: string, box: string, more = '  solid\n'): string => `entity ${name}\n  pos ${pos}\n  box ${box}\n${more}`;
const mover = (pos: string, vel: string, more = ''): string => thing('me', pos, '1 1', `  vel ${vel}\n  blocked\n${more}`);
/** The sides of `me` that something stops, as `right=wall`; in the order left, right, up, down, back, front. */
const sides = (w: World, who = 'me'): string => { const t = w.get(w.ids.get(who)!, 'blocked')!; return SIDES.filter((k) => t[k]).map((k) => `${k}=${t[k]}`).join(' '); };
/** Runs with `me` always trying to go at `vel`, as one that a key drives. */
const drive = (text: string, ticks: number, vel?: number[]): World => {
  const w = parseScene(text).world, id = w.ids.get('me')!;
  if (vel) w.pre.push((v) => { const q = v.get(id, 'vel')!; if (vel[0]) q.x = vel[0] * F; if (vel[1]) q.y = vel[1] * F; if (vel[2]) q.z = vel[2] * F; });
  for (let t = 0; t < ticks; t++) step(w);
  return w;
};

test('blocked: each of the six sides names what stops it there, and no other side says anything', () => {
  const at = { left: '-3 0 0', right: '3 0 0', up: '0 -3 0', down: '0 3 0', back: '0 0 -3', front: '0 0 3' };
  const room = Object.entries(at).map(([k, p]) => thing(`w${k}`, p, '1 1 1')).join('');
  for (const [k, v] of Object.entries({ left: [-4, 0, 0], right: [4, 0, 0], up: [0, -4, 0], down: [0, 4, 0], back: [0, 0, -4], front: [0, 0, 4] })) {
    assert.equal(sides(drive(room + mover('0 0 0', '0 0 0'), 10, v)), '', `${k}, on the way`);
    assert.equal(sides(drive(room + mover('0 0 0', '0 0 0'), 60, v)), `${k}=w${k}`);
  }
});

test('blocked: it is what stops it this tick: beside a wall but not going there, a side is empty; on the ground down stays', () => {
  const room = `world gravity=0,20\n${thing('floor', '-9 1', '30 1')}${thing('wall', '3 -4', '1 5')}`;
  assert.equal(sides(drive(room + mover('0 0', '', '  body\n'), 60, [4, 0, 0])), 'right=wall down=floor');
  // Thrown at it once: said in the tick it hits, which is the 31st (2 units at 4 a second), and not after.
  assert.deepEqual([30, 31, 32].map((t) => sides(drive(room + mover('0 0', '4 0', '  body\n'), t))), ['down=floor', 'right=wall down=floor', 'down=floor']);
  // In the air nothing, against a ceiling up.
  assert.equal(sides(drive(room + mover('0 -3', '', '  body\n'), 5)), '');
  assert.match(sides(drive(`${thing('roof', '0 -2', '1 1')}${mover('0 0', '0 -4')}`, 16)), /^up=roof$/);
});

test('blocked: a tile says its map, of several things the lowest id, a crate that is pushed is named and so is what stops it', () => {
  const map = (n: string, x: number): string => `entity ${n}\n  pos ${x} -2\n  tiles\n    #.\n    #.\n    #.\n    #.\n`;
  assert.equal(sides(drive(map('far', 9) + map('m', 3) + mover('0 0', ''), 60, [4, 0, 0])), 'right=m');
  assert.equal(sides(drive(`entity m\n  pos 3 0 -2\n  tiles plane=xz\n    #.\n    #.\n    #.\n    #.\n${mover('0 0 0', '')}`, 60, [4, 0, 0])), 'right=m');
  // Of two maps in one place, one of which it goes through, the other stops it.
  assert.equal(sides(drive(map('ghostly', 3).replace('  tiles', '  pass me\n  tiles') + map('m', 3) + mover('0 0', ''), 60, [4, 0, 0])), 'right=m');
  const pair = (a: string, b: string): string => thing(a, '3 -0.5', '1 1') + thing(b, '3 0.5', '1 1') + mover('0 0', '');
  assert.equal(sides(drive(pair('a', 'b'), 60, [4, 0, 0])), 'right=a');
  assert.equal(sides(drive(pair('b', 'a'), 60, [4, 0, 0])), 'right=b');
  const crate = thing('crate', '3 0', '1 1', '  solid\n  push\n') + thing('wall', '6 -1', '1 3') + mover('0 0', '');
  for (const t of [40, 50, 120]) assert.equal(sides(drive(crate, t, [4, 0, 0])), 'right=crate', `tick ${t}`);
});

test('blocked: a one-way ledge is said from above alone, a slope under it and a step it takes down as the ground', () => {
  const ledge = `world gravity=0,20\n${thing('ledge', '-1 0', '3 0.5', '  solid\n  oneway\n')}`;
  assert.equal(sides(drive(ledge + mover('0 -2', '', '  body\n'), 60)), 'down=ledge');
  for (let t = 5; t < 14; t++) assert.equal(sides(drive(ledge + mover('0 1', '0 -14', '  body\n'), t)), '');
  const hill = `world gravity=0,20\n${thing('hill', '0 0', '8 4', '  solid\n  poly 0,4,8,0,8,4\n')}`;
  assert.match(sides(drive(hill + mover('5 -3', '', '  body step=0.5\n'), 90)), /down=hill/);
  const stairs = `world gravity=0,20\n${thing('high', '0 0', '3 1')}${thing('low', '3 0.4', '9 1')}`;
  const w = parseScene(stairs + mover('1 -1', '4 0', '  body step=0.5\n')).world, on: string[] = [];
  for (let t = 0; t < 60; t++) { step(w); const s = sides(w); if (t && on.at(-1) !== s) on.push(s); }
  assert.deepEqual(on, ['down=high', 'down=low']);
});

test('blocked: a rigid body that stops a mover is named, the same with Box2D and Box3D; on a rigid body the run stops, for now', () => {
  for (const b of ['box2d', 'box3d']) {
    const text = `world hz=60 gravity=0,20 physics=${b}\n${thing('floor', '-9 1', '30 1')}${thing('block', '3 0', '1 1', '  rigid density=9999\n')}`;
    // (It gets there in tick 59 or 60, by which hundredth of a millimetre the backend set the block down at.)
    assert.equal(sides(drive(text + mover('0 0', '', '  body\n'), 64, [2, 0, 0])), 'right=block down=floor', b);
    assert.equal(sides(drive(text + mover('3 -3', '', '  body\n'), 60)), 'down=block', b);
    assert.throws(() => drive(`${text}${thing('me', '0 -3', '1 1', '  rigid\n  blocked\n')}`, 1), /K143 .*'me' is rigid: blocked cannot say .* yet/);
  }
});

test('blocked: a state saved, or written as text, goes on alike, and the moves are those of the scene without it', () => {
  const text = `world gravity=0,20\n${thing('floor', '-9 1', '30 1')}${thing('wall', '3 -4', '1 5')}${mover('0 -2', '2 0', '  body\n  bounce 0.9\n')}`;
  const w = parseScene(text).world;
  let snap: ReturnType<typeof save> | undefined, there = parseScene(text).world;
  const seen: string[] = [], again: string[] = [];
  for (let t = 0; t < 200; t++) { if (t === 77) { snap = save(w); there = parseScene(serialize(w)).world; } step(w); if (t >= 77) seen.push(sides(w) + hash(w)); }
  for (let t = 77; t < 200; t++) { step(there); assert.equal(hash(there), seen[t - 77].slice(-8), `text, tick ${t}`); }
  restore(w, snap!);
  for (let t = 77; t < 200; t++) { step(w); again.push(sides(w) + hash(w)); }
  assert.deepEqual(again, seen);
  const bare = parseScene(text.replace('  blocked\n', '')).world;
  for (let t = 0; t < 200; t++) step(bare);
  assert.deepEqual({ ...bare.get(bare.ids.get('me')!, 'pos') }, { ...w.get(w.ids.get('me')!, 'pos') });
});

test('blocked: a crowd the kernel would take says the same as each mover on its own way', () => {
  let text = `world gravity=0,20\n${thing('floor', '-5 8', '200 1')}`;
  for (let i = 0; i < 60; i++) text += `${i % 3 ? '' : thing(`w${i}`, `${i * 3 + 2} 4`, '0.5 4')}entity m${i}\n  pos ${i * 3} 2\n  box 1 1\n  vel ${(i % 5) - 2}\n  body\n  bounce 0.8\n  blocked\n`;
  const go = (k: boolean): string => {
    probe.kernel = k;
    try { const w = parseScene(text).world, out: string[] = []; for (let t = 0; t < 120; t++) { step(w); out.push(w.query('blocked').map((id) => sides(w, w.names[id]!)).join('|')); } return `${out.join('\n')}${hash(w)}`; } finally { probe.kernel = undefined; }
  };
  const a = go(true);
  assert.equal(a, go(false));
  assert.match(a, /right=w\d+/); assert.match(a, /left=w\d+/); assert.match(a, /down=floor/);
});

test('blocked: check says where it does nothing, and where the run would stop', async () => {
  const said = async (scene: string): Promise<string> => (await command('check', { scene })).text;
  assert.match(await said(thing('a', '0 0', '1 1', '  solid\n  blocked\n')), /K389 .*'a', which is solid, says nothing/);
  assert.match(await said(thing('a', '0 0', '1 1', '  blocked\n')), /K389 .*'a', which has no vel, says nothing/);
  assert.match(await said(`world physics=box2d\n${thing('a', '0 0', '1 1', '  rigid\n  blocked\n')}`), /K389 .*'a' is rigid, .* the run stops there/);
  assert.doesNotMatch(await said(mover('0 0', '1 0')), /K389/);
  assert.match(await said(mover('0 0', '1 0') + thing('none', '5 0', '1 1')), /K389 .*reads none as nothing in the way, and an entity here is called none/);
  // An expect that fails says none too, and what was there where none was asked for.
  const played = run(`${thing('wall', '3 0', '1 1')}${mover('0 0', '4 0')}expect at 5 me.blocked.right == wall\nexpect at 31 me.blocked.right == none\n`, { ticks: 40 });
  assert.deepEqual(played.expects.map((e) => e.note), ['actual none', 'actual wall']);
});

test('blocked: what a script made stands in the way by its name; one it called none is not taken for nothing', () => {
  for (const name of ['wall', 'none']) {
    const w = drive(`${mover('0 0', '')}`, 0, [4, 0, 0]), id = w.spawn(name);
    w.add(id, 'pos', { x: 2 * F, y: 0, z: 0 }); w.add(id, 'box', { w: F, h: F, d: F }); w.add(id, 'solid', {});
    for (let t = 0; t < 60; t++) step(w);
    assert.equal(sides(w), `right=${name}`);
    const [e] = parseExpects([{ line: 1, text: 'at 60 me.blocked.right == none' }], w);
    assert.equal(e.val, '', 'so that a name, whatever it is, is not it');
  }
});

const GAME = `world hz=60 gravity=0,20
use ./turn.ts
${thing('floor', '-9 8', '40 1')}${thing('a', '-5 4', '1 4')}entity b
  pos 9 5
  tiles
    #
    #
    #
${thing('crate', '3 7', '1 1', '  solid\n  push\n')}${mover('0 7', '3 0', '  body\n  walks\n')}expect at 20 me.blocked.right == none
expect at 45 me.blocked.right == crate
expect at 45 me.blocked.right != none
expect at 45 me.blocked.left == ""
`;
const TURN = `export default (k) => {
  k.component('walks', 'turns round at a wall', [{ name: 'way', type: 'int', def: 1 }, { name: 'turns', type: 'int', def: 0 }]);
  k.system((w) => { for (const id of w.query('walks')) {
    const s = w.get(id, 'walks'), t = w.get(id, 'blocked');
    if (s.way > 0 ? t.right : t.left) { if (w.tick % 50 === 0) { s.way = -s.way; s.turns += 1; } }
    w.get(id, 'vel').x = s.way * k.fx(3);
  } });
};
`;
const PINNED = '8d7fe299';

test('blocked: an expect and a script read it alike; one state for every OS and in a built page, which carries the part only where it is used', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-blocked-')), file = join(dir, 'g.kiln');
  writeFileSync(file, GAME); writeFileSync(join(dir, 'turn.ts'), TURN);
  const { world: w, ok, hash: end } = run(GAME, { ticks: 400, file, mods: await loadMods(GAME, file) });
  assert.ok(ok, 'the expect in it');
  assert.ok((w.get(w.ids.get('me')!, 'walks')!.turns as number) > 1);
  assert.equal(end, PINNED);
  assert.ok(build(file, join(dir, 'out')).parts.includes('blocked'));
  if (!noBrowser) {
    const site = await host(join(dir, 'out'), false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen', { width: 640, height: 400 });
      assert.equal(await page.eval<string>('kiln.runTo(400)'), PINNED);
      assert.deepEqual(page.errors(), []);
    } finally { site.close(); }
  }
  const bare = mkdtempSync(join(tmpdir(), 'kiln-blocked-'));
  writeFileSync(join(bare, 'b.kiln'), thing('a', '0 0', '1 1'));
  assert.ok(!build(join(bare, 'b.kiln'), join(bare, 'out')).parts.includes('blocked'));
  for (const f of ['world', 'sim']) assert.doesNotMatch(readFileSync(join(bare, `out/engine/src/${f}.js`), 'utf8'), /\bblocked\b|stoppedBy/);
});
