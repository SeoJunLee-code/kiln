// What a mover (a hero, a moving platform) does among 2D rigid bodies, in one run: the scenes of #325's six reviews.
// What main and four other versions gave, and why: docs/BOX2D-MOVERS-2026-12-22.ko.md.
//   node bench/physbench/movergate.ts [--physics box2d|rapier] [--runs 60] [--root DIR: another checkout's Kiln] [--only row|slow|rowload|carry|skim|push|rooms|joint|sleep] [--seed 0] [--list]
//   row    a hero walks right over 8 or 4 touching crates, put exactly on them, jumping up onto them, or dropped on them;
//          gravity 20-40, crate height 0.5-1.3, density 1 or 4. stuck: not moved 0.01 in the last 100 ticks, not at the
//          wall, feet above the floor; deep: more than 0.1 inside a crate at some tick (least overlap of the two boxes over
//          their four axes, the crate as it is turned)
//   slow   a hero walks along level crates at 0.5, 1 and 4 a second, 60 and 120 ticks: stuck in the last 2 s, or not half as far
//   carry  1 or 3 crates on a 2 x 1 platform that is not solid: up and down, far from the origin, on two axes, round by a
//          script, past a crate on a ledge, under a low ceiling. fell: a crate left it; sunk: it got more than 0.1 into one
//   rowload  a platform with a crate on it pacing over ten crates 0.01-0.6 apart: stopped for good, sank to the floor, lost it
//   skim   a mover passing 1-19 mm over crates: did it move one 0.05, and 0.5
//   push   a hero pushing, climbing and walking back among crates (swap2d scenes, bodies shifted): was it inside one by 0.02
//   rooms  rooms of random crates and random keys: inside a crate by 0.02, by 0.1; leapt 0.15 in a tick
//   joint  a body joined to a hero (every kind; a spring with its stiffness) that walks off at tick 2, 30, 120, 300, the
//          body asleep by then: left behind
//   sleep  median ms a tick of a mover pacing just over 392 crates asleep
// Prints counts; exit 0 (it measures, it does not judge).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const physics = opt('--physics', 'box2d'), runs = Number(opt('--runs', '60')), only = opt('--only', ''), list = args.includes('--list'), seed = Number(opt('--seed', '0'));
const { run } = await import(new URL('src/run.ts', root).href) as typeof import('../../src/run.ts');
const { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href) as typeof import('../../src/physics.ts');
type World = import('../../src/world.ts').World;
await loadBackend(physics);

const ONE = 65536;
const val = (w: World, name: string, comp: string, field: string): number => ((w.get(w.ids.get(name)!, comp)?.[field] as number | undefined) ?? 0) / ONE;
// (A crate turned exactly half round has w = 0: `w || 1` took it for one stood on its end, and one in four of the "deep" rooms was none.)
const angle = (w: World, name: string): number => { const q = w.get(w.ids.get(name)!, 'quat'); return q ? 2 * Math.atan2(q.z as number, q.w as number) : 0; };
const random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
const room = (g: number): string => `world gravity=0,${g} physics=${physics}\nentity map\n  pos 0 0\n  tiles\n    ${'#'.repeat(20)}\n${`    #${'.'.repeat(18)}#\n`.repeat(8)}    ${'#'.repeat(20)}\n`;
/** Puts (a mover set down without a speed) that left it more than 0.0078 inside a rigid box, over all runs of a part: no rule should do it. */
let badPuts = 0;
const watched = new WeakSet<object>();
function watch(w: World): void {
  const world = (w.link as { world: { moveKinematic: (id: number, at: number[], put?: boolean, rot?: number[]) => void } } | undefined)?.world;
  if (!world || watched.has(world)) return;
  watched.add(world);
  const move = world.moveKinematic.bind(world);
  world.moveKinematic = (id, at, put, rot) => {
    if (put) {
      const b = w.get(id, 'box')!, W = (b.w as number) / ONE, H = (b.h as number) / ONE;
      for (const k of w.query('rigid', 'quat')) {
        const n = w.names[k]!, bw = val(w, n, 'box', 'w'), bh = val(w, n, 'box', 'h');
        if (depth(at[0]! - W / 2, at[1]! - H / 2, val(w, n, 'pos', 'x') + bw / 2, val(w, n, 'pos', 'y') + bh / 2, bw, bh, angle(w, n), W, H) > 0.0078) { badPuts++; break; }
      }
    }
    move(id, at, put, rot);
  };
}
const play = (text: string, ticks: number, input: string, each?: (w: World) => void, pre?: (w: World) => void): World => {
  const { world } = run(text, { ticks, input, mods: pre && { pre: [pre], post: [] }, each: (w) => { watch(w); each?.(w); } });
  freeLink(world);
  return world;
};
const told = (part: string): void => { console.log(`${part} puts that end inside a body=${badPuts}`); badPuts = 0; };

