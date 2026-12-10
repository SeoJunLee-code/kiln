// The engine's regression corpus (C0, docs/AMBITION-2026-12-08.ko.md): scenes of seven kinds of
// game, each with a set of features chosen from the bits of its seed (so the 32 seeds of a kind
// hold every combination of its first five features), and change requests made on them as an
// agent makes them: an entity added or removed, a value changed, a rule added, a name changed.
// Everything here is text from a seed (no clock, no Math.random), so a case is its name.
// tests/corpus.test.ts checks what must hold for each and compares what each did with
// tests/corpus.record; `node scripts/corpus.ts` prints, counts and rewrites the record.
// Unlike tests/propgen.ts (rooms of solids and movers for the physics properties), these are
// whole games: goals, rules, buttons, sound, levels, 3D, and the edits that change them.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Rng } from './propgen.ts';

export const GENRES = ['platformer', 'topdown', 'puzzle', '3d', 'rules', 'ui', 'sound'] as const;
export type Genre = typeof GENRES[number];

/** The kinds of change request. What each must keep is in `Case.keep`. */
export const CHANGES = ['format', 'rename', 'add-far', 'remove-decor', 'add-coin', 'value', 'add-rule', 'remove-goal', 'standard', 'remove-coin'] as const;
export type Change = typeof CHANGES[number];

export interface Case {
  name: string;
  /** an example of examples/ is a kind of its own: its changes are made on a scene a person wrote */
  genre: Genre | 'example';
  features: string[];
  scene: string;
  /** ticks a run lasts */
  ticks: number;
  /** solve it, and record what came of it */
  solve?: boolean;
  /** the scene needs the rapier backend */
  rapier?: boolean;
  /** an example's path (its scripts and files are found beside it) and its recorded input */
  file?: string;
  input?: string;
  /** for a change request: the case it was made on, and what kind it is */
  base?: string;
  change?: Change;
  /**
   * What the change must keep, played with the base's input:
   *   hash    the same state at every tick (a change of layout or comments only)
   *   others  every entity of the base but those in `free` ends as in the base
   *   renamed the same state with `from` written `to`
   *   set     the base with `set` applied at tick 0 plays as the changed scene
   */
  keep?: 'hash' | 'others' | 'renamed' | 'set';
  free?: string[];
  from?: string;
  to?: string;
  set?: string;
  /** the code check must answer with (the change breaks the scene); else check passes */
  error?: string;
  /** check with this ceiling must fail with K140 (the change lifted the edition) */
  above?: 'lite';
  /** an expect line the change added that must pass, whatever the input */
  passes?: string;
}

// ---- Writing a scene ----

class Scene {
  parts: string[] = [];
  expects: string[] = [];
  names = new Set<string>();
  goals: string[] = [];
  events = new Set<string>();
  head: string;
  constructor(head: string) { this.head = head; }
  ent(name: string, lines: string[]): void {
    if (this.names.has(name)) throw new Error(`corpusgen: two entities named ${name}`);
    this.names.add(name);
    this.parts.push([`entity ${name}`, ...lines.map((l) => `  ${l}`)].join('\n'));
  }
  prefab(name: string, lines: string[]): void { this.parts.push([`prefab ${name}`, ...lines.map((l) => `  ${l}`)].join('\n')); }
  expect(line: string): void { this.expects.push(`expect ${line}`); }
  text(): string { return [this.head, '', this.parts.join('\n\n'), '', ...this.expects, ''].join('\n'); }
}

/** What every kind of game shares: who the player is, how far the level goes, and where to put the extras. */
interface Ctx { s: Scene; r: Rng; hero: string; hz: number; d3: boolean; W: number; ground: number; ticks: number; features: string[] }

const on = (bits: number, i: number): boolean => ((bits >> i) & 1) === 1;
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/** A number of seconds as ticks, the last tick an expect may name. */
const by = (c: Ctx): number => c.ticks;

