// A small linear program, for make3d's layout: numbers x >= 0, and goals "this sum is 0" with a cost
// for each unit it is over and under. A hard rule is a goal with a very high cost, so there is always
// an answer, and what cannot be met shows as a rule left broken (which rule, and by how much).

/** A sum of numbers times unknowns, plus `c`. */
export interface Expr { t: Map<number, number>; c: number }

export const num = (c: number): Expr => ({ t: new Map(), c });
export function add(a: Expr, b: Expr | number, k = 1): Expr {
  if (typeof b === 'number') return { t: new Map(a.t), c: a.c + b * k };
  const t = new Map(a.t);
  for (const [v, x] of b.t) t.set(v, (t.get(v) ?? 0) + x * k);
  return { t, c: a.c + b.c * k };
}
export const sub = (a: Expr, b: Expr | number): Expr => add(a, b, -1);
export function times(a: Expr, k: number): Expr {
  const t = new Map<number, number>();
  for (const [v, x] of a.t) t.set(v, x * k);
  return { t, c: a.c * k };
}

export interface Row { e: Expr; over: number; under: number; label: string }

export class Model {
  n = 0;
  rows: Row[] = [];
  value(): Expr { return { t: new Map([[this.n++, 1]]), c: 0 }; }
  /** e should be 0; each unit over costs `over`, each unit under costs `under`. */
  goal(e: Expr, over: number, under: number, label = ''): void { this.rows.push({ e, over, under, label }); }
  /** e <= 0 */
  most(e: Expr, cost: number, label = ''): void { this.goal(e, cost, 0, label); }

  solve(): { x: Float64Array; cost: number; broken: { label: string; by: number; cost: number }[]; at: (e: Expr) => number } {
    const V = this.n, R = this.rows.length, W = V + R;
    // Columns: the unknowns, then `under` of each row (`over` is its negative, so it is not stored).
    const T: Float64Array[] = [], b = new Float64Array(R), basis = new Int32Array(R), d = new Float64Array(W);
    for (let r = 0; r < R; r++) {
      const { e, over, under } = this.rows[r], row = new Float64Array(W), rhs = -e.c, s = rhs >= 0 ? 1 : -1;
      // e.t·x - over + under = rhs
      for (const [v, k] of e.t) row[v] = k * s;
      row[V + r] = s;
      T.push(row); b[r] = Math.abs(rhs) + 1e-10 * (r + 1);
      basis[r] = s > 0 ? V + r : W + r;
      const c = s > 0 ? under : over;
      for (let j = 0; j < W; j++) if (row[j]) d[j] -= c * row[j];
      d[V + r] += under;
    }
    let still = 0;
    for (let turn = 0; turn < 20000; turn++) {
      const bland = still > 60;
      let enter = -1, best = -1e-7;
      for (let j = 0; j < W; j++) {
        if (d[j] < best) { enter = j; if (bland) break; best = d[j]; }
        if (j >= V) {
          const p = this.rows[j - V].over + this.rows[j - V].under - d[j];
          if (p < best) { enter = j + R; if (bland) break; best = p; }
        }
      }
      if (enter < 0) break;
      const col = enter < W ? enter : enter - R, sign = enter < W ? 1 : -1;
      let leave = -1, ratio = Infinity;
      for (let r = 0; r < R; r++) {
        const a = T[r][col] * sign;
        if (a <= 1e-9) continue;
        const q = b[r] / a;
        if (q < ratio - 1e-12 || (q < ratio + 1e-12 && leave >= 0 && basis[r] < basis[leave])) { ratio = q; leave = r; }
      }
      if (leave < 0) throw new Error('the layout has no bound');
      still = ratio > 1e-9 ? 0 : still + 1;
      const row = T[leave], piv = row[col] * sign, cols: number[] = [];
      for (let j = 0; j < W; j++) { if (Math.abs(row[j]) < 1e-13) row[j] = 0; else { row[j] /= piv; cols.push(j); } }
      b[leave] /= piv;
      for (let r = 0; r < R; r++) {
        if (r === leave) continue;
        const a = T[r][col] * sign;
        if (!a) continue;
        const to = T[r];
        for (const j of cols) to[j] -= a * row[j];
        to[col] = 0;
        b[r] -= a * b[leave];
        if (b[r] < 0) b[r] = 0;
      }
      const dc = enter < W ? d[enter] : this.rows[col - V].over + this.rows[col - V].under - d[col];
      for (const j of cols) d[j] -= dc * row[j];
      d[col] = enter < W ? 0 : this.rows[col - V].over + this.rows[col - V].under;
      basis[leave] = enter;
    }
    const x = new Float64Array(V);
    for (let r = 0; r < R; r++) if (basis[r] < V) x[basis[r]] = b[r];
    const at = (e: Expr): number => { let s = e.c; for (const [v, k] of e.t) s += k * x[v]; return s; };
    let cost = 0;
    const broken: { label: string; by: number; cost: number }[] = [];
    for (const r of this.rows) {
      const v = at(r.e), c = v > 0 ? v * r.over : -v * r.under;
      cost += c;
      if (r.label && c > 0 && Math.abs(v) > 1e-6) broken.push({ label: r.label, by: Math.abs(v), cost: c });
    }
    return { x, cost, broken, at };
  }
}
