// The checks of S1 (Thrust runner) and S4 (Life board) played on a finished Kiln game with no AI: the
// numbers are the ones of proof/spec-checks. A game is known only by what a player has: the words on
// the screen, what the pointer is over, keys and clicks. No name inside a game is used, so it works on
// a game it has not seen, and what it cannot tell without knowing the game is "cannot measure", never
// a pass.
//   node scripts/blackbox.ts S1|S4 GAME_DIR...     one line a game, then why for each check not passed
// The rules, and how it did on games whose verdicts are recorded, are in docs/EXP-EFFORT-2026-12-22.ko.md. "Not shown" is what a picture alone tells (lines
// between cells, colours a person can tell apart): it is left to a judge and said there.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { loadMods } from '../src/load.ts';
import type { Mods } from '../src/run.ts';
import { kept, parseScene, take } from '../src/scene.ts';
import { labelText, step } from '../src/sim.ts';
import { arrive, back, more, stored, write } from '../src/stay.ts';
import type { Store } from '../src/stay.ts';
import '../src/car.ts';
import '../src/rules.ts';
import '../src/ui.ts';
import '../src/widgets.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

export type Say = { v: 'pass' | 'fail' | 'none'; why: string };
const ONE = 65536, pass = (why = ''): Say => ({ v: 'pass', why }), fail = (why: string): Say => ({ v: 'fail', why }), none = (why: string): Say => ({ v: 'none', why });
const all = (...cs: [boolean, string][]): Say => { const bad = cs.filter((c) => !c[0]).map((c) => c[1]); return bad.length ? fail(bad.join('; ')) : pass(); };

type Key = [string, boolean];
/** A key as the page sends it: its own name and its action together (web/player.ts KEYS). */
const PAGE: Record<string, string> = { space: 'a', z: 'a', x: 'b', d: 'right', s: 'down', w: 'up' };
const sent = (ks: Key[]): Key[] => ks.flatMap(([k, on]): Key[] => (PAGE[k] ? [[k, on], [PAGE[k], on]] : [[k, on]]));
type Scenes = Map<string, { text: string; mods: Mods }>;
/** The page shows a scene that asked for another this long, then opens it (web/player.ts). */
const LEAVE = 36;
/** A game being played: the world, the hands on it, and the scenes it may go to. */
export class Play {
  w!: World; scenes: Scenes; scene = ''; handed: string | undefined; store: Store = stored(undefined);
  /** Set once the scene has asked for another: which, what it hands over, and when it opens. */
  leaving: { to: string; keep: string; left: number } | null = null;
  /** The button under the pointer: the page draws a light edge on it, whatever the game does (part `hover`). */
  over = -1;
  constructor(scenes: Scenes) { this.scenes = scenes; }
  enter(scene: string, handed?: string): this {
    const s = this.scenes.get(scene);
    if (!s) throw new Error(`cannot read scene '${scene}'`);
    this.scene = scene; this.handed = handed; this.leaving = null; this.over = -1;
    this.w = parseScene(back(s.text, scene, handed), scene).world;
    arrive(this.w, handed); this.store = stored(handed);
    if (handed) take(this.w, handed);
    this.w.pre = s.mods.pre; this.w.post = s.mods.post;
    return this;
  }
  copy(): Play { const c = Object.assign(new Play(this.scenes), this); c.w = cloneWorld(this.w); c.leaving = this.leaving && { ...this.leaving }; return c; }
  go(ticks: number, first: Key[] = []): this {
    for (let i = 0; i < ticks; i++) {
      const heard = this.w.events.length;
      step(this.w, i || !first.length ? undefined : new Map([[this.w.tick, sent(first)]]));
      write(this.w, heard, this.store);
      const load = this.w.events.slice(heard).find((e) => e.name === 'load' && e.a);
      if (load && !this.leaving) this.leaving = { to: load.a, keep: kept(this.w) + more(this.w, this.scene, this.handed, this.store), left: LEAVE };
      else if (this.leaving && --this.leaving.left <= 0) this.enter(this.leaving.to, this.leaving.keep || undefined);
    }
    return this;
  }
  /** Until the scene asked for is open. */
  settle(): this { for (let i = 0; i < 3 && this.leaving; i++) this.go(this.leaving.left + 2); return this; }
  key(k: string, hold = 3, after = 5): this { return this.go(hold, [[k, true]]).go(after, [[k, false]]); }
  at(x: number, y: number, ticks = 2): this { this.over = this.under(x, y)[0] ?? -1; return this.go(ticks, [[`@${Math.round(x * ONE)},${Math.round(y * ONE)}`, true]]); }
  /** The mouse button, and as the page does it a tap on every button whose box is there. */
  click(x: number, y: number): this {
    this.at(x, y);
    const on = this.under(x, y);
    return this.go(3, [['mouse', true], ...on.map((id): Key => [`tap:${this.w.names[id]}`, true])]).go(4, [['mouse', false]]);
  }
  under(x: number, y: number): number[] {
    const X = x * ONE, Y = y * ONE;
    return this.w.query('button', 'pos', 'box').filter((id) => { const q = this.w.get(id, 'pos')!, b = this.w.get(id, 'box')!; return X >= (q.x as number) && X < (q.x as number) + (b.w as number) && Y >= (q.y as number) && Y < (q.y as number) + (b.h as number); });
  }
  /** A button laid out on the screen (`pin`, `in` a grid) has no place in the world: it is tapped, or hovered, itself. */
  tap(id: number): this { this.over = id; return this.go(3, [[`tap:${this.w.names[id]}`, true]]).go(4); }
  /** Every text on a label, as it is read. A `menu` is on the screen only while the game is paused. */
  words(): string[] { return this.w.query('label').filter((id) => this.w.paused || !this.w.has(id, 'menu')).map((id) => labelText(this.w, id).trim()).filter(Boolean); }
  has(re: RegExp): boolean { return this.words().some((t) => re.test(t)); }
  num(re: RegExp): number { for (const t of this.words()) { const m = re.exec(t); if (m) return Number(m[1]); } return NaN; }
  state(): string { return JSON.stringify(this.w.query('pos').map((id) => { const p = this.w.get(id, 'pos')!; return [p.x, p.y]; })); }
}

