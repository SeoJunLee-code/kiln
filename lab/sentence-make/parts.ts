// The rule parts of a game made from a sentence, as one Kiln script (`use ./parts.ts`). Each word of
// the meaning table (TABLE.ko.md) that says what happens is a part here: a way to move, a `when`, a
// `do`. A game is its scene: which things there are, how each moves, and one `rule` line per rule of
// the table, so a rule is taken out or changed by changing its line. Nothing here knows a sentence.
//
//   thing move=down speed=4        how it moves (cell=1: from cell to cell, stopped by the map)
//   rule when=touch:t1:t2 if=- do=gone:t2+add:score:1
//   stream of=t2 from=top every=1  brings the parked ones of #t2 in, one at a time
//   count n=0 text=Score_%         a number of the game and the label that shows it
//   arena w=24 h=14                the size of the level; end: 1 won, 2 lost
// State is in components only; what is out of play is parked (on=0) far off the field.

type Any = any;
const OFF = -200;

export default (k: Any): void => {
  const ONE: number = k.ONE, f = (name: string, type: string, def: unknown): Any => ({ name, type, def });
  k.component('arena', 'the level: its size in cells, and how it ended (1 won, 2 lost; by: whose win)', [f('w', 'int', 24), f('h', 'int', 14), f('end', 'int', 0), f('by', 'int', 0)]);
  k.component('thing', 'one of the things of the sentence: how it moves', [
    f('move', 'str', 'still'), f('speed', 'fx', 0), f('who', 'int', 0), f('on', 'int', 1), f('cell', 'int', 0), f('wall', 'int', 0),
    f('x0', 'fx', 0), f('y0', 'fx', 0), f('hx', 'int', 0), f('hy', 'int', 0), f('vx', 'fx', 0), f('vy', 'fx', 0),
    f('gx', 'int', -1), f('gy', 'int', -1), f('kx', 'fx', 0), f('ky', 'fx', 0), f('kt', 'int', 0), f('wait', 'int', 0), f('len', 'int', 0), f('nth', 'int', 0)]);
  k.component('rule', 'when it happens, if, what is done', [f('when', 'str', ''), f('if', 'str', '-'), f('do', 'str', ''), f('was', 'str', ''), f('t', 'int', 0)]);
  k.component('stream', 'brings parked things in from an edge', [f('of', 'str', ''), f('from', 'str', 'top'), f('every', 'fx', ONE), f('next', 'int', 20)]);
  k.component('clock', 'shows the seconds left of s', [f('s', 'int', 60), f('text', 'str', '%')]);
  k.component('ending', 'what is shown once it has ended (@: whose win)', [f('won', 'str', ''), f('lost', 'str', '')]);
  k.component('count', 'a number of the game', [f('n', 'int', 0), f('text', 'str', '%')]);

  const div = (a: number, b: number): number => Math.floor(a / b);
  const list = (w: Any, tag: string): number[] => w.match(`#${tag}`).filter((id: number) => w.get(id, 'thing')?.on);
  const isq = (n: number): number => { let x = Math.floor(Math.sqrt(n)); while (x * x > n) x--; while ((x + 1) * (x + 1) <= n) x++; return x; };

  /** Boxes overlap; `by`: with that much air between them still counts. */
  const over = (w: Any, a: number, b: number, by = 0): boolean => {
    const p = w.get(a, 'pos'), q = w.get(b, 'pos'), s = w.get(a, 'box'), t = w.get(b, 'box');
    return p.x < q.x + t.w + by && q.x < p.x + s.w + by && p.y < q.y + t.h + by && q.y < p.y + s.h + by;
  };
  const park = (w: Any, id: number): void => { const t = w.get(id, 'thing'), p = w.get(id, 'pos'); t.on = 0; t.kt = 0; t.gx = t.gy = -1; p.x = p.y = OFF * ONE; };
  const back = (w: Any, id: number): void => {
    const t = w.get(id, 'thing'), p = w.get(id, 'pos');
    p.x = t.x0; p.y = t.y0; t.on = 1; t.gx = t.gy = -1; t.kt = 0;
    if (t.move === 'bounce') serve(w, t);
  };
  /** A ball starts: aslant, toward hy (or either way), after half a second. */
  const serve = (w: Any, t: Any): void => { t.vx = (w.rand() & 1 ? 1 : -1) * k.mul(t.speed, 39322); t.vy = (t.hy || (w.rand() & 1 ? 1 : -1)) * k.mul(t.speed, 52429); t.wait = 30; };

  // ---- the map, for what goes from cell to cell ----
  const mapOf = (w: Any): Any => { const m = w.ids.get('map'); return m === undefined ? undefined : w.get(m, 'tiles'); };
  const charAt = (w: Any, x: number, y: number): string => {
    const F = w.get(w.ids.get('game'), 'arena');
    if (x < 0 || y < 0 || x >= F.w || y >= F.h) return '#';
    const m = mapOf(w);
    return m ? (m.rows[y * (F.w + 1) + x] ?? '#') : '.';
  };
  const cellOf = (w: Any, id: number): [number, number] => { const p = w.get(id, 'pos'), b = w.get(id, 'box'); return [div(p.x + (b.w >> 1), ONE), div(p.y + (b.h >> 1), ONE)]; };
  /** The thing that stands in the way in a cell: a wall that is a thing, or one that is pushed. */
  const inWay = (w: Any, x: number, y: number, me: number): number => {
    for (const id of w.query('thing', 'pos')) {
      const t = w.get(id, 'thing');
      if (id === me || !t.on || !t.wall) continue;
      const [cx, cy] = t.gx >= 0 ? [t.gx, t.gy] : cellOf(w, id);
      if (cx === x && cy === y) return id;
    }
    return -1;
  };
  const free = (w: Any, id: number, x: number, y: number): boolean => { const c = charAt(w, x, y); return c !== '#' && c !== '=' && inWay(w, x, y, id) < 0; };
  const dig = (w: Any, x: number, y: number): void => { const m = mapOf(w), W = w.get(w.ids.get('game'), 'arena').w, i = y * (W + 1) + x; m.rows = `${m.rows.slice(0, i)}.${m.rows.slice(i + 1)}`; };

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  /** The first step of a shortest way through the map to any cell of `to`; undefined when there is none. */
  const way = (w: Any, id: number, from: [number, number], to: Set<number>): number[] | undefined => {
    const W = w.get(w.ids.get('game'), 'arena').w, seen = new Map<number, number>([[from[1] * W + from[0], -1]]), q: [number, number][] = [from];
    for (let i = 0; i < q.length; i++) for (let d = 0; d < 4; d++) {
      const x = q[i][0] + DIRS[d][0], y = q[i][1] + DIRS[d][1], n = y * W + x;
      if (seen.has(n) || (!free(w, id, x, y) && !to.has(n))) continue;
      const first = seen.get(q[i][1] * W + q[i][0])!;
      seen.set(n, first < 0 ? d : first);
      if (to.has(n)) return DIRS[first < 0 ? d : first];
      q.push([x, y]);
    }
    return undefined;
  };

  const key = (w: Any, name: string, who: number): boolean => (who === 2 ? w.on(`2:${name}`) : w.on(name));
  const dig1 = (rules: Rule[]): boolean => rules.some((r) => r.when[0] === 'touch' && r.when[2] === 'soil' && r.do.some((d) => d[0] === 'gone'));

  // ---- the rules as written, read once each ----
  interface Rule { when: string[]; if: string[] | null; do: string[][] }
  const READ = new Map<string, Rule>();
  const rule = (c: Any): Rule => {
    const at = `${c.when} ${c.if} ${c.do}`;
    let r = READ.get(at);
    if (!r) READ.set(at, r = { when: c.when.split(':'), if: c.if === '-' ? null : c.if.split(':'), do: c.do.split('+').map((d: string) => d.split(':')) });
    return r;
  };
  const holds = (w: Any, c: string[]): boolean => {
    const id = w.ids.get(c[1]), n = id === undefined ? 0 : w.get(id, 'count').n, v = +c[3];
    return c[2] === '>=' ? n >= v : c[2] === '<=' ? n <= v : c[2] === '==' ? n === v : c[2] === '>' ? n > v : n < v;
  };

  function move(w: Any, id: number, rules: Rule[], F: Any): void {
    const t = w.get(id, 'thing'), p = w.get(id, 'pos'), b = w.get(id, 'box'), W = F.w * ONE, H = F.h * ONE;
    const v = Math.trunc(t.speed / w.hz);
    if (t.kt > 0) { // knocked away
      t.kt--; p.x += t.kx; p.y += t.ky;
      if (t.who || t.cell) { p.x = Math.max(0, Math.min(W - b.w, p.x)); p.y = Math.max(0, Math.min(H - b.h, p.y)); }
      return;
    }
    if (t.wait > 0) { t.wait--; return; }
    if (t.cell) return walk(w, id, t, p, b, v, rules, F);
    const m: string = t.move;
    if (m.startsWith('keys-') && m !== 'keys-jump') {
      let x = m === 'keys-y' ? 0 : +key(w, 'right', t.who) - +key(w, 'left', t.who), y = m === 'keys-x' ? 0 : +key(w, 'down', t.who) - +key(w, 'up', t.who);
      if (x || y) { t.hx = x; t.hy = y; }
      const s = x && y ? k.mul(v, 46341) : v, ox = p.x, oy = p.y;
      p.x = Math.max(0, Math.min(W - b.w, p.x + x * s));
      if (x && blocked(w, id)) p.x = ox;
      p.y = Math.max(0, Math.min(H - b.h, p.y + y * s));
      if (y && blocked(w, id)) p.y = oy;
    } else if (m === 'down') p.y += v;
    else if (m === 'up') p.y -= v;
    else if (m === 'left') { t.hx = -1; p.x -= v; }
    else if (m === 'right') { t.hx = 1; p.x += v; }
    else if (m === 'across') p.x += (t.hx || 1) * v;
    else if (m === 'shot') { p.x += t.vx; p.y += t.vy; }
    else if (m === 'roam') {
      if (w.tick % 60 === (id * 17) % 60 || (!t.vx && !t.vy)) { const d = w.rand() % 8, D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]][d], s = D[0] && D[1] ? k.mul(v, 46341) : v; t.vx = D[0] * s; t.vy = D[1] * s; }
      p.x += t.vx; p.y += t.vy;
      if (p.x < 0 || p.x > W - b.w) { t.vx = -t.vx; p.x = Math.max(0, Math.min(W - b.w, p.x)); }
      if (p.y < 0 || p.y > H - b.h) { t.vy = -t.vy; p.y = Math.max(0, Math.min(H - b.h, p.y)); }
    } else if (m.startsWith('to:')) {
      let best = -1, near = Infinity;
      for (const o of list(w, m.slice(3))) { const q = w.get(o, 'pos'), c = w.get(o, 'box'), d = Math.abs(q.x + (c.w >> 1) - p.x - (b.w >> 1)) + Math.abs(q.y + (c.h >> 1) - p.y - (b.h >> 1)); if (d < near) { near = d; best = o; } }
      if (best < 0) return;
      const q = w.get(best, 'pos'), c = w.get(best, 'box'), x = (q.x + (c.w >> 1) - p.x - (b.w >> 1)) >> 8, y = (q.y + (c.h >> 1) - p.y - (b.h >> 1)) >> 8, l = isq(x * x + y * y) || 1;
      if (l > v >> 8) { p.x += Math.trunc((x * v) / l); p.y += Math.trunc((y * v) / l); t.hx = Math.sign(x); }
    } else if (m === 'bounce') {
      if (!t.vx && !t.vy) return serve(w, t);
      p.x += Math.trunc(t.vx / w.hz); p.y += Math.trunc(t.vy / w.hz);
      const leaves = (side: string): boolean => rules.some((r) => r.when[0] === 'leave' && w.get(id, 'tag').name === r.when[1] && (r.when[2] === side || r.when[2] === 'any'));
      if (p.x < 0 && t.vx < 0 && !leaves('left')) t.vx = -t.vx;
      if (p.x + b.w > W && t.vx > 0 && !leaves('right')) t.vx = -t.vx;
      if (p.y < 0 && t.vy < 0 && !leaves('top')) t.vy = -t.vy;
      if (p.y + b.h > H && t.vy > 0 && !leaves('bottom')) t.vy = -t.vy;
      bounceOff(w, id, t, p, b, rules);
    }
  }
  const blocked = (w: Any, id: number): boolean => { for (const o of w.query('thing', 'pos')) { const t = w.get(o, 'thing'); if (o !== id && t.on && t.wall && over(w, id, o)) return true; } return false; };

  /** A ball turns back at whoever the keys move, at a wall, and at what a rule says it hits. */
  function bounceOff(w: Any, id: number, t: Any, p: Any, b: Any, rules: Rule[]): void {
    const tag = w.get(id, 'tag').name;
    for (const o of w.query('thing', 'pos')) {
      const u = w.get(o, 'thing');
      if (o === id || !u.on || !over(w, id, o)) continue;
      const name = w.get(o, 'tag')?.name;
      if (!u.who && !u.wall && !rules.some((r) => r.when[0] === 'touch' && ((r.when[1] === tag && r.when[2] === name) || (r.when[2] === tag && r.when[1] === name)))) continue;
      const q = w.get(o, 'pos'), c = w.get(o, 'box');
      const dx = p.x + (b.w >> 1) - q.x - (c.w >> 1), dy = p.y + (b.h >> 1) - q.y - (c.h >> 1);
      const inX = ((b.w + c.w) >> 1) - Math.abs(dx), inY = ((b.h + c.h) >> 1) - Math.abs(dy);
      if (inY <= inX) {
        t.vy = Math.sign(dy || -t.vy) * Math.abs(t.vy);
        // Off a player's box it leaves by where it was hit: the middle straight, the ends aslant.
        if (u.who) t.vx = Math.max(-t.speed, Math.min(t.speed, Math.trunc((dx * 2) / Math.max(1, c.w >> 8)) * (t.speed >> 8)));
      } else {
        t.vx = Math.sign(dx || -t.vx) * Math.abs(t.vx);
        if (u.who) t.vy = Math.max(-t.speed, Math.min(t.speed, Math.trunc((dy * 2) / Math.max(1, c.h >> 8)) * (t.speed >> 8)));
      }
      break;
    }
  }

  /** From cell to cell: the next is chosen when it stands in one. */
  function walk(w: Any, id: number, t: Any, p: Any, b: Any, v: number, rules: Rule[], F: Any): void {
    const m: string = t.move, ox = (ONE - b.w) >> 1, oy = (ONE - b.h) >> 1;
    if (t.gx < 0) {
      const [x, y] = cellOf(w, id);
      let d: number[] | undefined;
      if (m === 'keys-turn') {
        const kx = +key(w, 'right', t.who) - +key(w, 'left', t.who), ky = +key(w, 'down', t.who) - +key(w, 'up', t.who);
        if (kx && !t.hx) { t.hx = kx; t.hy = 0; } else if (ky && !t.hy) { t.hy = ky; t.hx = 0; }
        d = [t.hx || (t.hy ? 0 : 1), t.hy];
      } else if (m.startsWith('keys-')) {
        const kx = m === 'keys-y' ? 0 : +key(w, 'right', t.who) - +key(w, 'left', t.who), ky = m === 'keys-x' ? 0 : +key(w, 'down', t.who) - +key(w, 'up', t.who);
        const go = (dx: number, dy: number): boolean => (dx || dy) !== 0 && enter(w, id, x + dx, y + dy, dx, dy, rules);
        d = go(kx, 0) ? [kx, 0] : go(0, ky) ? [0, ky] : undefined;
        if (kx || ky) { t.hx = kx; t.hy = kx ? 0 : ky; }
      } else if (m === 'roam' || m === 'across') {
        const open = DIRS.filter(([dx, dy]) => (m === 'roam' || !dy) && free(w, id, x + dx, y + dy)), on = open.filter(([dx, dy]) => !(dx === -t.hx && dy === -t.hy));
        d = (on.length ? on : open)[on.length || open.length ? w.rand() % (on.length || open.length) : 0];
      } else if (m.startsWith('to:')) d = way(w, id, [x, y], new Set(list(w, m.slice(3)).map((o) => { const [a, c] = cellOf(w, o); return c * F.w + a; })));
      else if (m === 'down' || m === 'up' || m === 'left' || m === 'right') { const g = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] }[m]; if (free(w, id, x + g[0], y + g[1])) d = g; }
      if (!d) return;
      let nx = x + d[0], ny = y + d[1];
      if (m === 'keys-turn') {
        // Past the edge it comes in on the other side, unless a rule says what happens there.
        if ((nx < 0 || ny < 0 || nx >= F.w || ny >= F.h) && !rules.some((r) => r.when[0] === 'leave' && r.when[1] === w.get(id, 'tag').name)) { nx = (nx + F.w) % F.w; ny = (ny + F.h) % F.h; p.x = (nx - d[0]) * ONE + ox; p.y = (ny - d[1]) * ONE + oy; }
        follow(w, id, t, x, y);
      }
      t.hx = d[0]; t.hy = d[1]; t.gx = nx; t.gy = ny;
      if (t.gx < 0 || t.gy < 0) { p.x += d[0] * v; p.y += d[1] * v; t.gx = t.gy = -1; return; }
    }
    const tx = t.gx * ONE + ox, ty = t.gy * ONE + oy;
    p.x += Math.max(-v, Math.min(v, tx - p.x)); p.y += Math.max(-v, Math.min(v, ty - p.y));
    if (p.x === tx && p.y === ty) t.gx = t.gy = -1;
  }
  /** May the one the keys move go into this cell? Digs, and shoves what is pushed. */
  function enter(w: Any, id: number, x: number, y: number, dx: number, dy: number, rules: Rule[]): boolean {
    const c = charAt(w, x, y);
    if (c === '#' || (c === '=' && !dig1(rules))) return false;
    const o = inWay(w, x, y, id);
    if (o >= 0) {
      const tag = w.get(o, 'tag').name;
      if (!rules.some((r) => r.when[0] === 'touch' && r.when[2] === tag && r.do.some((d) => d[0] === 'push' && d[1] === tag)) || !free(w, o, x + dx, y + dy)) return false;
      const u = w.get(o, 'thing');
      u.gx = x + dx; u.gy = y + dy; u.cell = 1; u.speed = w.get(id, 'thing').speed;
    }
    if (c === '=') { dig(w, x, y); for (const r of w.query('rule')) if (/^touch:[^:]+:soil$/.test(w.get(r, 'rule').when)) w.emit(w.names[r], w.names[id], ''); }
    return true;
  }
  /** The body of what grows: each piece goes where the one before it was. */
  function follow(w: Any, id: number, t: Any, x: number, y: number): void {
    const body: number[] = w.match(`#${w.get(id, 'tag').name}-body`);
    for (const s of [...body].reverse()) {
      const u = w.get(s, 'thing');
      if (u.nth > t.len) continue;
      const q = w.get(s, 'pos'), g = u.nth === 1 ? [x, y] : cellOf(w, body[u.nth - 2]), b = w.get(s, 'box');
      if (u.nth > 1 && !w.get(body[u.nth - 2], 'thing').on) continue;
      u.on = 1; q.x = g[0] * ONE + ((ONE - b.w) >> 1); q.y = g[1] * ONE + ((ONE - b.h) >> 1);
    }
  }

  function bring(w: Any, F: Any): void {
    for (const s of w.query('stream')) {
      const c = w.get(s, 'stream');
      if (w.tick < c.next) continue;
      c.next = w.tick + Math.max(6, Math.trunc((c.every * w.hz) / ONE));
      const id = w.match(`#${c.of}`).find((o: number) => !w.get(o, 'thing').on);
      if (id === undefined) continue;
      const t = w.get(id, 'thing'), p = w.get(id, 'pos'), b = w.get(id, 'box'), W = F.w * ONE, H = F.h * ONE;
      const side = c.from === 'sides' ? (w.rand() & 1 ? 'left' : 'right') : c.from === 'any' && t.move !== 'still' ? ['left', 'right', 'top', 'bottom'][w.rand() % 4] : c.from;
      const along = (n: number): number => ONE + (w.rand() % Math.max(1, n - 2 * ONE));
      t.on = 1; t.gx = t.gy = -1; t.kt = 0; t.vx = t.vy = 0;
      if (side === 'top' || side === 'bottom') { p.x = Math.min(W - b.w - ONE, along(W - b.w)); p.y = side === 'top' ? -b.h : H; }
      else if (side === 'any') { p.x = along(W - b.w); p.y = along(H - b.h); }
      else { p.y = t.move === 'across' || t.move.startsWith('to:') ? t.y0 : along(H - b.h); p.x = side === 'left' ? -b.w : W; t.hx = side === 'left' ? 1 : -1; if (t.move === 'left' || t.move === 'right') p.x = t.move === 'left' ? W : -b.w; }
    }
  }

  function act(w: Any, d: string[], F: Any, a: number, b: number): void {
    // Of a pair that met, the one with that name; else all of that name.
    const of = (tag: string): number[] => { const m = [a, b].filter((id) => id >= 0 && w.get(id, 'tag')?.name === tag); return m.length ? m : list(w, tag); };
    const all = (tag: string): number[] => (tag === 'all' ? w.query('thing').filter((id: number) => !w.get(id, 'thing').who) : w.match(`#${tag}`));
    switch (d[0]) {
      case 'gone': for (const id of of(d[1])) park(w, id); break;
      case 'open': for (const id of of(d[1])) { w.get(id, 'thing').wall = 0; park(w, id); } break;
      case 'add': { const id = w.ids.get(d[1]); if (id !== undefined) w.get(id, 'count').n += +d[2]; break; }
      case 'back': for (const id of of(d[1])) back(w, id); break;
      case 'grow': for (const id of of(d[1])) { const t = w.get(id, 'thing'); if (w.match(`#${d[1]}-body`).length) t.len++; else { const s = w.get(id, 'box'); s.w = Math.min(4 * ONE, s.w + (ONE >> 3)); s.h = Math.min(4 * ONE, s.h + (ONE >> 3)); } } break;
      case 'faster': {
        const by = d[2] ? k.fx(+d[2]) : k.fx(1.1);
        for (const id of all(d[1])) { const t = w.get(id, 'thing'); t.speed = Math.min(k.fx(24), k.mul(t.speed, by)); if (t.move === 'bounce') { t.vx = k.mul(t.vx, by); t.vy = k.mul(t.vy, by); } }
        for (const s of w.query('stream')) if (d[1] === 'all' || w.get(s, 'stream').of === d[1]) { const c = w.get(s, 'stream'); c.every = Math.max(k.fx(0.3), k.div(c.every, by)); }
        break;
      }
      case 'push': {
        const who = a >= 0 && b >= 0 ? (w.get(a, 'tag').name === d[1] ? b : a) : -1;
        for (const id of of(d[1])) {
          const t = w.get(id, 'thing'), p = w.get(id, 'pos');
          if (t.wall || who < 0) continue; // in a map it is shoved a cell (enter)
          const q = w.get(who, 'pos'), x = (p.x - q.x) >> 8, y = (p.y - q.y) >> 8, l = isq(x * x + y * y) || 1, s = k.fx(0.4);
          t.kx = Math.trunc((x * s) / l) || (x || y ? 0 : s); t.ky = Math.trunc((y * s) / l); t.kt = 16;
        }
        break;
      }
      case 'make': {
        const id = w.match(`#${d[1]}`).find((o: number) => !w.get(o, 'thing').on);
        if (id === undefined) break;
        const t = w.get(id, 'thing'), p = w.get(id, 'pos'), s = w.get(id, 'box');
        t.on = 1;
        if (t.move === 'shot') {
          const from = w.query('thing').find((o: number) => w.get(o, 'thing').who), g = w.get(from, 'thing'), q = w.get(from, 'pos'), c = w.get(from, 'box'), v = Math.trunc(t.speed / w.hz);
          // It goes the way that is set for it (hx, hy), or the way the shooter looks.
          const hx = t.hx || t.hy ? t.hx : g.hx, hy = t.hx || t.hy ? t.hy : g.hy || (g.hx ? 0 : -1);
          t.vx = hx * v; t.vy = hy * v; p.x = q.x + ((c.w - s.w) >> 1); p.y = q.y + ((c.h - s.h) >> 1);
        } else { p.x = ONE + (w.rand() % ((F.w - 2) * ONE - s.w)); p.y = ONE + (w.rand() % ((F.h - 2) * ONE - s.h)); }
        break;
      }
      case 'win': case 'lose': if (!F.end) { F.end = d[0] === 'win' ? 1 : 2; F.by = +(d[1] ?? 0); w.emit(d[0], d[1] ?? '', ''); } break;
    }
  }

  function decide(w: Any, id: number, F: Any): void {
    const c = w.get(id, 'rule'), r = rule(c), [what, A, B] = r.when;
    const fire = (a = -1, b = -1): void => {
      if (r.if && !holds(w, r.if)) return;
      w.emit(w.names[id], a < 0 ? '' : w.names[a], b < 0 ? '' : w.names[b]);
      for (const d of r.do) act(w, d, F, a, b);
    };
    if (what === 'touch') {
      const now: string[] = [], was = c.was ? c.was.split(',') : [];
      for (const a of list(w, A)) for (const b of list(w, B)) {
        if (a === b || !over(w, a, b, w.get(a, 'thing').wall || w.get(b, 'thing').wall ? ONE >> 2 : 0)) continue;
        now.push(`${a}-${b}`);
        if (!was.includes(`${a}-${b}`) && w.get(a, 'thing').on && w.get(b, 'thing').on) fire(a, b);
      }
      c.was = now.join(',');
    } else if (what === 'touch-self') {
      for (const a of list(w, A)) for (const b of w.match(`#${A}-body`)) if (w.get(b, 'thing').on && w.get(b, 'thing').nth > 1 && over(w, a, b, -(ONE >> 1))) return fire(a, -1);
    } else if (what === 'leave') {
      for (const a of list(w, A)) {
        const p = w.get(a, 'pos'), b = w.get(a, 'box'), any = B === 'any';
        // Who the keys move is held in the field: for them the edge itself is it.
        const at = w.get(a, 'thing').who && !w.get(a, 'thing').cell, out = at ? ((any || B === 'left') && p.x <= 0) || ((any || B === 'right') && p.x + b.w >= F.w * ONE) || ((any || B === 'top') && p.y <= 0) || ((any || B === 'bottom') && p.y + b.h >= F.h * ONE) : ((any || B === 'left') && p.x + b.w <= 0) || ((any || B === 'right') && p.x >= F.w * ONE) || ((any || B === 'top') && p.y + b.h <= 0) || ((any || B === 'bottom') && p.y >= F.h * ONE);
        if (!out) continue;
        fire(a, -1);
        if (F.end) return;
        if (w.get(a, 'thing').move === 'bounce') back(w, a); else park(w, a);
      }
    } else if (what === 'key') {
      const on = w.on('a') || w.on('space');
      if (c.t > 0) c.t--;
      if (on && c.t === 0) { fire(); c.t = 14; }
    } else if (what === 'every') { if (w.tick > 0 && w.tick % Math.max(1, Math.round(+A * w.hz)) === 0) fire(); }
    else if (what === 'after') { if (!c.t && w.tick >= Math.round(+A * w.hz)) { c.t = 1; fire(); } }
    else if (what === 'count') { if (!c.t && holds(w, r.when)) { c.t = 1; fire(); } }
    else if (what === 'none') { if (!c.t && !w.match(`#${A}`).some((o: number) => w.get(o, 'thing').on)) { c.t = 1; fire(); } }
    else if (what === 'cover') {
      const as = list(w, A), bs = w.match(`#${B}`);
      if (!c.t && bs.length && bs.every((b: number) => as.some((a) => w.get(a, 'thing').gx < 0 && over(w, a, b, -(ONE >> 1))))) { c.t = 1; fire(); }
    }
  }

  k.system((w: Any) => {
    const game = w.ids.get('game'), F = w.get(game, 'arena');
    if (!F.end) {
      const rs: number[] = w.query('rule'), rules = rs.map((id) => rule(w.get(id, 'rule')));
      bring(w, F);
      for (const id of w.query('thing', 'pos')) if (w.get(id, 'thing').on) move(w, id, rules, F);
      for (const id of rs) { if (F.end) break; decide(w, id, F); }
      // What went off the field and has no rule for it is out of play.
      if (!F.end) for (const id of w.query('thing', 'pos')) {
        const t = w.get(id, 'thing'), p = w.get(id, 'pos');
        if (t.on && !t.who && (p.x < -3 * ONE || p.y < -3 * ONE || p.x > (F.w + 3) * ONE || p.y > (F.h + 3) * ONE)) { if (t.move === 'across') p.x = t.hx < 0 ? F.w * ONE : -w.get(id, 'box').w; else if (t.move === 'bounce') back(w, id); else park(w, id); }
      }
    }
    for (const id of w.query('count', 'label')) { const c = w.get(id, 'count'); w.get(id, 'label').text = c.text.replace('%', String(c.n)); }
    for (const id of w.query('clock', 'label')) { const c = w.get(id, 'clock'); if (!F.end) w.get(id, 'label').text = c.text.replace('%', String(Math.max(0, Math.ceil((c.s * w.hz - w.tick) / w.hz)))); }
    const end = w.ids.get('ending');
    if (end !== undefined && F.end) { const e = w.get(end, 'ending'); w.get(end, 'label').text = F.end === 1 ? e.won.replace('@', String(F.by)) : e.lost; }
  });
};