// The extras any kind of game may have, each said once.
function score(c: Ctx, event: string, pin: boolean): void {
  c.s.ent('score', [...(pin ? ['pin top-left 0.3 0.3'] : [`pos 0 ${fmt(c.ground - 4)}`]), 'label Score:_%', `tally ${event}`, ...(c.features.includes('keep') ? ['keep tally'] : [])]);
}
function lives(c: Ctx, resetAll: boolean): void {
  c.s.ent('pit', c.d3 ? ['pos -20 8 -20', 'box 60 1 60', `trigger ${c.hero} fell`] : [`pos -20 ${fmt(c.ground + 6)}`, 'box 80 1', `trigger ${c.hero} fell`]);
  c.s.ent('lives', [...(c.d3 ? ['pin top-right -0.3 0.3'] : [`pos ${c.W - 4} ${fmt(c.ground - 4)}`]), 'label Lives_%', 'tally fell 3 -1 then=dead']);
  c.s.ent('again', [`when fell ${resetAll ? 'reset:all' : `reset:${c.hero}`}`]);
  c.s.events.add('fell'); c.s.events.add('dead');
}
function clock(c: Ctx, secs: number, loop: boolean, then: string): void {
  c.s.ent('clock', [...(c.d3 ? ['pin top 0 0.3'] : [`pos ${fmt(c.W / 2)} ${fmt(c.ground - 4)}`]), 'label Time_%', `timer ${secs} timeout${loop ? ' loop=1' : ''}`]);
  c.s.ent('ring', [`when timeout ${then}`]);
  c.s.events.add('timeout');
}
function audio(c: Ctx, extra: string[] = []): void {
  const pairs = [...c.s.events].sort().slice(0, 4).map((e) => `${e}:${e}.wav`);
  c.s.ent('audio', [`sound ${[...pairs, ...extra].join(',') || 'win:win.wav'}${c.r.chance(0.5) ? ' music=tune.ogg' : ''}${c.r.chance(0.5) ? ` vol=${c.r.pick(['0.5', '0.8', '1'])}` : ''}${c.r.chance(0.3) ? ' mvol=0.3' : ''}`]);
}
/** Decoration that changes nothing the game reads: a label, particles, a camera. */
function dressing(c: Ctx): void {
  if (c.d3) return;
  if (c.r.chance(0.4)) { c.s.ent('sign', [`pos 1 ${fmt(c.ground - 5)}`, 'label go_right!']); c.features.push('label'); }
  if (c.r.chance(0.3)) { c.s.ent('spray', [`pos ${fmt(c.W - 3)} ${fmt(c.ground - 6)}`, 'box 1 1', `particles rate=10 color=skyblue`]); c.features.push('particles'); }
}

// ---- The seven kinds of game ----

type Build = (seed: number, bits: number) => { c: Ctx; rapier?: boolean };

function ctx(head: string, seed: number, d3: boolean, W: number, ground: number, hz = 60): Ctx {
  return { s: new Scene(head), r: new Rng(seed), hero: 'hero', hz, d3, W, ground, ticks: hz * 10, features: [] };
}

/** Side view under gravity: ledges, coins, an exit; enemies, lifts, crates, slopes, a ball. */
const platformer: Build = (seed, bits) => {
  const r0 = new Rng(seed * 7 + 1), hz = r0.pick([60, 60, 50, 30]), W = r0.step(18, 30, 1), G = 12;
  const c = ctx(`world hz=${hz} gravity=0,${r0.pick([20, 30, 40])}`, seed * 7 + 2, false, W, G, hz), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const enemy = F('enemy', 0), lift = F('lift', 1), crate = F('crate', 2), slope = F('slope', 3), sounds = F('sound', 4), ball = F('ball', 5), lv = F('lives', 6);
  s.ent('floor', [`pos 0 ${G}`, `box ${W} 1`, 'solid']);
  s.ent('left', [`pos -1 0`, `box 1 ${G + 1}`, 'solid']);
  s.ent('right', [`pos ${W} 0`, `box 1 ${G + 1}`, 'solid']);
  s.ent(c.hero, [`pos 1 ${G - 1}`, 'box 0.8 0.8', 'vel', `body${slope ? ' step=0.5' : ''}`, `ctrl ${r.step(4, 7, 0.5)} jump=${r.step(10, 14, 1)}`, 'sprite @']);
  for (let i = 0, n = 1 + r.int(3); i < n; i++) s.ent(`ledge${i}`, [`pos ${r.step(3, W - 6, 1)} ${G - 2 - 2 * i}`, `box ${r.step(2, 4, 1)} 0.5`, 'solid']);
  const coins = 1 + r.int(4);
  for (let i = 0; i < coins; i++) s.ent(`coin${i}`, [`pos ${r.step(3, W - 3, 1)} ${G - 1 - r.int(3)}`, 'box 0.5 0.5', 'tag coin', `trigger ${c.hero} coin despawn-self`, 'sprite o gold']);
  s.events.add('coin'); c.s.goals.push('coin0');
  s.ent('exit', [`pos ${W - 2} ${G - 1}`, 'box 0.8 0.8', `trigger ${c.hero} win`, 'sprite > limegreen']);
  s.events.add('win'); s.goals.push('exit');
  if (enemy) { s.ent('bat', [`pos ${r.step(6, W - 6, 1)} ${G - 3}`, 'box 0.8 0.8', 'vel', `pace x ${r.step(4, 8, 1)} ${r.step(10, W - 3, 1)} ${r.step(1, 3, 1)}`, `trigger ${c.hero} hit`]); s.ent('ouch', [`when hit reset:${c.hero}`]); s.events.add('hit'); }
  if (lift) { const x = r.step(4, W - 8, 1); s.ent('lift', [`pos ${x} ${G - 3}`, 'box 3 0.5', 'solid', 'vel', `pace y ${G - 6} ${G - 2} ${r.step(1, 3, 1)}`]); }
  if (crate) s.ent('crate', [`pos ${r.step(4, W - 6, 1)} ${G - 1}`, 'box 1 1', 'solid', 'push']);
  if (slope) s.ent('ramp', [`pos ${r.step(5, W - 8, 1)} ${G - 1}`, 'box 3 1', 'poly 0,1,3,0,3,1', 'solid']);
  if (ball) s.ent('ball', [`pos ${r.step(3, W - 4, 1)} 2`, 'box 1 1', `vel ${r.step(-3, 3, 1)} 0`, 'body', 'round', `bounce ${r.pick(['0.5', '0.7', '0.9'])}`]);
  if (lv) lives(c, r.chance(0.5));
  if (r.chance(0.5)) { score(c, 'coin', false); c.features.push('score'); }
  dressing(c);
  if (sounds) audio(c);
  s.expect(`gone #coin by ${by(c)}`);
  s.expect(`event win by ${by(c)}`);
  if (enemy && r.chance(0.5)) s.expect(`never ${c.hero} bat`);
  return { c };
};

