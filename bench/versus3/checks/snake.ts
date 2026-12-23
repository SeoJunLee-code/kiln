import { colourAt } from '../look.ts';
import { inside, Unreached, type Check, type Stage } from '../stage.ts';

type Cell = [number, number];
const EVERY = 8, DIRS: Record<string, Cell> = { Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1] };
interface Board { head?: Cell; body: Cell[]; food: Cell[]; heads: number }

function board(s: Stage): Board {
  const b: Board = { body: [], food: [], heads: 0 };
  for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
    const c = colourAt(s.picture, 100 + 40 * x, 70 + 40 * y);
    if (c === 'yellow') { b.head = [x, y]; b.heads++; } else if (c === 'green') b.body.push([x, y]); else if (c === 'red') b.food.push([x, y]);
  }
  return b;
}
const score = (s: Stage): number => inside(s.all, 'blue', 0, 8, 960, 44).length;

/** Food may lie in the first two cells ahead (two games in 237), the next one right behind it (one in 236 of those), and is eaten before a check has looked:
 * as many cells as squares more, by luck and by no fault of the game. */
const early = (s: Stage, b: Board): number => { const n = score(s); return b.body.length === 2 + n ? n : 0; };

class Snake {
  dir = 'Right';
  b!: Board;
  readonly s: Stage;
  constructor(s: Stage) { this.s = s; }
  /** Into the game, and to just after a move, so that each EVERY frames from here are one move. */
  async begin(): Promise<void> {
    await this.s.start(); this.b = await still(this.s);
    if (!this.b.head) throw new Unreached('no yellow head on the board');
    const was = `${this.b.head}`;
    for (let i = 0; i < 30; i++) { await this.s.step(1); this.b = board(this.s); if (this.b.head && `${this.b.head}` !== was) { await this.s.step(2); return; } }
    throw new Unreached('the snake does not move');
  }
  async move(key?: string): Promise<void> {
    if (key) { await this.s.hold(key); await this.s.wait(2); await this.s.letGo(key); await this.s.step(EVERY - 2); const [x, y] = DIRS[key], [a, b] = DIRS[this.dir]; if (x !== -a || y !== -b) this.dir = key; } else await this.s.step(EVERY);
    this.b = board(this.s);
  }
  get over(): boolean { return this.s.bar('magenta'); }
  /** One move towards the food, or a cell, that runs into nothing, by the shortest free way. */
  async towards(to?: Cell): Promise<void> {
    const { head, body } = this.b, food = to ? [to] : this.b.food;
    if (!head || !food.length) throw new Unreached(head ? 'no food on the board' : 'the head is gone from the board');
    const shut = new Set(body.map(String)), from = new Map<string, string>([[String(head), '']]), queue: Cell[] = [head], [bx, by] = DIRS[this.dir];
    let first: string | undefined, spare: string | undefined;
    while (queue.length && !first) {
      const [x, y] = queue.shift()!;
      for (const [k, [dx, dy]] of Object.entries(DIRS)) {
        const n: Cell = [x + dx, y + dy], at = String(n);
        if (n[0] < 0 || n[1] < 0 || n[0] > 19 || n[1] > 11 || shut.has(at) || from.has(at) || (`${[x, y]}` === `${head}` && dx === -bx && dy === -by)) continue;
        const f = from.get(`${[x, y]}`) || k;
        from.set(at, f); spare ??= f; queue.push(n);
        if (at === String(food[0])) { first = f; break; }
      }
    }
    const key = first ?? spare;
    await this.move(key === this.dir ? undefined : key);
  }
  async eat(times: number): Promise<void> {
    for (let n = 0; n < times; n++) {
      const long = this.b.body.length;
      for (let i = 0; ; i++) {
        await this.towards();
        if (this.over) throw new Unreached('the game ended on the way to the food');
        if (this.b.body.length > long) break;
        if (i > 60) throw new Unreached('the head reaches the food and the snake does not grow');
      }
    }
  }
}