/** How deep a box W x H (corner x y, not turned) is in a box w x h centred at (cx, cy), turned by `a`; 0 or less: apart. */
function depth(x: number, y: number, cx: number, cy: number, w: number, h: number, a: number, W = 0.8, H = 1): number {
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), dx = cx - x - W / 2, dy = cy - y - H / 2;
  return Math.min((W + c * w + s * h) / 2 - Math.abs(dx), (H + s * w + c * h) / 2 - Math.abs(dy),
    (c * W + s * H + w) / 2 - Math.abs(dx * Math.cos(a) + dy * Math.sin(a)), (s * W + c * H + h) / 2 - Math.abs(dy * Math.cos(a) - dx * Math.sin(a)));
}

if (!only || only === 'row') for (const n of [8, 4]) for (const how of ['flush', 'jump', 'drop']) {
  const rnd = random(31337 + n + seed * 1009); let stuck = 0, deep = 0, most = 0;
  for (let k = 0; k < runs; k++) {
    const g = [20, 25, 30, 40][Math.floor(rnd() * 4)]!, h = +(0.5 + rnd() * 0.8).toFixed(2), d = rnd() < 0.5 ? 1 : 4, u = rnd(), v = rnd();
    const x = how === 'jump' ? 1.05 + u * 0.9 : 3.2 + u * (n - 2), y = how === 'jump' ? 8 : how === 'flush' ? 8 - h : 7.9 - h - v * 3, go = k % 2 ? 60 : 2;
    let text = `${room(g)}entity hero\n  pos ${x.toFixed(3)} ${y.toFixed(4)}\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
    for (let i = 0; i < n; i++) text += `entity c${i}\n  pos ${3 + i} ${(9 - h).toFixed(4)}\n  box 1 ${h}\n  rigid density=${d}\n`;
    let most1 = 0, was = 0, hx = 0, hy = 0; const ticks = go + 420;
    play(text, ticks, `${go} right down\n${how === 'jump' ? `${go + 6} up down\n${go + 26} up up\n` : ''}`, (w) => {
      hx = val(w, 'hero', 'pos', 'x'); hy = val(w, 'hero', 'pos', 'y'); if (w.tick === ticks - 100) was = hx;
      for (let i = 0; i < n; i++) most1 = Math.max(most1, depth(hx, hy, val(w, `c${i}`, 'pos', 'x') + 0.5, val(w, `c${i}`, 'pos', 'y') + h / 2, 1, h, angle(w, `c${i}`)));
    });
    const stop = Math.abs(hx - was) < 0.01 && hx < 18 && hy + 1 < 8.95;
    if (stop) stuck++; if (most1 > 0.1) deep++; most = Math.max(most, most1);
    if (list && (stop || most1 > 0.1)) console.log(`  ${n} ${how} g=${g} h=${h} d=${d} go=${go} hero ${x.toFixed(3)} ${y.toFixed(4)} -> ${hx.toFixed(2)}, depth ${most1.toFixed(3)}`);
  }
  console.log(`row crates=${n} ${how.padEnd(5)} runs=${runs} stuck=${stuck} deep=${deep} deepest=${most.toFixed(4)}`);
}

if (!only || only === 'row') told('row');

// Along crates that stand side against side, their tops level, at a slow and a quick pace, key held for 12 s: at a few millimetres a tick the
// hero comes over each edge slowly. stopped: under 0.01 in the last 2 s; late: not half as far as its pace says.
if (!only || only === 'slow') for (const hz of [60, 120]) for (const pace of [0.5, 1, 4]) {
  const rnd = random(4511 + seed * 1009); let stuck = 0, late = 0;
  for (let k = 0; k < runs; k++) {
    const g = +(15 + rnd() * 25).toFixed(1), h = +(0.4 + rnd() * 0.8).toFixed(2), wide = +(0.6 + rnd() * 0.8).toFixed(2), W = +(0.6 + rnd() * 0.6).toFixed(2), d = +(0.5 + rnd() * 3.5).toFixed(1), n = Math.ceil((pace * 12 + 5) / wide), from = wide * rnd();
    let text = `world hz=${hz} gravity=0,${g} physics=${physics}\nentity floor\n  pos -20 0\n  box ${Math.ceil(n * wide) + 40} 1\n  solid\nentity hero\n  pos ${from.toFixed(3)} ${(-h - 1.001).toFixed(4)}\n  box ${W} 1\n  vel\n  body\n  ctrl ${pace} 8\n`;
    for (let i = 0; i < n; i++) text += `entity c${i}\n  pos ${(i * wide).toFixed(3)} ${-h}\n  box ${wide} ${h}\n  rigid density=${d}\n`;
    let was = 0, x = 0; play(text, 12 * hz, '10 right down\n', (w) => { x = val(w, 'hero', 'pos', 'x'); if (w.tick === 10 * hz) was = x; });
    if (Math.abs(x - was) < 0.01) stuck++; if (x - from < 6 * pace) late++;
  }
  console.log(`slow hz=${hz} pace=${pace} runs=${runs} stuck=${stuck} late=${late}`);
}

if (!only || only === 'carry') {
  const rnd = random(99 + seed * 1009);
  /** One ride: did the crates (1 x 1, `tiers` high) leave the 2 x 1 lift, and how deep did the lift get into one? */
  const ride = (x: number, y: number, at: number, tiers: number, how: string, extra = '', ticks = 600, pre?: (w: World) => void): { fell: boolean; deep: number } => {
    let text = `world gravity=0,30 physics=${physics}\n${extra}entity lift\n  pos ${x} ${y}\n  box 2 1\n  ${how}\n`, fell = false, deep = 0;
    for (let i = 0; i < tiers; i++) text += `entity c${i}\n  pos ${at.toFixed(4)} ${(y - 1.005 * (i + 1)).toFixed(4)}\n  box 1 1\n  rigid\n`;
    play(text, ticks, '', (w) => {
      const lx = val(w, 'lift', 'pos', 'x'), ly = val(w, 'lift', 'pos', 'y');
      for (let i = 0; i < tiers; i++) {
        const cy = val(w, `c${i}`, 'pos', 'y');
        if (cy > ly - 0.4 - i * 0.9) fell = true;
        if (!fell) deep = Math.max(deep, depth(lx, ly, val(w, `c${i}`, 'pos', 'x') + 0.5, cy + 0.5, 1, 1, angle(w, `c${i}`), 2, 1));
      }
    }, pre);
    return { fell, deep };
  };
  const tell = (what: string, rides: { fell: boolean; deep: number }[]): void => {
    console.log(`carry ${what.padEnd(26)} rides=${rides.length} fell=${rides.filter((r) => r.fell).length} sunk>0.1=${rides.filter((r) => r.deep > 0.1).length} deepest=${Math.max(...rides.map((r) => r.deep)).toFixed(3)}`);
  };
  const many = (n: number, f: () => { fell: boolean; deep: number }): { fell: boolean; deep: number }[] => Array.from({ length: n }, f);
  const lift = (speed: number): string => `vel\n  pace y 4 8 ${speed}`;
  for (const tiers of [1, 3]) {
    tell(`up and down x${tiers}`, many(40, () => ride(5, 6, 5 + rnd(), tiers, lift(+(0.5 + rnd() * 2.5).toFixed(2)))));
    tell(`up and down at speed 3 x${tiers}`, many(10, () => ride(5, 6, 5 + rnd(), tiers, lift(3))));
    tell(`up and down far out x${tiers}`, [255.3, 256.3, 300.3, 500.7, 1000.3, 4000.7].flatMap((x) => many(6, () => ride(x, 6, x + rnd(), tiers, lift(+(0.5 + rnd() * 2.5).toFixed(2))))));
    tell(`along and up and down x${tiers}`, many(40, () => ride(5, 6, 5.2 + rnd() * 0.6, tiers, `vel ${(0.3 + rnd() * 1.5).toFixed(2)} 0\n  pace y 4 8 ${(0.5 + rnd() * 1.5).toFixed(2)}`)));
    tell(`round, by a script x${tiers}`, many(20, () => { const r = 1 + rnd() * 2, sp = 0.4 + rnd() * 0.8; return ride(5, 6, 5.2 + rnd() * 0.6, tiers, 'vel', '', 600, (w) => {
      const v = w.get(w.ids.get('lift')!, 'vel')!, t = (w.tick / 60) * sp; v.x = Math.round(-r * sp * Math.sin(t) * ONE); v.y = Math.round(r * sp * Math.cos(t) * ONE); }); }));
  }
  tell('past a crate on a ledge', many(60, () => ride(5, 8, 5.3 + rnd() * 0.5, 1, `vel\n  pace y 3 8 ${(1 + rnd() * 3).toFixed(2)}`, `entity ledge\n  pos 7.03 8\n  box 3 1\n  solid\nentity beside\n  pos ${(7.002 + rnd() * 0.02).toFixed(4)} 7\n  box 1 1\n  rigid\n`)));
  for (const tiers of [1, 3]) tell(`under a ceiling x${tiers}`, many(10, () => ride(5, 8, 5.2 + rnd() * 0.6, tiers, `vel\n  pace y 4 8 ${(1 + rnd() * 2).toFixed(2)}`, `entity roof\n  pos 3 ${5 - tiers}\n  box 6 1\n  solid\n`)));
}

if (!only || only === 'carry') told('carry');

if (!only || only === 'rowload') {
  // A 2 x 1 platform with a crate on it going to and fro over ten crates on the floor (the sixth review's scene).
  for (const gap of [0.01, 0.1, 0.3, 0.6]) {
    let stopped = 0, sank = 0, lost = 0; const n = Math.round(runs / 2);
    for (let k = 0; k < n; k++) {
      let text = `world gravity=0,30 physics=${physics}\nentity fl\n  pos -9 9\n  box 60 1\n  solid\nentity m\n  pos 4 6.99\n  box 2 1\n  vel\n  pace x 3 11 ${(0.5 + (3.5 * k) / (n - 1)).toFixed(3)}\nentity c\n  pos 4.5 5.985\n  box 1 1\n  rigid\n`, was = 0;
      for (let i = 0; i < 10; i++) text += `entity k${i}\n  pos ${(3 + i * (1 + gap)).toFixed(3)} 8\n  box 1 1\n  rigid\n`;
      let far = 0;
      const w = play(text, 2400, '', (v) => { const x = val(v, 'm', 'pos', 'x'); if (v.tick === 1900) was = x; if (v.tick > 1900) far = Math.max(far, Math.abs(x - was)); });
      if (far < 0.01) stopped++; if (val(w, 'm', 'pos', 'y') > 7.5) sank++; if (val(w, 'c', 'pos', 'y') > val(w, 'm', 'pos', 'y') - 0.4) lost++;
      if (list && far < 0.01) console.log(`  rowload gap=${gap} #${k}: stopped at ${val(w, 'm', 'pos', 'x').toFixed(3)} ${val(w, 'm', 'pos', 'y').toFixed(3)}`);
    }
    console.log(`rowload gap=${String(gap).padEnd(4)} runs=${n} stopped=${stopped} sank to the floor=${sank} lost its load=${lost}`);
  }
}

