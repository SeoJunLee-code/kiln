// A meaning table made into a Kiln scene: where each thing stands and which numbers the table left
// open, by what the things do to one another (what falls is met at the bottom, what is pushed onto
// marks needs a floor plan that can be solved), never by which sentence it was. The rules
// themselves are in parts.ts; this writes one `rule` line for each of the table's.
import { glyphOf } from './nouns.ts';
import { korean, wordOf } from './table.ts';
import type { Rule, Table, Thing } from './table.ts';

/** `solution`: for a floor of boxes, the steps that solve it, known because the floor was made by taking them back. */
export interface Game { scene: string; bind: Record<string, string>; chosen: { what: string; value: number; says: string }[]; keys: { key: string; does: string; who: number }[]; lines: string[]; look: Look[]; says: Says; solution?: [number, number][]; W: number; H: number }

/** What a word of the sentence is on the screen: a picture sign on a coloured box or round. */
export interface Look { at: [number, number] | null; word: string; color: string; shape: 'box' | 'round'; glyph: string }
/** How the numbers and the end are written on the screen: {n} stands for the number. */
export interface Says { counts: Record<string, string>; win: string; lose: string }

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r2 = (v: number): string => String(+v.toFixed(2));
export const safe = (s: string): string => s.replace(/[@:]/g, '_');
const COLORS: Record<string, string> = { red: '#e5484d', green: '#46a758', blue: '#3b82f6', yellow: '#f5d90a', white: '#f4f4f5', black: '#27272a', purple: '#8e4ec6', orange: '#f76b15', pink: '#e93d82', gold: '#ffc53d', brown: '#a18072', gray: '#8b8d98' };
const PALETTE = ['#f5a524', '#e5484d', '#46a758', '#8e4ec6', '#00a2c7', '#e93d82', '#c2a633', '#8b8d98'];

/** Walks a maze out of solid ground (depth first), then opens some walls so there is more than one way. */
function maze(W: number, H: number, rnd: () => number): string[][] {
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => '#')), st: [number, number][] = [[1, 1]];
  g[1][1] = '.';
  while (st.length) {
    const [x, y] = st.at(-1)!, d = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([a, b]) => g[y + b]?.[x + a] === '#' && x + a > 0 && y + b > 0 && x + a < W - 1 && y + b < H - 1);
    if (!d.length) { st.pop(); continue; }
    const [a, b] = d[Math.floor(rnd() * d.length)];
    g[y + b / 2][x + a / 2] = g[y + b][x + a] = '.';
    st.push([x + a, y + b]);
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (g[y][x] === '#' && ((g[y][x - 1] === '.' && g[y][x + 1] === '.') !== (g[y - 1][x] === '.' && g[y + 1][x] === '.')) && rnd() < 0.3) g[y][x] = '.';
  }
  return g;
}
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Steps from a cell to every other that can be walked to. */
function steps(g: string[][], from: [number, number], stop?: (x: number, y: number) => boolean): Map<string, number> {
  const d = new Map([[`${from}`, 0]]), q = [from];
  for (let i = 0; i < q.length; i++) for (const [a, b] of DIRS) {
    const x = q[i][0] + a, y = q[i][1] + b;
    if (g[y]?.[x] !== '.' || d.has(`${x},${y}`) || stop?.(x, y)) continue;
    d.set(`${x},${y}`, d.get(`${q[i]}`)! + 1); q.push([x, y]);
  }
  return d;
}