export async function open(dir: string): Promise<Play> {
  const names = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort(), cfg = join(dir, 'kiln.json');
  const start = existsSync(cfg) ? (JSON.parse(readFileSync(cfg, 'utf8')).start as string | undefined) ?? names[0] : names[0];
  if (!start) throw new Error('no scene');
  const scenes: Scenes = new Map();
  for (const n of names) { const text = readFileSync(join(dir, n), 'utf8'); scenes.set(n, { text, mods: await loadMods(text, join(dir, n)) }); }
  return new Play(scenes).enter(start).go(3);
}

// ---------- S4 ----------

const W = 40, H = 30, NAMES = ['Play', 'Step', 'Clear', 'Random', 'Slower', 'Faster', 'Undo', 'Glider', 'Blinker', 'Block'];
type Cell = [number, number];
class Board {
  p: Play; x0 = 0; y0 = 0; dx = 1; dy = 1;
  spots = new Map<string, { id: number; x: number; y: number; laid: boolean }>();
  constructor(p: Play) { this.p = p; }
  cell(p = this.p): Cell | null { for (const t of p.words()) { const m = /Cell\s*(\d+)\s*,\s*(\d+)/i.exec(t); if (m) return [+m[1], +m[2]]; } return null; }
  /** Where the board is, by moving the pointer and reading `Cell C,R`. */
  find(): boolean {
    const p = this.p.copy(), seen: [number, number, Cell][] = [];
    for (let y = -20; y <= 60; y += 4) for (let x = -40; x <= 100; x += 4) { const c = this.cell(p.at(x + 0.37, y + 0.41)); if (c) seen.push([x + 0.37, y + 0.41, c]); }
    if (!seen.length) return false;
    const line = (at: (s: typeof seen[number]) => [number, number]): [number, number] => {
      const lo = seen.reduce((a, b) => (at(b)[1] < at(a)[1] ? b : a)), hi = seen.reduce((a, b) => (at(b)[1] > at(a)[1] ? b : a));
      return [(at(hi)[0] - at(lo)[0]) / Math.max(1, at(hi)[1] - at(lo)[1]), at(lo)[0]];
    };
    // Edges by halving: the least x whose column is c, and the same for the last column.
    const edge = (axis: 0 | 1, want: number): number => {
      const s = seen.find((q) => q[2][axis] >= want) ?? seen.at(-1)!, size = line((q) => [q[axis], q[2][axis]])[0] || 1;
      let a = s[axis] - (s[2][axis] - want + 1.5) * size, b = s[axis] - (s[2][axis] - want - 1) * size;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2, c = this.cell(p.at(axis ? s[0] : m, axis ? m : s[1])); if (c && c[axis] >= want) b = m; else a = m; }
      return b;
    };
    this.x0 = edge(0, 0); this.y0 = edge(1, 0); this.dx = (edge(0, 30) - this.x0) / 30; this.dy = (edge(1, 20) - this.y0) / 20;
    for (const n of NAMES) {
      const named = this.p.w.query('label').filter((i) => labelText(this.p.w, i).trim() === n), id = named.find((i) => this.p.w.has(i, 'button')) ?? named[0], q = id === undefined ? undefined : this.p.w.get(id, 'pos'), b = id === undefined ? undefined : this.p.w.get(id, 'box');
      if (id !== undefined && q) this.spots.set(n, { id, x: ((q.x as number) + ((b?.w as number) ?? 0) / 2) / ONE, y: ((q.y as number) + ((b?.h as number) ?? 0) / 2) / ONE, laid: false });
      else if (id !== undefined && this.p.w.has(id, 'button')) this.spots.set(n, { id, x: -90, y: -90, laid: true });
    }
    return true;
  }
  xy([c, r]: Cell): [number, number] { return [this.x0 + (c + 0.5) * this.dx, this.y0 + (r + 0.5) * this.dy]; }
  press(n: string, p = this.p): void { const s = this.spots.get(n)!; if (s.laid) p.tap(s.id); else p.click(s.x, s.y); this.away(p); }
  away(p = this.p): void { p.at(-90, -90); }
  flip(c: Cell, p = this.p): void { p.click(...this.xy(c)); }
  alive(p = this.p): number { return p.num(/Alive\s*:?\s*(\d+)/i); }
  gen(p = this.p): number { return p.num(/Generation\s*:?\s*(\d+)/i); }
  speed(p = this.p): number { for (const t of p.words()) if (/speed|per s|\/ ?s|gen/i.test(t) && !/^Generation/i.test(t)) { const m = /(\d+)/.exec(t); if (m) return +m[1]; } return NaN; }
  /** Is this cell alive? A copy of the game is clicked there: alive goes down when it was. */
  on(c: Cell): boolean { const p = this.p.copy(), was = this.alive(p); this.flip(c, p); return this.alive(p) < was; }
  /** What a button looks like: its colour, and whatever else on it the rules of drawing read. */
  looks(n: string, p = this.p): string { const id = this.spots.get(n)!.id; return JSON.stringify(['sprite', 'label', 'outline', 'pos', 'box'].map((c) => p.w.has(id, c) ? p.w.read(id, c) : 0)); }
  /** Everything drawn over or around a button, for a mark that is a thing of its own. */
  near(n: string, p = this.p): string { const s = this.spots.get(n)!; return (p.over === s.id && !p.w.get(s.id, 'theme')?.hover ? 'edge' : '') + this.looks(n, p) + JSON.stringify(p.w.query('pos').filter((i) => { const q = p.w.get(i, 'pos')!, b = p.w.get(i, 'box'); return b && Math.abs(((q.x as number) + (b.w as number) / 2) / ONE - s.x) < 1 && Math.abs(((q.y as number) + (b.h as number) / 2) / ONE - s.y) < 1; }).map((i) => [p.w.read(i, 'pos'), p.w.read(i, 'box'), p.w.read(i, 'sprite')])); }
  drag(from: Cell, to: Cell, ticks: number, p = this.p): void {
    p.at(...this.xy(from)).go(2, [['mouse', true]]);
    const n = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
    if (ticks) for (let i = 1; i <= n; i++) p.at(...this.xy([from[0] + Math.sign(to[0] - from[0]) * i, from[1] + Math.sign(to[1] - from[1]) * i]), ticks);
    else p.at(...this.xy(to), 1);
    p.go(4, [['mouse', false]]);
  }
}