/** A maze of tiles seen from above, walked four ways: coins, an exit; a key and its door, a hunter. */
const topdown: Build = (seed, bits) => {
  const r0 = new Rng(seed * 11 + 3), cw = r0.step(4, 8, 1), ch = r0.step(3, 6, 1), W = cw * 2 + 1, H = ch * 2 + 1;
  const c = ctx('world hz=60', seed * 11 + 4, false, W, H), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const door = F('door', 0), hunter = F('nav', 1), loops = F('loops', 2), sounds = F('sound', 3), timer = F('timer', 4), cam = F('camera', 5);
  // A perfect maze carved from the seed, with some walls knocked through when it has loops.
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  const stack: [number, number][] = [[0, 0]], seen = new Set(['0,0']);
  g[1][1] = '.';
  while (stack.length) {
    const [x, y] = stack.at(-1)!, next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [x + dx, y + dy] as [number, number]).filter(([a, b]) => a >= 0 && b >= 0 && a < cw && b < ch && !seen.has(`${a},${b}`));
    if (!next.length) { stack.pop(); continue; }
    const [a, b] = r.pick(next);
    seen.add(`${a},${b}`); g[2 * b + 1][2 * a + 1] = '.'; g[y + b + 1][x + a + 1] = '.';
    stack.push([a, b]);
  }
  if (loops) for (let i = 0; i < cw; i++) { const x = 1 + r.int(W - 2), y = 1 + r.int(H - 2); if ((x + y) % 2 === 1) g[y][x] = '.'; }
  const open = (): [number, number] => { for (;;) { const x = 1 + r.int(W - 2), y = 1 + r.int(H - 2); if (g[y][x] === '.' && (x > 1 || y > 1) && (x < W - 2 || y < H - 2)) return [x, y]; } };
  g[1][1] = '@';
  const coins = 1 + r.int(3);
  for (let i = 0; i < coins; i++) { const [x, y] = open(); g[y][x] = 'o'; }
  g[H - 2][W - 2] = '>';
  s.prefab('hero', ['box 0.8 0.8', 'vel', `ctrl ${r.step(3, 6, 0.5)}`, 'sprite @']);
  s.prefab('coin', ['box 0.5 0.5', 'tag coin', 'trigger hero coin despawn-self', 'sprite o gold']);
  s.prefab('exit', ['box 0.8 0.8', 'trigger hero win', 'sprite > limegreen']);
  s.ent('map', ['pos 0 0', `tiles spawn=@:hero,o:coin,>:exit${r.chance(0.3) ? ' paint=#:teal' : ''}`, ...g.map((row) => `  ${row.join('')}`)]);
  s.events.add('coin'); s.events.add('win'); s.goals.push('exit');
  if (door) {
    const [kx, ky] = open();
    s.ent('key', [`pos ${kx + 0.2} ${ky + 0.2}`, 'box 0.6 0.6', `trigger hero key despawn-self+despawn:door`, 'sprite k gold']);
    s.ent('door', [`pos ${W - 2} ${H - 3}`, 'box 1 1', 'solid', 'sprite D brown']);
    s.events.add('key');
  }
  if (hunter) { const [x, y] = open(); s.ent('hound', [`pos ${x + 0.1} ${y + 0.1}`, 'box 0.8 0.8', 'vel', `nav hero ${r.step(1, 2, 0.5)} event=bitten`]); s.ent('flee', ['when bitten reset:hero']); s.events.add('bitten'); }
  if (timer) clock(c, r.step(4, 9, 1), r.chance(0.5), 'reset:hero');
  if (cam) s.ent('eye', ['pos 1 1', 'camera 12 9']);
  if (r.chance(0.5)) { score(c, 'coin', true); c.features.push('score'); }
  dressing(c);
  if (sounds) audio(c);
  s.expect(`gone #coin by ${by(c)}`);
  s.expect(`event win by ${by(c)}`);
  return { c };
};