/** A floor of boxes that can be solved: they begin on the marks and are pulled off them; back again is the solution. */
function boxes(W: number, H: number, n: number, rnd: () => number): { g: string[][]; me: [number, number]; box: [number, number][]; mark: [number, number][]; solution: [number, number][] } {
  for (;;) {
    const g = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (!x || !y || x === W - 1 || y === H - 1 || rnd() < 0.08 ? '#' : '.')));
    const open: [number, number][] = [];
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (g[y][x] === '.') open.push([x, y]);
    const mark: [number, number][] = [];
    while (mark.length < n && open.length) { const c = open.splice(Math.floor(rnd() * open.length), 1)[0]; if (mark.every((m) => Math.abs(m[0] - c[0]) + Math.abs(m[1] - c[1]) > 2)) mark.push(c); }
    if (mark.length < n) continue;
    const box = mark.map((m): [number, number] => [...m]), at = (x: number, y: number): number => box.findIndex((b) => b[0] === x && b[1] === y);
    let me: [number, number] | undefined;
    const back: [number, number][] = []; // the steps taken, each to be undone from the last on
    const walkTo = (to: [number, number]): boolean => {
      const d = steps(g, me!, (x, y) => at(x, y) >= 0);
      if (!d.has(`${to}`)) return false;
      const path: [number, number][] = [];
      let c = to;
      while (`${c}` !== `${me}`) { const p = DIRS.map(([a, b]): [number, number] => [c[0] - a, c[1] - b]).find((q) => d.get(`${q}`) === d.get(`${c}`)! - 1)!; path.unshift([c[0] - p[0], c[1] - p[1]]); c = p; }
      back.push(...path); me = to;
      return true;
    };
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      let pulled = 0;
      for (let tries = 0; tries < 30 && pulled < 3; tries++) {
        const [a, b] = DIRS[Math.floor(rnd() * 4)], [x, y] = box[i], near: [number, number] = [x + a, y + b];
        if (g[y + b]?.[x + a] !== '.' || at(x + a, y + b) >= 0) continue;
        me ??= near;
        if (!walkTo(near)) continue;
        const go = 1 + Math.floor(rnd() * 3);
        for (let s = 0; s < go; s++) {
          const nx = me[0] + a, ny = me[1] + b;
          if (g[ny]?.[nx] !== '.' || at(nx, ny) >= 0) break;
          box[i] = me; me = [nx, ny]; back.push([a, b]); pulled++;
        }
      }
      if (mark.some((m) => `${m}` === `${box[i]}`)) ok = false;
    }
    if (ok && me) return { g, me, box, mark, solution: back.reverse().map(([a, b]): [number, number] => [-a || 0, -b || 0]) };
  }
}

