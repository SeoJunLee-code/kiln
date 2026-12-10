// A board of cells for a sketch (src/sketch.ts): one `tiles` entity whose rows the rules change,
// and the actions the `game` block (src/parts/rules.ts) has for it. Life-like games, painting,
// stamping patterns, undo: a grid a person clicks on, kept in components so a replay, a rewind
// and a clone of the world all carry it.
//
//   board cells: 40 30; alive #f2c94c; dead #1d2433; lines #3a4252; wrap; rule B3/S23; undo 20
//       a board named cells, 40 columns by 30 rows of one unit, at pos 0 0 unless `at X Y`.
//       Cells are painted alive or dead; thin entities of the `lines` colour lie between them. `wrap`: the
//       edges meet. `rule B3/S23`: born with 3 neighbours, stays with 2 or 3 (Conway's).
//       `undo N`: how many changes `undo` can take back (20 if not said). `seed N`: where the
//       random numbers of `fill` begin (1 if not said), so the first fill is the same every time.
//   pattern glider: .#. ..# ###      rows of a pattern, # alive, for `stamp`
//
// The board's numbers, readable in the rules and in checks (all fixed-point, as fx fields are):
//   B.board.alive  live cells now       B.board.same  1 when the last step left it as it was
//   B.board.cx, B.board.cy  the cell under the pointer (-1 when it is off the board)
// Actions: step B, flip B (the cell under the pointer), paint B (the cell under the pointer, to
// what the last flip made it, while the mouse is down), clear B, fill B FRACTION, stamp B NAME
// (or stamp B EXPR: the Nth pattern, from 1), undo B. Every change but a step and a paint can be
// taken back; a paint belongs to the flip that began it.

export interface BoardDef {
  name: string; line: number; w: number; h: number; x: number; y: number;
  alive: string; dead: string; lines: string; wrap: boolean; born: number[]; stay: number[]; undo: number; seed: number;
}

export class BoardError extends Error { line: number; constructor(line: number, msg: string) { super(msg); this.line = line; } }

const color = /^#[0-9a-fA-F]{3,8}$|^[a-z]+$/;

export function parseBoard(name: string, spec: string, line: number): BoardDef {
  const b: BoardDef = { name, line, w: 0, h: 0, x: 0, y: 0, alive: '#f2c94c', dead: '#1d2433', lines: '#3a4252', wrap: false, born: [3], stay: [2, 3], undo: 20, seed: 1 };
  const parts = spec.split(';').map((s) => s.trim()).filter(Boolean);
  const size = /^(\d+)\s*(?:x\s*)?(\d+)$/.exec(parts.shift() ?? '');
  if (!size) throw new BoardError(line, `board NAME: COLUMNS ROWS; ... (board cells: 40 30; wrap; rule B3/S23)`);
  b.w = +size[1]; b.h = +size[2];
  if (b.w < 2 || b.h < 2 || b.w * b.h > 40000) throw new BoardError(line, `a board is 2 to 200 cells a side (${b.w} x ${b.h})`);
  for (const p of parts) {
    const [k, ...rest] = p.split(/\s+/), v = rest.join(' ');
    if (k === 'wrap' && !v) b.wrap = true;
    else if ((k === 'alive' || k === 'dead' || k === 'lines') && color.test(v)) b[k] = v;
    else if (k === 'at' && /^-?\d+(\.\d+)?\s+-?\d+(\.\d+)?$/.test(v)) [b.x, b.y] = v.split(/\s+/).map(Number);
    else if ((k === 'undo' || k === 'seed') && /^\d+$/.test(v)) b[k] = +v;
    else if (k === 'rule' && /^B[0-8]*\/S[0-8]*$/i.test(v)) {
      const [bn, sv] = v.toUpperCase().split('/');
      b.born = [...bn.slice(1)].map(Number); b.stay = [...sv.slice(1)].map(Number);
    } else throw new BoardError(line, `cannot read '${p}' on a board (at X Y, alive COLOR, dead COLOR, lines COLOR, wrap, rule B3/S23, undo N, seed N)`);
  }
  return b;
}