/** Crates pushed onto pads: a pad that opens a gate, two crates, walls in the way. */
const puzzle: Build = (seed, bits) => {
  const r0 = new Rng(seed * 13 + 5), W = r0.step(7, 11, 1), H = r0.step(6, 8, 1);
  const c = ctx('world hz=60', seed * 13 + 6, false, W, H), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const gate = F('gate', 0), two = F('two', 1), walls = F('walls', 2), sounds = F('sound', 3), count = F('score', 4);
  const g = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.')));
  if (walls) for (let i = 0; i < 2; i++) g[2 + r.int(H - 4)][3 + r.int(W - 5)] = '#';
  s.prefab('hero', ['box 0.8 0.8', 'vel', 'ctrl 4', 'sprite @']);
  g[1][1] = '@';
  s.ent('room', ['pos 0 0', 'tiles spawn=@:hero', ...g.map((row) => `  ${row.join('')}`)]);
  const n = two ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const cx = 2 + r.int(W - 4), cy = 2 + i * 2 > H - 3 ? 2 : 2 + i * 2, px = 1 + r.int(W - 2), py = 1 + r.int(H - 2);
    s.ent(`crate${i}`, [`pos ${cx + 0.1} ${cy + 0.1}`, 'box 0.8 0.8', 'solid', 'push', 'tag crate', 'sprite c peru']);
    s.ent(`pad${i}`, [`pos ${px + 0.1} ${py + 0.1}`, 'box 0.8 0.8', `trigger crate${i} placed${gate && i === 0 ? '' : ''}`, 'sprite p steelblue']);
    s.expect(`reach crate${i} pad${i} by ${by(c)}`);
    s.goals.push(`pad${i}`);
  }
  s.events.add('placed');
  if (gate) {
    s.ent('gate', [`pos ${W - 3} ${H - 3}`, 'box 1 1', 'solid', 'sprite G gray']);
    s.ent('opener', ['when placed despawn:gate']);
    s.expect(`gone gate by ${by(c)}`);
  }
  if (count) { s.ent('moves', ['pin top 0 0.3', 'label Placed_%', 'tally placed']); s.expect(`count placed >= 0 at ${by(c)}`); }
  dressing(c);
  if (sounds) audio(c);
  return { c };
};

/** A 3D floor walked along x and z, with jumps: gems, an exit, walls; lamps, turned ramps, steps, rigid crates. */
const d3: Build = (seed, bits) => {
  const r0 = new Rng(seed * 17 + 7), W = r0.step(10, 16, 1), D = r0.step(10, 16, 1);
  const rigid = on(bits, 4) && seed % 4 === 0;
  const c = ctx(`world hz=60 gravity=0,30${rigid ? ' physics=rapier' : ''}`, seed * 17 + 8, true, W, 0), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const lamp = F('light', 0), ramp = F('ramp', 1), stairs = F('step', 2), lv = F('lives', 3);
  if (rigid) c.features.push('rigid');
  const mover = F('pace', 5), sounds = F('sound', 6);
  s.ent(c.hero, ['pos 1 -1 1', 'box 0.8 1 0.8', 'vel', `body${stairs ? ' step=0.5' : ''}`, `ctrl ${r.step(4, 6, 0.5)} ${r.step(8, 12, 1)} xz`, 'eye 0 -8 9', 'sprite @ dodgerblue']);
  s.ent('floor', ['pos 0 0 0', `box ${W} 1 ${D}`, 'solid', 'sprite color=dimgray']);
  for (let i = 0, n = 1 + r.int(3); i < n; i++) s.ent(`wall${i}`, [`pos ${r.step(3, W - 3, 1)} -2 ${r.step(2, D - 4, 1)}`, `box 1 2 ${r.step(2, 4, 1)}`, 'solid', 'sprite color=slategray']);
  const gems = 1 + r.int(3);
  for (let i = 0; i < gems; i++) s.ent(`gem${i}`, [`pos ${r.step(2, W - 2, 1)} -1.8 ${r.step(2, D - 2, 1)}`, 'box 0.6 0.7 0.6', 'tag gem', `trigger ${c.hero} gem despawn-self`, 'sprite * gold']);
  s.ent('exit', [`pos ${W - 2} -1 ${D - 2}`, 'box 1 1 1', `trigger ${c.hero} win`, 'sprite E limegreen']);
  s.events.add('gem'); s.events.add('win'); s.goals.push('exit');
  if (lamp) s.ent('lamp', [`pos ${fmt(W / 2)} -6 ${fmt(D / 2)}`, `light ${r.pick(['white', 'orange', 'skyblue'])} range=${r.step(6, 12, 1)}`]);
  if (ramp) s.ent('ramp', [`pos 2 -0.5 ${D - 5}`, 'box 3 0.4 4', 'solid', `rot ${r.pick([-20, -15, 15])} axis=x`, 'poly turned']);
  if (stairs) s.ent('stair', [`pos ${W - 4} -1 2`, 'box 2 0.4 2', 'solid']);
  if (lv) lives(c, r.chance(0.5));
  if (rigid) for (let i = 0; i < 2; i++) s.ent(`box${i}`, [`pos ${3 + i * 2} ${-3 - i} 4`, 'box 1 1 1', `rigid ${i ? 'ball' : 'box'}`, 'sprite color=peru']);
  if (mover) s.ent('float', [`pos 4 -1.5 ${D - 3}`, 'box 2 0.4 2', 'solid', 'vel', `pace x 3 ${W - 5} ${r.step(1, 2, 1)}`]);
  if (r.chance(0.5)) { score(c, 'gem', true); c.features.push('score'); }
  if (sounds) audio(c);
  s.expect(`gone #gem by ${by(c)}`);
  s.expect(`event win by ${by(c)}`);
  return { c, rapier: rigid };
};