/** The board, not caught in the one picture in which a head that glides is between two cells. */
async function still(s: Stage): Promise<Board> { await s.until(() => board(s).heads > 0, 6, 1); return board(s); }
const show = (c?: Cell): string => (c ? `column ${c[0] + 1}, row ${c[1] + 1}` : 'nowhere');
export const checks: Check[] = [
  { says: 'title screen, Enter starts the game', run: (s) => s.titled() },
  { says: 'three cells in the middle, one red food, no score', async run(s) {
    await s.start(); const b = await still(s), ate = early(s, b);
    if (b.heads !== 1) return `${b.heads} yellow cells`;
    if (b.body.length !== 2 + ate) return `${b.body.length} green cells`;
    if (b.food.length !== 1) return `${b.food.length} red cells`;
    if (Math.abs(b.head![0] - 10) > 3 || Math.abs(b.head![1] - 5.5) > 2) return `the head is in ${show(b.head)}`;
    if (score(s) !== ate) return `${score(s)} blue squares at the start`;
    const out = s.all.filter((p) => p.colour !== 'blue' && (p.cx < 80 || p.cx > 880 || p.cy < 50 || p.cy > 530));
    if (out.length) return `${out[0].colour} outside the board`;
  } },
  { says: 'a cell every 8 steps to the right', async run(s) {
    const g = new Snake(s); await g.begin(); const from = g.b.head!;
    for (let i = 1; i <= 4; i++) { await g.move(); if (String(g.b.head) !== String([from[0] + i, from[1]])) return `after ${8 * i} steps from ${show(from)} the head is in ${show(g.b.head)}`; }
  } },
  { says: 'arrows turn; the opposite direction does nothing', async run(s) {
    const g = new Snake(s); await g.begin(); let [x, y] = g.b.head!;
    for (const [key, dx, dy] of [['Left', 1, 0], ['Up', 0, -1], ['Down', 0, -1], ['Left', -1, 0], ['Right', -1, 0], ['Down', 0, 1], ['Up', 0, 1]] as const) {
      await g.move(key); x += dx; y += dy;
      if (g.over) return `${key} ended the game`;
      if (String(g.b.head) !== String([x, y])) return `after ${key} the head is in ${show(g.b.head)}, not ${show([x, y])}`;
    }
  } },
  { says: 'food makes it one longer, new food comes, one blue square each', async run(s) {
    const g = new Snake(s); await g.begin(); const ate = early(s, g.b), places = new Set<string>();
    for (let n = 1; n <= 4; n++) {
      places.add(String(g.b.food[0]));
      await g.eat(1);
      if (g.b.body.length !== 2 + ate + n) return `${g.b.body.length + 1} cells after ${n} food`;
      if (g.b.food.length !== 1) return `${g.b.food.length} red cells after ${n} food`;
      if (score(s) !== ate + n) return `${score(s)} blue squares after ${n} food`;
    }
    if (places.size < 3) return 'the food keeps coming to the same cells';
  } },
  { says: 'the edge ends the game; Enter begins a new one from the start', async run(s) {
    const g = new Snake(s); await g.begin(); await g.eat(1);
    if (g.dir === 'Down') await g.move('Right');
    if (g.over) throw new Unreached('the game ended too early');
    for (let i = 0; i < 14 && !g.over; i++) await g.move(i ? undefined : 'Up');
    if (!await s.until(() => g.over, 60)) return 'no magenta bar after the head ran into the edge';
    await s.press('Enter'); if (!await s.until(() => !g.over && !!board(s).head, 90, 2)) return 'Enter does not leave the end screen';
    const b = board(s);
    if (b.body.length !== 2 || score(s)) return `the new game starts with ${b.body.length + 1} cells and ${score(s)} blue squares`;
  } },
  { says: 'the body ends the game', async run(s) {
    const g = new Snake(s); await g.begin(); await g.eat(4);
    // To the middle first, by free cells; then a tight circle.
    for (let i = 0; i < 40 && !g.over && !(Math.abs(g.b.head![0] - 10) < 2 && Math.abs(g.b.head![1] - 6) < 1); i++) await g.towards([10, 6]);
    for (let i = 0; i < 2 && !g.over; i++) await g.move(g.dir);
    const turns = { Right: ['Down', 'Left', 'Up'], Left: ['Up', 'Right', 'Down'], Up: ['Right', 'Down', 'Left'], Down: ['Left', 'Up', 'Right'] }[g.dir]!;
    if (g.over) throw new Unreached('the game ended too early');
    for (const k of turns) await g.move(k);
    // A second for the end screen, but not for a snake that goes on: from the middle it would be at the edge by then, and that ends the game too.
    let last = String(board(s).head), on = 0;
    for (let n = 0; n < 30 && !g.over; n++) { await s.step(2); const h = board(s).head; if (h && String(h) !== last) { last = String(h); if (++on > 1) return 'the snake goes on through its body'; } }
    if (!g.over) return 'no magenta bar after the head ran into the body';
  } },
  { says: 'P stops the game and lets it go on', async run(s) {
    const g = new Snake(s); await g.begin(); await s.press('P'); await s.look(); const was = board(s).head;
    await s.step(50); if (String(board(s).head) !== String(was)) return 'the snake moves on after P';
    if (s.bar('magenta') || s.bar('cyan')) return 'a bar is on the screen while the game is stopped';
    await s.press('P'); await s.step(20); if (String(board(s).head) === String(was)) return 'the snake does not go on after the second P';
  } },
];
/** Steps of 1/60 s for one thing the game does by itself: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> { const g = new Snake(s); await g.begin(); const from = g.b.head![0], began = s.frames; /* Between two cells, where a game may draw it on a fast screen, no cell has the head. */ while ((board(s).head?.[0] ?? 0) < from + 5 && s.frames - began < 200) await s.step(1); return s.frames - began; }