/** A pattern's rows: `.#. ..# ###` (# or o alive). */
export function parsePattern(spec: string, line: number): string[] {
  const rows = spec.trim().split(/\s+/);
  if (!rows.length || rows.some((r) => !/^[.#o]+$/.test(r))) throw new BoardError(line, `pattern NAME: rows of . and # with spaces between (pattern glider: .#. ..# ###)`);
  return rows.map((r) => r.replace(/#/g, 'o'));
}

/** Files a board needs beside the scene: none (its cells are painted colours, its lines entities). */
export function boardImages(_b: BoardDef): Record<string, string> { return {}; }

/**
 * The board's entity in the scene: a tiles map of dead cells painted in their colours, and the
 * lines between cells as thin entities over it (one per column and row edge), so a picture and a
 * list of what is drawn both show them.
 */
export function boardScene(b: BoardDef): string {
  const row = '.'.repeat(b.w), t = 0.06, out = [`entity ${b.name}`, `  pos ${b.x} ${b.y}`, `  tiles solid= paint=o:${b.alive},.:${b.dead}`, ...Array.from({ length: b.h }, () => `    ${row}`),
    `  board w=${b.w} h=${b.h} rule=${b.born.join('')}/${b.stay.join('')} wrap=${b.wrap ? 1 : 0} keep=${b.undo} rng=${b.seed}`, ''];
  out.push(`prefab ${b.name}_line`, `  sprite color=${b.lines}`, '');
  for (let x = 0; x <= b.w; x++) out.push(`entity ${b.name}_col${x}`, `  like ${b.name}_line`, `  pos ${+(b.x + x - t / 2).toFixed(3)} ${b.y}`, `  box ${t} ${b.h}`);
  for (let y = 0; y <= b.h; y++) out.push(`entity ${b.name}_row${y}`, `  like ${b.name}_line`, `  pos ${b.x} ${+(b.y + y - t / 2).toFixed(3)}`, `  box ${b.w} ${t}`);
  return out.join('\n') + '\n';
}

/** The component and helpers the script needs for boards (once, whatever the number of boards). */
export function boardCode(ONE: number): string {
  return `  k.component('board', 'a board of cells: its rows are the tiles of the same entity (o alive, . dead)', [
    { name: 'w', type: 'int', def: 0 }, { name: 'h', type: 'int', def: 0 }, { name: 'rule', type: 'str', def: '3/23' }, { name: 'wrap', type: 'int', def: 0 },
    { name: 'keep', type: 'int', def: 20 }, { name: 'rng', type: 'int', def: 1 },
    { name: 'alive', type: 'fx', def: 0 }, { name: 'same', type: 'fx', def: 0 }, { name: 'cx', type: 'fx', def: ${-ONE} }, { name: 'cy', type: 'fx', def: ${-ONE} },
    { name: 'brush', type: 'int', def: -1 }, { name: 'lx', type: 'int', def: -1 }, { name: 'ly', type: 'int', def: -1 }, { name: 'undo', type: 'str', def: '' },
  ]);
  const B = {
    rows: (w, b) => w.get(b, 'tiles').rows.split('\\n'),
    set: (w, b, rows, same) => {
      const t = w.get(b, 'tiles'), bd = w.get(b, 'board'), text = rows.join('\\n');
      bd.same = same ? ${ONE} : 0;
      if (t.rows === text) return;
      t.rows = text; let n = 0; for (const r of rows) for (const ch of r) if (ch === 'o') n++;
      bd.alive = n * ${ONE};
    },
    save: (w, b) => { const bd = w.get(b, 'board'), list = bd.undo ? bd.undo.split('|') : []; list.unshift(w.get(b, 'tiles').rows.replace(/\\n/g, '/')); bd.undo = list.slice(0, bd.keep).join('|'); },
    step: (w, b) => {
      const bd = w.get(b, 'board'), rows = B.rows(w, b), W = bd.w, H = bd.h, [bn, sv] = bd.rule.split('/');
      const at = (x, y) => { if (bd.wrap) { x = (x + W) % W; y = (y + H) % H; } else if (x < 0 || y < 0 || x >= W || y >= H) return 0; return rows[y][x] === 'o' ? 1 : 0; };
      const out = [];
      for (let y = 0; y < H; y++) { let r = ''; for (let x = 0; x < W; x++) {
        let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) n += at(x + dx, y + dy);
        r += (rows[y][x] === 'o' ? sv : bn).includes(String(n)) ? 'o' : '.';
      } out.push(r); }
      B.set(w, b, out, out.join('') === rows.join(''));
    },
    cell: (w, b) => { const bd = w.get(b, 'board'); return bd.cx < 0 || bd.cy < 0 ? null : [Math.trunc(bd.cx / ${ONE}), Math.trunc(bd.cy / ${ONE})]; },
    put: (w, b, x, y, v) => { const rows = B.rows(w, b); rows[y] = rows[y].slice(0, x) + v + rows[y].slice(x + 1); B.set(w, b, rows, false); },
    flip: (w, b) => { const bd = w.get(b, 'board'), c = B.cell(w, b); if (!c) return; B.save(w, b); const v = B.rows(w, b)[c[1]][c[0]] === 'o' ? '.' : 'o'; bd.brush = v === 'o' ? 1 : 0; bd.lx = c[0]; bd.ly = c[1]; B.put(w, b, c[0], c[1], v); },
    // every cell on the line from the cell painted last to the one under the pointer: a quick drag skips none
    paint: (w, b) => {
      const bd = w.get(b, 'board'), c = B.cell(w, b); if (!c || bd.brush < 0) return;
      const v = bd.brush ? 'o' : '.', rows = B.rows(w, b);
      let x = bd.lx < 0 ? c[0] : bd.lx, y = bd.ly < 0 ? c[1] : bd.ly;
      const dx = Math.abs(c[0] - x), dy = -Math.abs(c[1] - y), sx = x < c[0] ? 1 : -1, sy = y < c[1] ? 1 : -1;
      let e = dx + dy, changed = false;
      for (;;) {
        if (rows[y][x] !== v) { rows[y] = rows[y].slice(0, x) + v + rows[y].slice(x + 1); changed = true; }
        if (x === c[0] && y === c[1]) break;
        const e2 = 2 * e; if (e2 >= dy) { e += dy; x += sx; } if (e2 <= dx) { e += dx; y += sy; }
      }
      bd.lx = c[0]; bd.ly = c[1];
      if (changed) B.set(w, b, rows, false);
    },
    clear: (w, b) => { const bd = w.get(b, 'board'); B.save(w, b); B.set(w, b, Array.from({ length: bd.h }, () => '.'.repeat(bd.w)), false); },
    fill: (w, b, p) => {
      const bd = w.get(b, 'board'); B.save(w, b);
      // mulberry32, its state in the board: the first fill after a start is the same every time
      const rnd = () => { bd.rng = (bd.rng + 0x6d2b79f5) | 0; let t = bd.rng; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const q = p / ${ONE}, rows = [];
      for (let y = 0; y < bd.h; y++) { let r = ''; for (let x = 0; x < bd.w; x++) r += rnd() < q ? 'o' : '.'; rows.push(r); }
      B.set(w, b, rows, false);
    },
    stamp: (w, b, pat) => {
      const bd = w.get(b, 'board'), c = B.cell(w, b); if (!c || !pat) return; B.save(w, b);
      const rows = B.rows(w, b);
      pat.forEach((pr, dy) => { for (let dx = 0; dx < pr.length; dx++) if (pr[dx] === 'o') {
        let x = c[0] + dx, y = c[1] + dy; if (bd.wrap) { x %= bd.w; y %= bd.h; } else if (x >= bd.w || y >= bd.h) continue;
        rows[y] = rows[y].slice(0, x) + 'o' + rows[y].slice(x + 1);
      } });
      B.set(w, b, rows, false);
    },
    undo: (w, b) => { const bd = w.get(b, 'board'); if (!bd.undo) return; const list = bd.undo.split('|'); B.set(w, b, list.shift().split('/'), false); bd.undo = list.join('|'); },
    // the cell under the pointer, and the end of a paint when the mouse goes up
    look: (w, b) => {
      const bd = w.get(b, 'board'), p = w.get(b, 'pos'), q = w.pointer;
      const x = q ? Math.floor((q.x - p.x) / ${ONE}) : -1, y = q ? Math.floor((q.y - p.y) / ${ONE}) : -1;
      const on = x >= 0 && y >= 0 && x < bd.w && y < bd.h;
      bd.cx = on ? x * ${ONE} : ${-ONE}; bd.cy = on ? y * ${ONE} : ${-ONE};
      if (!w.on('mouse')) { bd.brush = -1; bd.lx = -1; bd.ly = -1; }
    },
  };
`;
}