/** Rules without a script: lives, a countdown, a score, resets and events that make events. */
const rules: Build = (seed, bits) => {
  const r0 = new Rng(seed * 19 + 9), W = r0.step(12, 20, 1), G = 10, grav = r0.pick([0, 30]);
  const c = ctx(`world hz=60 gravity=0,${grav}`, seed * 19 + 10, false, W, G), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const lv = F('lives', 0), loop = F('loop', 1), resetAll = F('reset-all', 2), chain = F('emit', 3), keep = F('keep', 4), over = F('over', 5);
  s.ent('floor', [`pos 0 ${G}`, `box ${W} 1`, 'solid']);
  s.ent('roof', ['pos 0 -1', `box ${W} 1`, 'solid']);
  s.ent(c.hero, [`pos 1 ${G - 1}`, 'box 0.8 0.8', 'vel', ...(grav ? ['body', `ctrl 5 jump=11`] : ['ctrl 5']), 'sprite @']);
  const coins = 2 + r.int(3);
  for (let i = 0; i < coins; i++) s.ent(`coin${i}`, [`pos ${r.step(2, W - 2, 1)} ${G - 1 - (grav ? 0 : r.int(G - 2))}`, 'box 0.5 0.5', 'tag coin', `trigger ${c.hero} coin despawn-self`]);
  s.events.add('coin'); s.goals.push('coin0');
  s.ent('score', [`pos 0 ${G + 2}`, 'label Coins:_%', `tally coin${chain ? ` then=rich hit=${coins}` : ''}`, ...(keep ? ['keep tally'] : [])]);
  if (chain) { s.ent('bonus', ['when rich emit:win']); s.events.add('rich'); s.events.add('win'); s.expect(`event win by ${by(c)}`); }
  if (lv) {
    s.ent('spikes', [`pos ${r.step(4, W - 4, 1)} ${G - 0.5}`, 'box 1 0.5', `trigger ${c.hero} fell`]);
    s.ent('lives', [`pos ${W - 4} ${G + 2}`, 'label Lives_%', `tally fell 3 -1 then=dead`, ...(keep ? ['keep tally'] : [])]);
    s.ent('again', [`when fell ${resetAll ? 'reset:all' : `reset:${c.hero}`}`]);
    s.events.add('fell'); s.events.add('dead');
    if (over) s.ent('ending', ['when dead emit:gameover+despawn:hero']);
    s.expect(`count dead == 0 at ${by(c)}`);
  }
  const secs = r.step(3, 8, 1);
  clock(c, secs, loop, lv ? 'emit:fell' : resetAll ? 'reset:all' : `reset:${c.hero}`);
  if (!lv && !resetAll) s.expect(`event timeout by ${secs * 60 + 1}`);
  s.expect(`gone #coin by ${by(c)}`);
  if (r.chance(0.4)) { s.ent('tick', [`timer 1 beat loop=1`]); s.ent('beats', [`tally beat`]); s.expect(`at ${by(c)} beats.tally.n >= ${resetAll ? 0 : 9}`); c.features.push('beat'); }
  dressing(c);
  if (r.chance(0.3)) { audio(c); c.features.push('sound'); }
  return { c };
};