if (!only || only === 'skim') {
  // A mover that nothing pulls down, passing 1-19 mm over crates on the floor: none should be moved.
  let moved = 0, far = 0; const n = 57;
  for (let k = 0; k < n; k++) {
    const gap = 0.001 * (1 + (k % 19)), pitch = [1, 1.3, 1.6][Math.floor(k / 19)]!, at: number[] = []; let text = `world gravity=0,30 physics=${physics}\nentity floor\n  pos -9 9\n  box 60 1\n  solid\nentity m\n  pos 0 ${(7 - gap).toFixed(4)}\n  box 0.8 1\n  vel ${1 + (k % 5)} 0\n`;
    for (let i = 0; i < 5; i++) { at.push(+(2 + i * pitch).toFixed(4)); text += `entity c${i}\n  pos ${at[i]} 8\n  box 1 1\n  rigid\n`; }
    const w = play(text, 500, ''), most = Math.max(...at.map((x, i) => Math.abs(val(w, `c${i}`, 'pos', 'x') - x)));
    if (most > 0.05) moved++; if (most > 0.5) far++;
  }
  console.log(`skim runs=${n} moved a crate 0.05=${moved} 0.5=${far}`);
}

if (!only || only === 'push') {
  // The swap2d scenes push, climb and pile, their bodies moved on by eight distances: is the hero ever inside a body?
  let inside = 0, n = 0;
  for (const name of ['push', 'climb', 'pile']) for (let k = 0; k < 8; k++) {
    const by = 0.173 * k + 0.011 * k * k, at = new URL(`swap2d/${name}`, import.meta.url); let who = '', deep = 0;
    const text = readFileSync(`${fileURLToPath(at)}.kiln`, 'utf8').split('\n').filter((l) => !l.startsWith('expect')).map((l) => {
      if (l.startsWith('entity ')) who = l.slice(7);
      const m = /^ {2}pos (\S+) (\S+)$/.exec(l);
      return l.startsWith('world') ? `${l} physics=${physics}` : m && who !== 'map' && who !== 'hero' ? `  pos ${(Number(m[1]) + by).toFixed(4)} ${m[2]}` : l;
    }).join('\n');
    play(text, 400, readFileSync(`${fileURLToPath(at)}.input`, 'utf8'), (w) => {
      const x = val(w, 'hero', 'pos', 'x'), y = val(w, 'hero', 'pos', 'y');
      for (const id of w.query('rigid')) { const b = w.names[id]!, bw = val(w, b, 'box', 'w'), bh = val(w, b, 'box', 'h'); deep = Math.max(deep, depth(x, y, val(w, b, 'pos', 'x') + bw / 2, val(w, b, 'pos', 'y') + bh / 2, bw, bh, angle(w, b))); }
    });
    n++; if (deep > 0.02) inside++;
  }
  console.log(`push runs=${n} hero inside a body=${inside}`);
}