export function compose(t: Table, seed = 1): Game {
  const rnd = rng(seed), ko = korean(t), W = 24, H = 14, chosen: Game['chosen'] = [], say = (id: string): string => { const x = t.things.find((o) => o.id === id), w = wordOf(t, id); return x?.who && t.things.some((o) => o !== x && o.who && wordOf(t, o.id) === w) ? `${w} ${x.who}` : w; };
  const has = (form: string): boolean => t.place.some((p) => p.form === form), from = (id: string): string | undefined => t.place.find((p) => p.of === id && p.form.startsWith('from-'))?.form.slice(5);
  const rules: Rule[] = t.rules.map((r) => ({ ...r, when: [...r.when], if: r.if && [...r.if], do: r.do.map((d) => [...d]) }));
  const things: Thing[] = t.things.map((x) => ({ ...x })), get = (id: string): Thing | undefined => things.find((x) => x.id === id);
  const when = (w: string, a?: string): Rule[] => rules.filter((r) => r.when[0] === w && (a === undefined || r.when.includes(a))), does = (d: string, a?: string): Rule[] => rules.filter((r) => r.do.some((x) => x[0] === d && (a === undefined || x[1] === a)));
  // Things the rules name and the sentence does not.
  const named = new Set(rules.flatMap((r) => [...(/^(touch|leave|none|cover)/.test(String(r.when[0])) ? r.when.slice(1) : []), ...r.do.filter((d) => !['add', 'win', 'lose'].includes(String(d[0]))).map((d) => d[1])]).map(String));
  for (const id of ['me', 'shot', 'wall', 'soil', 'exit', 'start']) if (named.has(id) && !get(id)) things.push({ id, at: null, by: 'implied', n: id === 'shot' || id === 'wall' ? 'many' : 1, who: id === 'me' ? 1 : 0, move: id === 'shot' ? 'shot' : id === 'me' ? 'keys-xy' : 'still' });
  const mine = things.filter((x) => x.who), me = mine[0];
  // A shot that is said to go one way (dropped: down) goes that way, whoever shoots stands at the other end.
  const flies = get('shot')?.move, way = flies && /^(down|up|left|right)$/.test(flies) ? flies : undefined;
  if (way) get('shot')!.move = 'shot';

  // ---- what the table leaves open ----
  const kinds = (id: string): Thing | undefined => { const src = does('add', id).flatMap((r) => r.when.slice(1).map(String)); return things.find((x) => !x.who && x.id !== 'shot' && src.includes(x.id)); };
  const choose = (what: string, value: number, says: string): number => { chosen.push({ what, value, says }); return value; };
  for (const r of [...rules]) for (const c of [r.when, ...(r.if ? [r.if] : [])]) {
    if (c[0] === 'count' && c[3] === null) {
      const src = kinds(String(c[1])), most = src && src.n !== 'many' ? src.n : src && src.move === 'still' && !does('grow').length ? 5 : 10;
      c[3] = choose(String(c[1]), most, '');
    }
    if ((c[0] === 'after' || c[0] === 'every') && c[1] === null) c[1] = choose(String(c[0]), c[0] === 'every' ? 5 : r.do.some((d) => d[0] === 'win') ? 45 : 90, '');
  }
  for (const c of t.counts) if (c.start === null) choose(`${c.id} start`, c.id === 'life' ? 3 : 45, '');

  // ---- the floor ----
  const cells = has('maze') || !!when('cover').length || named.has('soil') || mine.some((x) => x.move === 'keys-step' || x.move === 'keys-turn');
  let g: string[][] | undefined, solution: Game['solution'];
  const pos = new Map<string, [number, number][]>(), put = (id: string, x: number, y: number): void => void pos.set(id, [...(pos.get(id) ?? []), [x, y]]);
  const size = new Map<string, [number, number]>(), sized = (x: Thing): [number, number] => { const s = size.get(x.id) ?? [1, 1], m = x.look?.size === 'big' ? 1.6 : x.look?.size === 'small' ? 0.7 : 1; return [s[0] * m, s[1] * m]; };
  const streams = new Map<string, { from: string; every: number }>();
  const many = (x: Thing, d: number): number => (x.n === 'many' ? d : x.n);
  const isGoal = (x: Thing): boolean => !x.who && rules.some((r) => r.when[0] === 'touch' && r.when.includes(x.id) && r.do.some((d) => d[0] === 'win'));
  let W1 = W, H1 = H;
  const cover = when('cover')[0];
  if (cover) {
    const [, a, b] = cover.when.map(String), n = Math.max(many(get(a)!, 3), many(get(b)!, 3)), s = boxes(W1 = 14, H1 = 10, n, rnd);
    g = s.g; solution = s.solution;
    s.box.forEach((p) => put(a, ...p)); s.mark.forEach((p) => put(b, ...p)); put(me.id, ...s.me);
    get(a)!.n = get(b)!.n = n;
  } else if (has('maze')) {
    g = maze(W1 = 23, H1 = 13, rnd);
    put(me.id, 1, 1);
  } else if (named.has('soil')) {
    g = Array.from({ length: H }, (_, y) => Array.from({ length: W }, () => (y < 2 ? '.' : rnd() < 0.05 ? '#' : '=')));
    put(me.id, W >> 1, 1);
  } else if (cells) { g = undefined; put(me.id, 6, H >> 1); }

  /** A free cell of the floor, far from the player by `far` of the way (0 near, 1 the furthest). */
  const spot = (far: number, floor = '.'): [number, number] => {
    const [mx, my] = pos.get(me.id)![0], used = new Set([...pos.values()].flat().map(String)), d = g && floor === '.' ? steps(g, [mx, my]) : undefined, list: [[number, number], number][] = [];
    for (let y = floor === '=' ? 4 : 1; y < H1 - 1; y++) for (let x = 1; x < W1 - 1; x++) {
      const n = d ? d.get(`${x},${y}`) : Math.abs(x - mx) + Math.abs(y - my);
      if ((g ? g[y][x] === floor : true) && n !== undefined && n > 2 && !used.has(`${x},${y}`)) list.push([[x, y], n]);
    }
    list.sort((p, q) => p[1] - q[1] || p[0][1] - q[0][1] || p[0][0] - q[0][0]);
    return (far >= 1 ? list.at(-1) : list[Math.min(list.length - 1, Math.floor(list.length * far + rnd() * list.length * 0.3))])?.[0] ?? [W1 >> 1, H1 >> 1];
  };

  if (g && !cover) {
    for (const x of things.filter((o) => !o.who && o.id !== 'shot' && o.id !== 'soil').sort((a, b) => +isGoal(b) - +isGoal(a))) {
      if (x.id === 'start') { for (let i = 0; i < W1; i++) if (named.has('soil')) put('start', i, 1); if (!named.has('soil')) put('start', 1, 1); continue; }
      const gate = does('open', x.id).length > 0;
      if (gate) continue; // set below, in front of the way out
      for (let i = 0; i < many(x, x.move === 'still' ? (when('touch', x.id).some((r) => r.do.some((d) => d[0] === 'lose' || +d[2] < 0)) ? 4 : 8) : 3); i++) put(x.id, ...(named.has('soil') ? spot(0.3, '=') : spot(isGoal(x) ? 1 : x.move === 'still' ? 0.4 : 0.6)));
    }
    if (named.has('soil')) for (const p of [...pos.values()].flat()) if (g[p[1]][p[0]] === '=' ) g[p[1]][p[0]] = '=';
    // A door that is opened stands in a cell every way to the goal goes through, and what opens it on this side.
    for (const x of things.filter((o) => does('open', o.id).length)) {
      const goal = things.find((o) => o !== x && isGoal(o)), end = goal && pos.get(goal.id)?.[0], [mx, my] = pos.get(me.id)![0];
      const at = end ?? spot(1), d = steps(g, [mx, my]);
      let c = at;
      const only = (p: [number, number]): boolean => !steps(g!, [mx, my], (a, b) => a === p[0] && b === p[1]).has(`${at}`) || `${p}` === `${at}`;
      const path: [number, number][] = [];
      while (d.get(`${c}`)) { path.push(c); c = DIRS.map(([a, b]): [number, number] => [c[0] + a, c[1] + b]).find((q) => d.get(`${q}`) === d.get(`${c}`)! - 1)!; }
      // The way out is made the end of a passage: walls close every other way in.
      if (end) for (const [a, b] of DIRS) { const q: [number, number] = [at[0] + a, at[1] + b]; if (g[q[1]][q[0]] === '.' && `${q}` !== `${path[1]}` && [...pos.values()].flat().every((p) => `${p}` !== `${q}`)) g[q[1]][q[0]] = '#'; }
      const door = (end ? path.slice(1) : path).filter(only).at(0) ?? path[end ? 1 : 0] ?? at;
      pos.set(x.id, [door]);
      const beyond = steps(g, [mx, my], (a, b) => a === door[0] && b === door[1]);
      for (const [id, ps] of pos) if (id !== goal?.id && id !== x.id && id !== me.id) pos.set(id, ps.map((p) => (beyond.has(`${p}`) || get(id)!.move !== 'still' ? p : (() => { const l = [...beyond.keys()].filter((q) => beyond.get(q)! > 1 && ![...pos.values()].flat().map(String).includes(q)); return !l.length ? p : l[Math.floor(rnd() * l.length)].split(',').map(Number) as [number, number]; })())));
    }
  }
  if (!g) {
    // An open field: who the keys move stands where what comes is met.
    const comes = things.filter((x) => !x.who && x.id !== 'shot'), falls = comes.filter((x) => x.move === 'down' || from(x.id) === 'top'), rises = comes.filter((x) => x.move === 'up'), ball = comes.find((x) => x.move === 'bounce');
    const lanes = t.place.find((p) => p.form === 'lanes'), river = t.place.find((p) => p.form === 'river'), guard = comes.find((x) => comes.some((o) => o.move === `to:${x.id}`));
    if (!cells) mine.forEach((x, i) => {
      if (ball && (mine.length > 1 || x.move === 'keys-y')) { size.set(x.id, [0.6, 3]); x.move = 'keys-y'; put(x.id, i ? W - 1.6 : 1, H / 2 - 1.5); }
      else if (ball) { size.set(x.id, [4, 0.6]); put(x.id, W / 2 - 2, H - 1.4); }
      else if (way === 'down') put(x.id, W / 2 - 0.5, 0.5);
      else if (falls.length || lanes || river || way === 'up') put(x.id, W / 2 - 0.5 + (mine.length > 1 ? (i ? 4 : -4) : 0), H - 1.5);
      else if (rises.length) put(x.id, W / 2 - 0.5, 0.5);
      else if (comes.some((o) => o.move === 'left')) put(x.id, 2, H / 2);
      else put(x.id, W / 2 - (guard ? 2.5 : 0.5) + i * 2, H / 2 - 0.5);
    });
    const [mx, my] = pos.get(me.id)![0];
    comes.forEach((x) => {
      const n = many(x, 8);
      if (x === ball) { size.set(x.id, [0.7, 0.7]); for (let i = 0; i < many({ ...x, n: x.n === 'many' ? 1 : x.n }, 1); i++) put(x.id, W / 2 - 0.35, H / 2 + 1); return; }
      if (x === guard) { size.set(x.id, [1.4, 1.4]); put(x.id, W / 2 - 0.7, H / 2 - 0.7); return; }
      if (lanes && x.move === 'across') { const k = lanes.n ?? 4; for (let l = 0; l < k; l++) for (let j = 0; j < 3; j++) put(x.id, j * 8 + rnd() * 3, 2 + ((l + 0.5) * (H - 4.5)) / k); return; }
      if (['down', 'up', 'left', 'right', 'across'].includes(x.move) || x.move.startsWith('to:')) {
        const side = from(x.id) ?? { down: 'top', up: 'bottom', left: 'right', right: 'left' }[x.move] ?? 'sides';
        if (x.n === 'many' || x.move === 'down' || x.move === 'up') { streams.set(x.id, { from: side, every: x.move.startsWith('to:') ? 2.2 : 1.1 }); const past = x.move === 'across' && me.move === 'keys-x'; for (let i = 0; i < Math.max(n, 8); i++) put(x.id, -200, past ? (my < H / 2 ? H - 2 - (i % 3) * 2 : 1.5 + (i % 3) * 2) : my); }
        else for (let i = 0; i < n; i++) put(x.id, i % 2 ? W - 2 : 1, 1 + rnd() * (H - 3));
        return;
      }
      if (ball && when('none', x.id).length) { size.set(x.id, [2.6, 0.8]); const rows = x.n === 'many' ? 3 : Math.ceil(x.n / 8), all = x.n === 'many' ? 24 : x.n; for (let i = 0; i < all; i++) put(x.id, 0.3 + (i % 8) * 2.95, 1 + Math.floor(i / 8) * (rows > 1 ? 1.1 : 1)); return; }
      if (isGoal(x) && (lanes || river)) { size.set(x.id, [W, 1.4]); put(x.id, 0, 0); return; }
      if (cells && x.move === 'still' && x.n === 1) { put(x.id, ...spot(0.6)); return; }
      for (let i = 0; i < (x.move === 'still' && x.n === 'many' && does('grow').length ? 1 : n); i++) {
        let p: [number, number] = [1, 1];
        if (cells) p = spot(0.4);
        else for (let k = 0; k < 40; k++) { p = [1 + rnd() * (W - 3), 1 + rnd() * (H - 3)]; if (Math.hypot(p[0] - mx, p[1] - my) > (isGoal(x) ? 9 : 5) && [...pos.values()].flat().every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.6)) break; }
        put(x.id, ...p);
      }
    });
  }
  // Eaten while its eater grows, the only one of it must come again.
  for (const x of things) if (!x.who && ['still', 'roam'].includes(x.move) && does('gone', x.id).length && !when('none', x.id).length && !isGoal(x) && !named.has('soil') && !has('maze') && !cover) {
    const need = rules.find((r) => r.when[0] === 'count' && does('add', String(r.when[1])).some((q) => q.when.includes(x.id)));
    if (x.n === 'many' || (need && +need.when[3]! > (pos.get(x.id)?.length ?? 0))) for (const r of does('gone', x.id)) r.do.push(['make', x.id]);
  }

  // ---- the scene ----
  const out: string[] = [], bind: Record<string, string> = {}, words = (s: string): string => s.trim().replace(/\s+/g, '_') || '_';
  const SPEED: Record<string, number> = { 'keys-x': 11, 'keys-y': 10, 'keys-xy': 8, 'keys-step': 8, 'keys-turn': 7, 'keys-jump': 7, down: 4, up: 4, left: 5, right: 5, across: 4, bounce: 11, roam: 3, shot: 18, still: 0 };
  out.push(`# ${t.text}`, '# Made from the meaning table by lab/sentence-make; the rules are the `rule` lines.', `world hz=60 seed=${seed}`, 'use ./parts.ts', '', 'entity game', '  pos 0 0', `  arena ${W1} ${H1}`, '', 'entity view', `  pos ${r2(W1 / 2)} ${r2(H1 / 2 + 0.9)}`, `  camera ${Math.max(W1, 24)} ${H1 + 4.6}`, '', ...(g ? [] : ['entity ground', '  pos 0 0', `  box ${W1} ${H1}`, `  sprite color=${has('river') ? '#16344a' : '#1c2129'}`, '']));
  if (has('lanes') && !g) { const n = t.place.find((p) => p.form === 'lanes')!.n ?? 4; for (let l = 0; l < n; l++) out.push(`entity lane_${l + 1}`, `  pos 0 ${r2(1.95 + (l * (H - 4.5)) / n + 0.1)}`, `  box ${W} ${r2((H - 4.5) / n - 0.2)}`, '  sprite color=#262c36', ''); }
  if (g) out.push('entity map', '  pos 0 0', `  tiles solid=${named.has('soil') ? '#=' : '#'} paint=#:#3b4252${named.has('soil') ? ',=:#7a5a3c' : ''}`, ...g.map((r) => `    ${r.join('')}`), '');
  const look: Look[] = [], taken = new Set<string>();
  things.forEach((x, i) => {
    if (x.id === 'soil') { bind.soil = 'map'; return; }
    const cell = (g || cells) && x.id !== 'shot' ? 1 : 0, [w, h] = cell ? [0.8, 0.8] : x.id === 'shot' ? [0.3, 0.5] : sized(x), ps = x.id === 'shot' ? Array.from({ length: 6 }, (): [number, number] => [-200, -200]) : pos.get(x.id) ?? [];
    const speed = (x.move.startsWith('to:') ? (cell ? 2.5 : 1.8) : (SPEED[x.move] ?? 3) * (cell && x.move === 'roam' ? 0.9 : 1)) * (x.speed ?? 1);
    // No two kinds of thing have the same colour.
    const said = COLORS[x.look?.color ?? ''], color = said && !taken.has(said) ? said : [x.who === 1 ? '#5bc0de' : x.who === 2 ? '#f0883e' : x.id === 'shot' ? '#ffe66d' : PALETTE[i % PALETTE.length], ...PALETTE].find((c) => !taken.has(c)) ?? '#ffffff';
    taken.add(color);
    const shape = x.move === 'bounce' || x.id === 'shot' ? 'round' : 'box', own = glyphOf(wordOf(t, x.id), x.id) || (/(one|ones|것|거)$|^(초록|빨강|파랑|노랑|하양|검정)/i.test(wordOf(t, x.id)) ? glyphOf(wordOf(t, things[i - 1]?.id ?? ''), '') : ''), glyph = ps.length && h >= 0.7 && w < 3 ? (own === '🍎' && x.look?.color === 'green' ? '🍏' : own) : '';
    if (x.id !== 'shot') look.push({ at: x.at, word: say(x.id), color: x.id === 'start' ? '#2b4a3a' : color, shape, glyph: x.id === 'start' ? '' : glyph });
    const sprite = `  sprite ${glyph ? `glyph=${glyph} ` : ''}color=${color}${shape === 'round' ? '\n  round' : ''}`;
    if (x.id === 'start' && named.has('soil')) { bind.start = '#start'; }
    const wall = does('block', x.id).length || does('open', x.id).length || x.id === 'wall' || (cover && cover.when[1] === x.id) ? ' wall=1' : '', on = streams.has(x.id) || x.id === 'shot' ? ' on=0' : '';
    bind[x.id] = ps.length > 1 ? `#${safe(x.id)}` : safe(x.id);
    const foe = things.find((o) => !o.who && o.id !== 'shot' && when('touch', 'shot').some((r) => r.when.includes(o.id))), up = foe && (foe.move === 'down' || from(foe.id) === 'top');
    const aim = x.id === 'shot' && way ? { down: ' hy=1', up: ' hy=-1', left: ' hx=-1', right: ' hx=1' }[way] : x.id === 'shot' ? (up ? ' hy=-1' : foe?.move === 'up' ? ' hy=1' : foe?.move === 'left' ? ' hx=1' : '') : x.move === 'bounce' && mine.length === 1 ? ' hy=1' : '';
    ps.forEach((p, n) => {
      const px = p[0] + (cell && p[0] > -100 ? 0.1 : 0), py = p[1] + (cell && p[0] > -100 ? 0.1 : 0), lane = x.move === 'across' && !streams.has(x.id) ? ` hx=${Math.floor(n / 3) % 2 ? -1 : 1}` : '';
      out.push(`entity ${ps.length > 1 ? `${safe(x.id)}_${n + 1}` : safe(x.id)}`, `  pos ${r2(px)} ${r2(on ? (x.id === 'shot' ? -200 : p[1]) : py)}`, `  box ${r2(w)} ${r2(h)}`, `  tag ${safe(x.id)}`,
        `  thing move=${safe(x.move) === x.move ? x.move : x.move} speed=${r2(speed)}${x.who ? ` who=${x.who}` : ''}${cell ? ' cell=1' : ''} x0=${r2(px)} y0=${r2(p[0] < -100 && x.id !== 'shot' ? Math.min(my0(p[1]), H1 - 2) : py)}${wall}${on}${aim}${lane}`, x.id === 'start' ? '  sprite color=#2b4a3a' : sprite, '');
    });
    if (does('grow', x.id).length && x.move === 'keys-turn') for (let n = 1; n <= 60; n++) out.push(`entity ${safe(x.id)}-body_${n}`, '  pos -200 -200', '  box 0.7 0.7', `  tag ${safe(x.id)}-body`, `  thing move=still on=0 nth=${n}`, `  sprite color=${color}`, '');
  });
  for (const [id, s] of streams) out.push(`entity flow_${safe(id)}`, `  stream of=${safe(id)} from=${s.from} every=${s.every}`, '');
  const goalOf = (id: string): string => { const r = rules.find((q) => q.when[0] === 'count' && q.when[1] === id && +q.when[3]! > 0); return r ? `/${r.when[3]}` : ''; };
  const NAMES: Record<string, [string, string]> = { score: ['점수', 'Score'], miss: ['놓침', 'Missed'], life: ['목숨', 'Lives'], air: ['공기', 'Air'], time: ['시간', 'Time'] };
  const nameOf = (id: string): string => { const [a, who] = id.split('@'), k = a.startsWith('have:') ? say(a.slice(5)) : (NAMES[a] ?? [a, a])[ko ? 0 : 1]; return who ? `${k} ${who}` : k; };
  t.counts.forEach((c, i) => out.push(`entity ${safe(c.id)}`, `  count n=${c.start ?? chosen.find((o) => o.what === `${c.id} start`)!.value} text=${words(nameOf(c.id))}_%${goalOf(c.id)}`, `  pos ${r2(2.5 + i * 5)} -0.7`, '  label _ color=white', ''));
  const after = rules.find((r) => r.when[0] === 'after'), says: Says = { counts: Object.fromEntries(t.counts.map((c) => [c.id, `${nameOf(c.id)} {n}${goalOf(c.id)}`])), win: ko ? (mine.length > 1 ? '{n}번 승리' : '이겼다!') : mine.length > 1 ? 'Player {n} wins' : 'You win!', lose: ko ? '졌다' : 'Game over' };
  if (after) { out.push('entity clock', `  clock s=${after.when[1]} text=${words(nameOf('time'))}_%`, `  pos ${W1 - 2.5} -0.7`, '  label _ color=white', ''); says.counts.time = `${nameOf('time')} {n}`; }
  const op = (c: When0): string => c.map((v) => safe(String(v))).join(':');
  rules.forEach((r, i) => out.push(`entity r${i + 1}`, `  rule when=${op(r.when)} if=${r.if ? op(r.if) : '-'} do=${r.do.map(op).join('+')}`, ''));

  // ---- what the player is told, from the rules ----
  const cond = (c: When0): string => {
    const [k, a, b, n] = c.map(String), A = say(a), B = say(b);
    // The ending a Korean word takes by whether it ends in a consonant.
    const j = (w: string, on: string, off: string): string => { const x = (w || ' ').charCodeAt((w || ' ').length - 1) - 0xac00; return w + (x >= 0 && x < 11172 && x % 28 ? on : off); };
    const s: Record<string, [string, string]> = { touch: [`${j(A, '이', '가')} ${B}에 닿으면`, `${A} touches ${B}`], 'touch-self': [`${j(A, '이', '가')} 자기 몸에 닿으면`, `${A} touches itself`], leave: [`${j(A, '이', '가')} ${ko ? { bottom: '아래로', top: '위로', left: '왼쪽으로', right: '오른쪽으로', any: '밖으로' }[b] : b} 나가면`, `${A} goes off (${b})`], key: ['누르면', 'the key is pressed'], every: [`${a}초마다`, `every ${a} s`], after: [`${a}초가 지나면`, `${a} seconds pass`], count: [`${nameOf(a)} ${n}${b === '<=' ? ' 이하면' : '이면'}`, `${nameOf(a)} ${b === '<=' ? 'is down to' : 'is'} ${n}`], none: [`${j(A, '이', '가')} 하나도 없으면`, `no ${A} is left`], cover: [`${j(B, '을', '를')} ${j(A, '으로', '로')} 다 덮으면`, `every ${B} has ${A} on it`] };
    return (s[k] ?? [k, k])[ko ? 0 : 1];
  };
  const told = (r: Rule): string => (r.if ? (ko ? `${cond(r.if)} ` : `${cond(r.if)} and `) : '') + cond(r.when), lines: string[] = [];
  for (const r of rules) for (const d of r.do) if (d[0] === 'win' || d[0] === 'lose') lines.push(ko ? `${d[0] === 'win' ? '이김' : '짐'}${d[1] ? ` ${d[1]}` : ''}: ${told(r)}` : `${d[0] === 'win' ? `Win${d[1] ? ` ${d[1]}` : ''}` : 'Lose'}: when ${told(r)}`);
  const keys: Game['keys'] = mine.map((x) => ({ who: x.who, key: { 'keys-x': 'left right', 'keys-y': 'up down' }[x.move] ?? 'left right up down', does: ko ? `${say(x.id)} 움직이기` : `move ${say(x.id)}` }));
  for (const r of when('key')) keys.push({ who: 1, key: 'space', does: r.do.map((d) => ({ make: ko ? '쏘기' : 'shoot' }[String(d[0])] ?? String(d[0]))).join(' ') });
  for (const c of chosen) c.says = lines.find((l) => l.includes(String(c.value))) ?? `${c.what} ${c.value}`;
  out.push('entity ending', `  ending won=${words(says.win.replace('{n}', '@'))} lost=${words(says.lose)}`, '  pin center', '  label _ color=#ffffff', '');
  // Under the field: what is what, which keys, and how it is won and lost.
  const unit = Math.max(W1, 24) / Math.max(1, look.length + 1);
  look.forEach((l, i) => out.push(`entity key_${i + 1}`, `  pos ${r2(unit * (i + 0.6))} ${r2(H1 + 0.3)}`, '  box 0.8 0.8', `  sprite ${l.glyph ? `glyph=${l.glyph} ` : ''}color=${l.color}`, ...(l.shape === 'round' ? ['  round'] : []), '', `entity name_${i + 1}`, `  pos ${r2(unit * (i + 0.6) + 0.4)} ${r2(H1 + 1.75)}`, `  label ${words(l.word)}`, ''));
  const SHOWN: Record<string, string> = { 'left right': '← →', 'up down': '↑ ↓', 'left right up down': '← → ↑ ↓', space: ko ? '스페이스' : 'Space' }, FIRST: Record<string, string> = { 'left right': 'A D', 'up down': 'W S', 'left right up down': 'W A S D' };
  const help = [keys.map((k) => `${mine.length > 1 && k.who === 1 ? FIRST[k.key] ?? SHOWN[k.key] : SHOWN[k.key] ?? k.key}: ${k.does}`).join('   '), lines.join('   ')];
  help.forEach((l, i) => out.push(`entity help_${i + 1}`, `  pos ${r2(W1 / 2)} ${r2(H1 + 2.45 + i * 0.65)}`, `  label ${words(l)} color=#9aa4b2`, ''));
  return { scene: out.join('\n'), bind, chosen, keys, lines, look, says, solution, W: W1, H: H1 };
}
type When0 = (string | number | null)[];
/** Where something coming in from a side walks along: at the height of the player. */
const my0 = (y: number): number => Math.max(0.5, y);