/** Screens of buttons: one that starts, one that counts, one that opens a gate; keys and taps. */
const ui: Build = (seed, bits) => {
  const r0 = new Rng(seed * 23 + 11), W = 12, G = 8;
  const c = ctx('world hz=60', seed * 23 + 12, false, W, G), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const key = F('key', 0), counter = F('counter', 1), gate = F('gate', 2), world = F('world-button', 3), load = F('load', 4), level = F('level', 5);
  void r0;
  s.ent('title', ['pin top 0 2', `label ${r.pick(['Coin_Run', 'Vault', 'Gem_Hunt'])} gold`]);
  s.ent('start', ['pin center', 'box 4 1.2', 'sprite color=teal', 'label Start', `button start${load ? ' load:level1.kiln' : ''}${key ? ' key=a' : ''}`]);
  s.events.add('start'); s.goals.push('start');
  s.expect('event start by 120');
  if (counter) {
    s.ent('more', ['pin bottom-right -0.3 -0.3', 'box 2 1', 'label +1', `button press${key ? ' key=b' : ''}`]);
    s.ent('count', ['pin top-right -0.3 0.3', 'label Presses_%', 'tally press']);
    s.events.add('press');
    s.expect(`count press >= 0 at ${by(c)}`);
  }
  if (gate) {
    s.ent('gate', [`pos 6 ${G - 2}`, 'box 1 2', 'solid', 'sprite color=gray']);
    s.ent('lever', [...(world ? [`pos 2 ${G - 2}`] : ['pin left 0.3 0']), 'box 1.5 1', 'label open', `button open despawn:gate${key ? ' key=enter' : ''}`]);
    s.events.add('open');
    s.expect(`gone gate by ${by(c)}`);
  } else if (world) {
    s.ent('bell', [`pos 2 ${G - 2}`, 'box 1.5 1', 'label ring', 'button ring despawn-self']);
    s.events.add('ring');
    s.expect(`gone bell by ${by(c)}`);
  }
  if (level) {
    s.ent('floor', [`pos 0 ${G}`, `box ${W} 1`, 'solid']);
    s.ent(c.hero, [`pos 1 ${G - 1}`, 'box 0.8 0.8', 'vel', 'ctrl 4', 'sprite @']);
    s.ent('flag', [`pos ${W - 2} ${G - 1}`, 'box 0.8 0.8', `trigger ${c.hero} win`]);
    s.events.add('win');
    s.expect(`event win by ${by(c)}`);
  }
  if (r.chance(0.4)) { audio(c); c.features.push('sound'); }
  return { c };
};

/** Small games whose events are heard: samples on triggers, timers and buttons, music, loudness. */
const sound: Build = (seed, bits) => {
  const r0 = new Rng(seed * 29 + 13), W = r0.step(12, 18, 1), G = 8, grav = r0.pick([0, 30]);
  const c = ctx(`world hz=60 gravity=0,${grav}`, seed * 29 + 14, false, W, G), { s, r } = c;
  const F = (f: string, i: number): boolean => { const y = i < 5 ? on(bits, i) : r.chance(0.4); if (y) c.features.push(f); return y; };
  const music = F('music', 0), timer = F('timer', 1), button = F('button', 2), silent = F('unheard', 3), vol = F('vol', 4);
  s.ent('floor', [`pos 0 ${G}`, `box ${W} 1`, 'solid']);
  s.ent(c.hero, [`pos 1 ${G - 1}`, 'box 0.8 0.8', 'vel', ...(grav ? ['body', 'ctrl 5 jump=11'] : ['ctrl 5']), 'sprite @']);
  for (let i = 0, n = 1 + r.int(3); i < n; i++) s.ent(`bell${i}`, [`pos ${r.step(3, W - 3, 1)} ${G - 1}`, 'box 0.6 0.6', 'tag bell', `trigger ${c.hero} ding despawn-self`]);
  s.events.add('ding'); s.goals.push('bell0');
  const pairs = ['ding:ding.wav'];
  if (timer) { s.ent('metro', [`timer ${r.step(1, 3, 1)} tock loop=1`]); pairs.push('tock:tock.ogg'); s.expect('event tock by 200'); }
  if (button) { s.ent('horn', ['pin bottom 0 -0.5', 'box 2 1', 'label honk', 'button honk key=a']); pairs.push('honk:honk.mp3'); }
  if (silent) pairs.push('never:never.wav');
  s.ent('audio', [`sound ${pairs.join(',')}${music ? ' music=tune.ogg' : ''}${vol ? ` vol=${r.pick(['0.2', '0.6', '1'])} mvol=${r.pick(['0', '0.4', '0.9'])}` : ''}`]);
  s.expect(`gone #bell by ${by(c)}`);
  dressing(c);
  return { c };
};

const BUILDS: Record<Genre, Build> = { platformer, topdown, puzzle, '3d': d3, rules, ui, sound };

/** Seeds per kind: 2^5, so the first five features of each kind appear in every combination. */
export const SEEDS = 32;

// ---- Change requests: text edits on a scene, as an agent sends them ----