export async function s4(dir: string): Promise<Record<string, Say>> {
  const fresh = async (): Promise<Board> => { const b = new Board(await open(dir)); if (!b.find()) throw new Error('no `Cell C,R` under the pointer anywhere'); b.away(); return b; };
  const b0 = await fresh(), lost = NAMES.filter((n) => !b0.spots.has(n)), out: Record<string, Say> = {};
  const again = (): Board => { const b = new Board(b0.p.copy()); Object.assign(b, { x0: b0.x0, y0: b0.y0, dx: b0.dx, dy: b0.dy, spots: b0.spots }); return b; };
  const run = async (n: string, needs: string[], f: (b: Board) => Say | Promise<Say>): Promise<void> => {
    const no = needs.filter((x) => lost.includes(x));
    try { out[n] = no.length ? none(`no button found that reads ${no.join(', ')}`) : await f(again()); } catch (e) { out[n] = fail(`the game stopped: ${(e as Error).message.split('\n')[0]}`); }
  };
  await run('1', [], (b) => all([!lost.length, `no button reads ${lost.join(', ')}`], [b.gen() === 0, `generation ${b.gen()}`], [b.alive() === 0, `alive ${b.alive()}`], [b.speed() === 5, `speed ${b.speed()}`]));
  await run('2', ['Play'], (b) => {
    const seen = [[0, 0], [39, 29]].map((c) => String(b.cell(b.p.at(...b.xy(c as Cell)))));
    b.away(); const was = b.near('Play'), s = b.spots.get('Play')!; if (s.laid) b.p.over = s.id; else b.p.at(s.x, s.y, 4); const over = b.near('Play'); b.away(); b.p.go(4);
    return all([seen[0] === '0,0' && seen[1] === '39,29', `corners read ${seen.join(' and ')}`], [over !== was, 'Play looks the same under the pointer'], [b.near('Play') === was, 'Play does not look as before when the pointer leaves']);
  });
  await run('3', [], (b) => { b.flip([10, 5]); const one = b.alive(); b.flip([10, 5]); return all([one === 1, `alive ${one} after a click`], [b.alive() === 0, `alive ${b.alive()} after a second`]); });
  await run('4', [], (b) => { b.drag([5, 10], [14, 10], 4); const n = b.alive(); b.drag([14, 10], [5, 10], 4); return all([n === 10, `${n} of 10 cells painted by a drag`], [b.alive() === 0, `${b.alive()} left after dragging back from a live one`]); });
  // The same drag in one move of the pointer. The engine keeps one place of the pointer a tick, so a game alone may not see the cells between (#392).
  await run('4 fast', [], (b) => { b.drag([5, 10], [14, 10], 0); return all([b.alive() === 10, `${b.alive()} of 10 cells painted`]); });
  await run('5', ['Blinker'], (b) => {
    const was = b.near('Blinker'); b.press('Blinker'); b.p.go(4); const marked = b.near('Blinker'); b.flip([10, 15]); b.away(); b.p.go(4);
    const n = b.alive(), right = [[10, 15], [11, 15], [12, 15]].every((c) => b.on(c as Cell)), gone = b.near('Blinker') === was; b.flip([20, 20]);
    return all([marked !== was, 'Blinker looks the same once selected'], [n === 3 && right, `alive ${n}, ${right ? '' : 'not '}the three from the clicked cell`], [gone, 'the mark stays after the stamp'], [b.alive() === 4, `alive ${b.alive()} after the next click`]);
  });
  await run('6', ['Blinker', 'Step'], (b) => {
    b.press('Blinker'); b.flip([10, 15]); b.flip([30, 5]); b.press('Step');
    const up = [[11, 14], [11, 15], [11, 16]].every((c) => b.on(c as Cell)) && b.alive() === 3 && b.gen() === 1; b.press('Step');
    return all([up, `after one step: alive ${b.alive()}, not upright`], [[[10, 15], [11, 15], [12, 15]].every((c) => b.on(c as Cell)) && b.alive() === 3 && b.gen() === 2, 'after two steps it is not flat again']);
  });
  await run('7', ['Block', 'Play'], (b) => { b.press('Block'); b.flip([10, 10]); b.press('Play'); b.p.go(90); const st = b.p.has(/Stable/i), play = b.p.has(/^Play$/); b.flip([30, 20]); b.p.go(3); return all([st, 'Stable is not shown'], [b.gen() >= 1 && b.gen() <= 2, `generation ${b.gen()}`], [play, 'the button does not read Play again'], [!b.p.has(/Stable/i), 'Stable stays after a change']); });
  await run('8', ['Glider', 'Faster', 'Play'], (b) => {
    b.press('Glider'); b.flip([36, 26]); for (let i = 0; i < 3; i++) b.press('Faster'); b.press('Play'); b.p.go(90); b.press('Play');
    const g = b.gen(), k = Math.floor(g / 4); while (b.gen() % 4) b.press('Step');
    const m = b.gen() / 4, want = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]].map(([x, y]) => [(36 + m + x) % W, (26 + m + y) % H] as Cell);
    return all([k >= 6, `generation ${g} after 1.5 s at the fastest`], [b.alive() === 5 && want.every((c) => b.on(c)), `alive ${b.alive()}, not a glider ${m} cells down and right`]);
  });
  await run('9', ['Play', 'Step', 'Glider'], (b) => {
    b.press('Glider'); b.flip([5, 5]); b.press('Slower'); b.press('Slower'); b.press('Play'); const reads = b.p.has(/^Pause$/), q = b.p.copy(); b.press('Step'); 
    // The same number of ticks without the click.
    q.go(b.p.w.tick - q.w.tick); const same = b.gen() === b.gen(q); b.press('Play'); const g = b.gen(); b.p.go(150);
    return all([reads, 'the button does not read Pause while it runs'], [same, 'Step moves a running board'], [b.gen() === g, 'Pause does not stop it']);
  });
  await run('10', ['Slower', 'Faster', 'Play', 'Glider'], (b) => {
    const said: number[] = []; for (let i = 0; i < 3; i++) { b.press('Slower'); said.push(b.speed()); } for (let i = 0; i < 5; i++) { b.press('Faster'); said.push(b.speed()); }
    b.press('Glider'); b.flip([5, 5]); b.press('Play'); const g = b.gen(); b.p.go(120); const fast = b.gen() - g; for (let i = 0; i < 4; i++) b.press('Slower'); const h = b.gen(); b.p.go(180); const slow = b.gen() - h;
    return all([said.join() === '2,1,1,2,5,10,30,30', `speeds ${said.join()}`], [Math.abs(fast - 60) <= 4, `${fast} generations in 2 s at 30`], [Math.abs(slow - 3) <= 1, `${slow} in 3 s at 1`]);
  });
  await run('11', ['Random'], async (b) => {
    b.press('Random'); const n = b.alive(), c = await fresh(); c.press('Random');
    const cells = Array.from({ length: 60 }, (_, i) => [(i * 7) % W, (i * 11) % H] as Cell);
    return all([n >= 300 && n <= 500, `${n} of 1200 alive`], [c.alive() === n && cells.every((x) => b.on(x) === c.on(x)), 'another board after a new start']);
  });
  await run('12', ['Undo', 'Clear'], (b) => {
    for (const x of [3, 6, 9]) b.flip([x, 3]); b.press('Clear'); const said = [b.alive()]; for (let i = 0; i < 5; i++) { b.press('Undo'); said.push(b.alive()); }
    for (let i = 0; i < 23; i++) b.flip([i + 1, 9]); for (let i = 0; i < 26; i++) b.press('Undo');
    return all([said.join() === '0,3,2,1,0,0', `alive ${said.join()} over Clear and five Undos`], [b.alive() === 3, `${23 - b.alive()} of 23 changes taken back, not 20`]);
  });
  await run('13', ['Glider'], (b) => { const was = b.near('Glider'); b.press('Glider'); b.p.key('escape'); const gone = b.near('Glider') === was; b.flip([10, 10]); return all([gone, 'the mark stays after Escape'], [b.alive() === 1, `alive ${b.alive()} after one click`]); });
  await run('14', ['Blinker', 'Block'], (b) => {
    b.press('Blinker'); b.flip([10, 15]); b.p.key('n'); const n = b.gen(); b.p.key('c'); const c = [b.alive(), b.gen()].join(); b.p.key('z'); const z = b.alive(); b.p.key('r'); const r = b.alive(); b.p.key('minus'); const m = b.speed(); b.p.key('plus'); const pl = b.speed(); b.p.key('space'); const run1 = b.p.has(/^Pause$/); b.p.go(60); b.p.key('space');
    return all([n === 1, 'N does not step'], [c === '0,0', `C leaves alive,generation ${c}`], [z === 3, `Z after C gives alive ${z}`], [r >= 300, `R gives alive ${r}`], [m === 2 && pl === 5, `minus and plus read ${m}, ${pl}`], [run1 && b.p.has(/^Play$/), 'Space does not start and stop']);
  });
  return out;
}