if (!only || only === 'rooms') {
  // Rooms of 3-9 crates of random size and weight, a hero with random keys, 300 ticks.
  const rnd = random(77 + seed * 1009); let some = 0, deep = 0, leaps = 0; const n = runs * 5;
  for (let k = 0; k < n; k++) {
    const crates = 3 + Math.floor(rnd() * 7), size: number[][] = []; let text = `${room(30)}entity hero\n  pos 1.2 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
    for (let i = 0; i < crates; i++) {
      const w = +(0.5 + rnd()).toFixed(2), h = +(0.5 + rnd()).toFixed(2); size.push([w, h]);
      text += `entity c${i}\n  pos ${(2.5 + rnd() * 14.5).toFixed(3)} ${(1.2 + rnd() * 5.5).toFixed(3)}\n  box ${w} ${h}\n  rigid density=${(0.5 + rnd() * 4).toFixed(1)}\n`;
    }
    const keys: [number, string][] = [];
    for (let t = 1; t < 290; t += 10 + Math.floor(rnd() * 50)) {
      const key = rnd() < 0.7 ? 'right' : 'left', len = 10 + Math.floor(rnd() * 40); keys.push([t, `${key} down`], [t + len, `${key} up`]);
      if (rnd() < 0.6) { const u = t + Math.floor(rnd() * 15); keys.push([u, 'up down'], [u + 12, 'up up']); }
    }
    let most = 0, leap = 0, was = NaN;
    play(text, 300, `${keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n')}\n`, (w) => {
      const x = val(w, 'hero', 'pos', 'x'), y = val(w, 'hero', 'pos', 'y'); if (!Number.isNaN(was)) leap = Math.max(leap, Math.abs(x - was)); was = x;
      for (let i = 0; i < crates; i++) most = Math.max(most, depth(x, y, val(w, `c${i}`, 'pos', 'x') + size[i]![0]! / 2, val(w, `c${i}`, 'pos', 'y') + size[i]![1]! / 2, size[i]![0]!, size[i]![1]!, angle(w, `c${i}`)));
    });
    if (most > 0.02) some++; if (most > 0.1) deep++; if (leap > 0.15) leaps++;
  }
  console.log(`rooms runs=${n} inside a crate 0.02=${some} 0.1=${deep} hero leapt over 0.15 in a tick=${leaps}`);
}