/** The lines of entity NAME's block (its line and the indented ones after it). */
function block(text: string, name: string): { start: number; end: number } | null {
  const lines = text.split('\n'), i = lines.indexOf(`entity ${name}`);
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && lines[j].startsWith(' ')) j++;
  return { start: i, end: j };
}
function removeEntity(text: string, name: string): string {
  const b = block(text, name)!, lines = text.split('\n');
  lines.splice(b.start, b.end - b.start + (lines[b.end] === '' ? 1 : 0));
  return lines.join('\n');
}
/** Adds an entity before the expect lines. */
function addEntity(text: string, name: string, comps: string[]): string {
  const lines = text.split('\n'), i = lines.findIndex((l) => l.startsWith('expect '));
  const at = i < 0 ? lines.length - 1 : i;
  lines.splice(at, 0, `entity ${name}`, ...comps.map((c) => `  ${c}`), '');
  return lines.join('\n');
}
const entities = (text: string): string[] => text.split('\n').filter((l) => l.startsWith('entity ')).map((l) => l.slice(7));
const hasComp = (text: string, name: string, comp: string): string | undefined => {
  const b = block(text, name);
  return b ? text.split('\n').slice(b.start + 1, b.end).find((l) => l.trim().split(' ')[0] === comp)?.trim() : undefined;
};

/** Comments, blank lines, and each entity's component lines in the opposite order (none of which is the scene). */
function reformat(text: string): string {
  const lines = text.split('\n'), out: string[] = ['# changed: comments and layout only', ''];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.startsWith('entity ')) { out.push(l); continue; }
    let j = i + 1;
    while (j < lines.length && lines[j].startsWith(' ')) j++;
    // Tile rows follow their tiles line, so an entity with tiles keeps its order.
    const comps = lines.slice(i + 1, j);
    out.push(`# ${l.slice(7)}`, l, ...(comps.some((c) => c.trim().startsWith('tiles')) ? comps : [...comps].reverse()), '');
    i = j - 1;
  }
  return out.join('\n');
}

function changes(base: Case, i: number, kinds: readonly Change[] = [CHANGES[i % CHANGES.length], CHANGES[(i + 3) % CHANGES.length]]): Case[] {
  const out: Case[] = [], t = base.scene, ents = entities(t);
  const make = (change: Change, scene: string, more: Partial<Case>): void => {
    out.push({ ...base, name: `${base.name}~${change}`, base: base.name, change, scene, solve: false, ...more });
  };
  for (const k of kinds) {
    if (k === 'format') make(k, reformat(t), { keep: 'hash' });
    else if (k === 'rename') {
      // A script may name the entity in its own text, which a change of the scene does not reach.
      if (/^use /m.test(t)) continue;
      const from = /\bhero\b/.test(t) ? 'hero' : ents.includes('start') ? 'start' : ents[0];
      const to = `${from}x`;
      make(k, t.replace(new RegExp(`(?<![\\w.])${from}(?![\\w])`, 'g'), to), { keep: 'renamed', from, to });
    } else if (k === 'add-far') {
      const at = base.genre === '3d' || /^  pos \S+ \S+ \S+$/m.test(t) ? 'pos -900 -900 -900' : 'pos -900 -900';
      make(k, addEntity(t, 'farx', [at, 'box 1 1', 'solid', 'sprite color=gray']), { keep: 'others', free: ['farx'] });
    } else if (k === 'remove-decor') {
      const decor = ['audio', 'sign', 'spray', 'title', 'eye'].find((n) => ents.includes(n));
      if (decor) make(k, removeEntity(t, decor), { keep: 'others', free: [decor] });
      else make('add-far', addEntity(t, 'farx', [base.genre === '3d' ? 'pos -900 -900 -900' : 'pos -900 -900', 'box 1 1']), { keep: 'others', free: ['farx'] });
    } else if (k === 'add-coin') {
      const proto = ents.find((n) => /^(coin|gem|bell)\d+$/.test(n));
      if (!proto) continue;
      const b = block(t, proto)!, comps = t.split('\n').slice(b.start + 1, b.end).map((l) => l.trim());
      const pos = comps[0].split(' ').map((v, j) => (j === 1 ? fmt(Number(v) + 1) : v)).join(' ');
      make(k, addEntity(t, `${proto.replace(/\d+$/, '')}extra`, [pos, ...comps.slice(1)]), {});
    } else if (k === 'remove-coin') {
      const coins = ents.filter((n) => /^(coin|gem|bell)\d+$/.test(n));
      if (coins.length < 2) continue;
      make(k, removeEntity(t, coins.at(-1)!), {});
    } else if (k === 'value') {
      // The player's speed, or a timer's seconds: the same change as a set line at tick 0.
      const ctrl = ents.find((n) => hasComp(t, n, 'ctrl')), timer = ents.find((n) => hasComp(t, n, 'timer'));
      if (ctrl) {
        const line = hasComp(t, ctrl, 'ctrl')!, sp = Number(line.split(' ')[1]), now = fmt(sp + 1.5);
        make(k, t.replace(`  ${line}`, `  ${line.replace(/^ctrl \S+/, `ctrl ${now}`)}`), { keep: 'set', set: `0 ${ctrl} ctrl speed=${now}` });
      } else if (timer) {
        const line = hasComp(t, timer, 'timer')!, sec = Number(line.split(' ')[1]);
        make(k, t.replace(`  ${line}`, `  ${line.replace(/^timer \S+/, `timer ${sec + 2}`)}`), {});
      }
    } else if (k === 'add-rule') {
      // A timer and a rule that answers it: whatever the input, the event comes when the timer runs out,
      // unless a reset:all puts the timer back or the scene ends first.
      const secs = 1 + (i % 4), hz = Number(/hz=(\d+)/.exec(t)?.[1] ?? 60), when = secs * hz + 1;
      const stops = /reset:all|load:/.test(t) || when > base.ticks;
      const scene = addEntity(addEntity(t, 'bellx', [`timer ${secs} chimed`]), 'chimex', ['when chimed emit:rung']);
      const line = `expect event rung by ${when}`;
      make(k, `${scene.trimEnd()}\n${line}\n`, { keep: 'others', free: ['bellx', 'chimex'], ...(stops ? {} : { passes: line }) });
    } else if (k === 'remove-goal') {
      const goal = base.scene.split('\n').map((l) => /^expect (?:reach|never) (\S+) (\S+)|^expect gone (\S+)/.exec(l)).find((m) => m)?.slice(1).find((n) => n && !n.startsWith('#') && ents.includes(n));
      if (goal) make(k, removeEntity(t, goal), { error: 'K110' });
    } else if (k === 'standard') {
      if (base.genre === '3d') make(k, addEntity(t, 'sun', ['pos 0 -8 0', 'light white range=20']), { above: 'lite', keep: 'others', free: ['sun'] });
      else if (!/players=/.test(t) && ents.includes('hero') && !/tiles spawn=@:hero/.test(t)) {
        const head = t.split('\n')[0];
        const b = block(t, 'hero')!, comps = t.split('\n').slice(b.start + 1, b.end).map((l) => l.trim().startsWith('ctrl') ? `${l.trim()} player=2` : l.trim());
        make(k, addEntity(t.replace(head, `${head} players=2`), 'hero2', comps), { above: 'lite' });
      } else make(k, addEntity(t, 'hunter', ['pos 1 1', 'box 0.8 0.8', 'vel', `nav ${ents.includes('hero') ? 'hero' : ents[0]} 1`]), { above: 'lite' });
    }
  }
  return out;
}