// ---------- S1 ----------

export async function s1(dir: string): Promise<Record<string, Say>> {
  const p0 = await open(dir), out: Record<string, Say> = {};
  const over = (p: Play): boolean => !!p.leaving || p.has(/Run over/i);
  /** Enter, and until a run is on the screen. */
  const begin = (p: Play): Play => { p.key('enter', 3, 3).settle(); return p; };
  const metres = (p: Play): number => { for (const t of p.words()) if (!/best/i.test(t)) { const m = /(?:Distance\D*?)?(\d+)\s*m\b/i.exec(t) ?? /Distance\D*(\d+)/i.exec(t); if (m) return +m[1]; } return NaN; };
  const coins = (p: Play): number => p.num(/Coins?\D*(\d+)/i), best = (p: Play): number => p.num(/(?<!New )Best\D*(\d+)/i);
  const start = begin(p0.copy());
  const y = (p: Play, id: number): number => (p.w.get(id, 'pos')?.y as number) / ONE;
  // The player is what Space moves up, and nothing else does.
  const up = start.copy().go(20, [['space', true]]), idle = start.copy().go(20);
  const hero = start.w.query('pos', 'box').filter((id) => up.w.has(id, 'pos') && idle.w.has(id, 'pos') && y(up, id) < y(idle, id) - 0.05 && up.w.get(id, 'pos')!.x === idle.w.get(id, 'pos')!.x)[0];
  const run = async (n: string, f: () => Say): Promise<void> => { try { out[n] = f(); } catch (e) { out[n] = fail(`the game stopped: ${(e as Error).message.split('\n')[0]}`); } };
  const finish = (p: Play, most = 3600): Play => { for (let i = 0; i < most && !over(p); i++) p.go(1); return p.settle(); };
  await run('1', () => all([p0.has(/Press Enter/i), 'no `Press Enter`'], [p0.words().some((t) => /[A-Za-z]{3}/.test(t) && !/press|best|coin|distance/i.test(t)), 'no name of the game'], [best(p0) === 0, `best ${best(p0)}`]));
  if (hero === undefined || !Number.isFinite(metres(start))) { for (let n = 2; n <= 12; n++) out[n] = none(hero === undefined ? 'nothing on the screen goes up with Space' : 'no distance in metres on the screen'); return out; }
  // Where something is from left to right as seen beside the player: a game may move the world past them, or them (and the camera) through it.
  const x = (p: Play, id: number): number => (p.w.get(id, 'pos')?.x as number) - (p.w.get(hero, 'pos')!.x as number) + (start.w.get(hero, 'pos')!.x as number);
  const others = (p: Play): number[] => p.w.query('pos', 'box').filter((id) => id !== hero);
  const once = finish(start.copy());
  // A way through, kept as a handful of runs side by side: Space or not for 8 ticks, the ended ones dropped, those left apart in place and speed kept.
  type Run = { p: Play; m: number; hit: boolean };
  let runs: Run[] = [{ p: start.copy(), m: 0, hit: false }], far = start, later = start, most = 0, sweeperDeath = false, coinSeen = false, coinGone = false;
  const kinds = new Set<string>(), colours = new Map<string, number>(), speeds: [number, number][] = [];
  const floorY = (() => { const q = start.copy(); let v = 0; for (let i = 0; i < 240 && !over(q); i++) { q.go(1); v = Math.max(v, y(q, hero) + (q.w.get(hero, 'box')!.h as number) / ONE); } return v; })();
  const ceilY = (() => { const q = start.copy().go(1, [['space', true]]); let v = Infinity; for (let i = 0; i < 240 && !over(q); i++) { q.go(1); v = Math.min(v, y(q, hero)); } return v; })();
  // The colour of what covers most of the screen (of a floor a mile long, only what a screen holds counts).
  const biggest = (p: Play): string => { let a = 0, c = ''; for (const id of others(p)) { const b = p.w.get(id, 'box')!, s = p.w.get(id, 'sprite'), v = Math.min(40, (b.w as number) / ONE) * Math.min(30, (b.h as number) / ONE); if (s && v > a) { a = v; c = `${s.color} ${s.image ?? ''}`; } } const sky = p.w.query('sky')[0]; return c + (sky === undefined ? '' : JSON.stringify(p.w.read(sky, 'sky'))); };
  // A narrow search first. That it ran out says little (a wider one got through two games it had given up on): then once more, wider and finer.
  for (const [ticks, wide, fine] of [[8, 28, 3], [4, 160, 8]]) {
    if (ticks !== 8) { if (runs.length || most >= 1000) break; runs = [{ p: start.copy(), m: 0, hit: false }]; most = 0; speeds.length = 0; colours.clear(); }
    const from = performance.now();
    while (runs.length && most < 1100 && performance.now() - from < 90_000) {
      const next = new Map<string, Run>();
      for (const r of runs) for (const hold of [false, true]) {
        const q = r.p.copy(), c0 = coins(q), before = new Map(others(q).map((id) => [id, [x(q, id), q.w.get(id, 'pos')!.y as number]]));
        q.go(ticks, [['space', hold]]);
        const hb = q.w.get(hero, 'box')!, hp = q.w.get(hero, 'pos')!;
        for (const id of others(q)) {
          const was = before.get(id), now = q.w.get(id, 'pos')!, bx = q.w.get(id, 'box')!;
          if (!was || x(q, id) >= was[0] || x(q, id) < -ONE || was[0] - x(q, id) > 4 * ONE) continue;
          const moves = Math.abs((now.y as number) - was[1]) > 300, top = (now.y as number) / ONE, end = top + (bx.h as number) / ONE;
          const touch = over(q) && (hp.x as number) < (now.x as number) + (bx.w as number) + ONE / 4 && (now.x as number) < (hp.x as number) + (hb.w as number) + ONE / 4 && (hp.y as number) < (now.y as number) + (bx.h as number) + ONE / 4 && (now.y as number) < (hp.y as number) + (hb.h as number) + ONE / 4;
          if (moves) { kinds.add('sweeper'); if (touch) sweeperDeath = true; } else kinds.add(end > floorY - 0.1 ? 'floor' : top < ceilY + 0.1 ? 'ceiling' : 'float');
        }
        if (coins(q) > c0) { coinSeen = true; coinGone = true; }
        if (over(q)) continue;
        const m = metres(q), k = `${Math.round(y(q, hero) * fine)}|${Math.round((y(q, hero) - y(r.p, hero)) * (ticks === 8 ? 2 : 3) * fine)}`;
        if (!next.has(k)) next.set(k, { p: q, m, hit: false });
      }
      runs = [...next.values()]; if (runs.length > wide) runs = runs.filter((_, i) => i % Math.ceil(runs.length / wide) === 0);
      if (runs[0]) { far = runs[0].p; most = Math.max(most, runs[0].m); if (most < metres(once) + 40) later = far; const c = biggest(far); if (!colours.has(c)) colours.set(c, runs[0].m); speeds.push([far.w.tick, most]); }
    }
  }
  const rate = (from: number, to: number): number => { const a = speeds.find((s) => s[1] >= from), b = speeds.find((s) => s[1] >= to); return a && b && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : NaN; };
  await run('2', () => { const q = start.copy(), d0 = metres(q); q.go(60); const y1 = y(q, hero); let left = false; for (let i = 0; i < 30 && !left && !over(q); i++) { const xs = new Map(others(q).map((id) => [id, x(q, id)])); q.go(8); left = others(q).some((id) => x(q, id) < (xs.get(id) ?? -Infinity)); } return all([metres(q) > d0 || over(q), 'the distance does not count'], [left, 'nothing comes from the right'], [y1 >= y(start, hero) - 0.01, 'the player does not fall'], [!Number.isNaN(coins(q)), 'no coins on the screen']); });
  await run('3', () => { const q = start.copy(), ys = [y(q, hero)]; q.go(1, [['space', true]]); for (let i = 0; i < 100 && !over(q); i++) { q.go(1); ys.push(y(q, hero)); } const d = ys.slice(1, 12).map((v, i) => ys[i] - v), stop = ys.at(-1) === ys.at(-2); return all([ys[30] < ys[0], 'Space does not lift the player'], [d[10] > d[0], 'it does not rise faster the longer'], [stop && !over(q), 'it does not come to rest at the ceiling']); });
  await run('4', () => { const no = ['floor', 'ceiling', 'float', 'sweeper'].filter((k) => !kinds.has(k)); return no.length ? (most >= 500 ? fail(`never seen: ${no.join(', ')}`) : none(`not seen in ${most} m: ${no.join(', ')}`)) : pass(); });
  await run('5', () => (coinSeen && coinGone ? pass() : none(`no coin was met in ${most} m`)));
  await run('6', () => { if (!over(once)) return none('an untouched run did not end in 60 s'); const s = once.state(), q = once.copy().go(60); return all([Number.isFinite(metres(once)) && Number.isFinite(coins(once)) && Number.isFinite(best(once)), 'the panel lacks distance, coins or best'], [once.has(/New best/i), 'no `New best` on the first run'], [q.state() === s, 'things still move after the run']); });
  await run('7', () => { const long = finish(later.copy().go(1, [['space', false]])), m1 = metres(long); begin(long); const zero = metres(long), c = coins(long); finish(long); const m2 = metres(long); if (!(m1 > m2)) return none(`no longer run to compare (${m1} m, then ${m2} m)`); return all([zero === metres(start) && c === 0, `the new run is at ${zero} m, ${c} coins as it starts, the first was at ${metres(start)} m`], [best(long) === m1, `best ${best(long)} after ${m1} m`], [!long.has(/New best/i), '`New best` on a shorter run']); });
  await run('8', () => { const q = once.copy(), m = metres(q); begin(q); finish(q); return all([metres(q) === m, `untouched runs end at ${m} m and ${metres(q)} m`]); });
  await run('9', () => { const q = start.copy().go(30); const still = q.copy(); q.key('p', 3, 3); const said = q.has(/^Paused\b/i), s = q.state(), d = metres(q); q.go(120); const held = q.state() === s && metres(q) === d; q.key('p', 3, 1); const back = !q.has(/^Paused\b/i); q.go(30); still.go(30); return all([said, 'no `Paused`'], [held, 'something moves while paused'], [back, '`Paused` stays'], [metres(q) >= d && !Number.isNaN(metres(q)) && q.state() !== s, 'it does not go on']); });
  await run('10', () => { if (most < 1000) return none(`the way through was followed for ${most} m`); const n = [...colours.values()], k = rate(900, 1000) / rate(2, 25); return all([colours.size >= 3 && n.some((m) => m >= 500 && m < 540) && n.some((m) => m >= 1000 && m < 1060), `colours change at ${n.join(', ')} m`], [k >= 1.9, `${k.toFixed(2)} times the first speed`]); });
  await run('11', () => (sweeperDeath ? pass() : none('no run ended at something that moves up and down')));
  await run('12', () => (most >= 1000 ? pass(`${most} m`) : runs.length ? none(`time ran out at ${most} m`) : fail(`no way on after ${most} m among the runs tried`)));
  return out;
}

if (process.argv[1] && basename(process.argv[1]) === 'blackbox.ts') {
  const [spec, ...dirs] = process.argv.slice(2), f = spec === 'S1' ? s1 : spec === 'S4' ? s4 : undefined;
  if (!f || !dirs.length) { console.log('node scripts/blackbox.ts S1|S4 GAME_DIR...'); process.exit(2); }
  const log = console.log; console.log = () => {}; // a game's own console.log
  for (const d of dirs) {
    let r: Record<string, Say>;
    try { r = await f(resolve(d)); } catch (e) { log(`BLACKBOX ${JSON.stringify({ spec, game: d, error: (e as Error).message.split('\n')[0] })}`); continue; }
    const of = (v: string): string[] => Object.entries(r).filter((x) => x[1].v === v).map((x) => x[0]);
    log(`BLACKBOX ${JSON.stringify({ spec, game: d, pass: of('pass').length, fail: of('fail'), none: of('none') })}`);
    for (const [n, s] of Object.entries(r)) if (s.v !== 'pass') log(`  ${n} ${s.v === 'none' ? 'cannot measure' : 'fail'}: ${s.why}`);
  }
}