if (!only || only === 'joint') for (const [kind, reach] of [['rope', 3.3], ['spring', 3.3], ['hinge', 3.3], ['fixed', 3.3], ['ball', 3.3], ['slider', 5.2]] as const) for (const go of [2, 30, 120, 300]) {
  const spec = kind === 'rope' ? 'joint rope hero 0 0 length=3' : kind === 'spring' ? 'joint spring hero 0 0 length=2 stiff=40 damp=2' : kind === 'slider' ? 'joint slider hero axis=x min=-3 max=3' : `joint ${kind} hero`;
  let gap = 0, dx = 0, dy = 0, first = 0;
  try {
    play(`world gravity=0,30 physics=${physics}\nentity floor\n  pos -9 9\n  box 60 1\n  solid\nentity hero\n  pos 5 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\nentity c\n  pos 3 8.4\n  box 0.6 0.6\n  rigid\n  ${spec}\n`, go + 200, `${go} right down\n`, (w) => {
      dx = val(w, 'c', 'pos', 'x') + 0.3 - val(w, 'hero', 'pos', 'x') - 0.4; dy = val(w, 'c', 'pos', 'y') + 0.3 - val(w, 'hero', 'pos', 'y') - 0.5; if (w.tick === go - 1) first = Math.hypot(dx, dy);
      if (w.tick >= go) gap = Math.max(gap, Math.hypot(dx, dy)); });
    console.log(`joint ${kind.padEnd(6)} walks at ${String(go).padEnd(3)} farthest=${gap.toFixed(2)} (before ${first.toFixed(2)}, end ${dx.toFixed(2)},${dy.toFixed(2)})${gap > Math.max(reach, first + 0.5) ? ' LEFT BEHIND' : ''}`);
  } catch (e) { console.log(`joint ${kind}: ${String(e).slice(0, 140)}`); break; }
}

if (!only || only === 'joint') told('joint');

if (!only || only === 'sleep') {
  let text = `world gravity=0,30 physics=${physics}\nentity floor\n  pos -9 9\n  box 420 1\n  solid\nentity m\n  pos 100 6.95\n  box 0.8 1\n  vel\n  pace x 90 110 4\n`;
  for (let i = 0; i < 392; i++) text += `entity c${i}\n  pos ${i} 8\n  box 1 1\n  rigid\n`;
  const ms: number[] = []; let last = 0;
  play(text, 700, '', (w) => { const t = performance.now(); if (w.tick > 300) ms.push(t - last); last = performance.now(); });
  ms.sort((a, b) => a - b);
  console.log(`sleep p50=${ms[ms.length >> 1]!.toFixed(3)} p95=${ms[Math.floor(ms.length * 0.95)]!.toFixed(3)} ms`);
}