const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));
/** The changes made on each example: the ones whose keeping can be checked on any scene. */
const ON_EXAMPLES: Change[] = ['format', 'add-far', 'add-rule', 'rename', 'remove-goal'];

/** Each example with its recorded input, played as long as its expects need (as scripts/hashes.ts plays it). */
function examples(): Case[] {
  return readdirSync(EXAMPLES).filter((f) => f.endsWith('.kiln')).sort().map((f) => {
    const scene = readFileSync(EXAMPLES + f, 'utf8').replace(/\r\n/g, '\n');
    const ticks = Math.max(0, ...scene.split('\n').filter((l) => l.startsWith('expect ')).map((l) => Number(/ (?:by|at) (\d+)/.exec(l)?.[1] ?? 0)));
    let input: string | undefined;
    try { input = readFileSync(EXAMPLES + f.replace(/\.kiln$/, '.input'), 'utf8').replace(/\r\n/g, '\n'); } catch { input = ''; }
    return { name: `example-${f.replace(/\.kiln$/, '')}`, genre: 'example' as const, features: [], scene, ticks, file: EXAMPLES + f, input, ...(/physics=rapier/.test(scene) ? { rapier: true } : {}) };
  });
}

/** The whole corpus, the same on every machine: each kind's 32 scenes, the examples, then the changes made on them. */
export function corpus(): Case[] {
  const base: Case[] = [];
  for (const genre of GENRES) for (let seed = 0; seed < SEEDS; seed++) {
    const { c, rapier } = BUILDS[genre](seed + 1, seed);
    const goals = c.s.expects.some((e) => /^expect (reach|gone|event) /.test(e));
    base.push({ name: `${genre}-${String(seed).padStart(2, '0')}`, genre, features: [...new Set(c.features)].sort(), scene: c.s.text(), ticks: c.ticks, ...(rapier ? { rapier } : {}), solve: goals && seed % 4 === 1 });
  }
  const ex = examples();
  return [...base, ...ex, ...base.flatMap((b, i) => changes(b, i)), ...ex.flatMap((b, i) => changes(b, i, ON_EXAMPLES))];
}
