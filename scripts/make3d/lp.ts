// A small linear program, solved by the dual simplex on a dictionary, made to be branched on: keep a
// solved one, copy it, add a row, and it takes a few pivots to solve again. Every variable is 0 or
// more and every cost is 0 or more, so the start (all variables 0) is dual feasible and no first
// phase is needed. Only + - * / and comparisons in a fixed order: the same answer on every machine.

/** Σ k·x + c, sparse by variable. */
export class Lin {
  readonly k: Map<number, number>;
  readonly c: number;
  constructor(k: Map<number, number> = new Map(), c = 0) { this.k = k; this.c = c; }
  static of(v: number, k = 1): Lin { return new Lin(new Map([[v, k]])); }
  static num(c: number): Lin { return new Lin(new Map(), c); }
  plus(o: Lin | number, times = 1): Lin {
    if (typeof o === 'number') return new Lin(this.k, this.c + o * times);
    const k = new Map(this.k);
    for (const [v, a] of o.k) { const s = (k.get(v) ?? 0) + a * times; if (s === 0) k.delete(v); else k.set(v, s); }
    return new Lin(k, this.c + o.c * times);
  }
  minus(o: Lin | number): Lin { return this.plus(o, -1); }
  times(t: number): Lin { if (t === 0) return Lin.num(0); const k = new Map<number, number>(); for (const [v, a] of this.k) k.set(v, a * t); return new Lin(k, this.c * t); }
  at(x: ArrayLike<number>): number { let s = this.c; for (const [v, a] of this.k) s += a * x[v]; return s; }
}

const TOL = 1e-9;

export class LP {
  /** Rows of `row · nonbasic <= b`, each with the variable basic in it; `width` columns are set aside in each. */
  private a: Float64Array[] = [];
  private b: number[] = [];
  private basic: number[] = [];
  /** The variable in each column, and where each variable is: column c as c, row r as ~r. */
  private cols: number[] = [];
  private where: number[] = [];
  private cost: number[] = [];
  value = 0;
  dead = false;

  copy(): LP {
    const o = new LP();
    o.a = this.a.map((r) => r.slice()); o.b = this.b.slice(); o.basic = this.basic.slice(); o.cols = this.cols.slice();
    o.where = this.where.slice(); o.cost = this.cost.slice(); o.value = this.value; o.dead = this.dead;
    return o;
  }
  /** A new variable, 0 or more, at this cost. Variables come before the first row. */
  variable(cost = 0): number {
    if (this.a.length) throw new Error('make3d lp: a variable after the first row');
    const v = this.where.length;
    this.where.push(this.cols.length); this.cols.push(v); this.cost.push(cost);
    return v;
  }
  /** e <= 0 */
  le(e: Lin): void {
    const n = this.cols.length, row = new Float64Array(n);
    let b = -e.c;
    for (const [v, k] of e.k) {
      const w = this.where[v];
      if (w >= 0) { row[w] += k; continue; }
      const r = this.a[~w];
      for (let j = 0; j < n; j++) row[j] -= k * r[j];
      b -= k * this.b[~w];
    }
    this.where.push(~this.a.length); this.basic.push(this.where.length - 1);
    this.a.push(row); this.b.push(b);
  }
  ge(e: Lin): void { this.le(e.times(-1)); }
  eq(e: Lin): void { this.le(e); this.le(e.times(-1)); }

  /** Pivot until every row holds. False when none can: the rows contradict each other. */
  solve(): boolean {
    if (this.dead) return false;
    const n = this.cols.length;
    for (let step = 0; step < 4000; step++) {
      let r = -1, worst = -TOL;
      // The row furthest from holding; after many steps the first, so that no cycle lasts.
      for (let i = 0; i < this.b.length; i++) if (this.b[i] < worst) { r = i; if (step > 1500) break; worst = this.b[i]; }
      if (r < 0) return true;
      const row = this.a[r];
      let c = -1, best = Infinity;
      for (let j = 0; j < n; j++) if (row[j] < -1e-8) {
        const q = this.cost[j] / -row[j];
        if (q < best - 1e-12 || (q < best + 1e-12 && c >= 0 && (step > 1500 ? this.cols[j] < this.cols[c] : row[j] < row[c]))) { best = Math.min(best, q); c = j; }
      }
      if (c < 0) { this.dead = true; return false; }
      this.pivot(r, c);
    }
    this.dead = true;
    return false;
  }
  private pivot(r: number, c: number): void {
    const n = this.cols.length, row = this.a[r], p = 1 / row[c];
    for (let j = 0; j < n; j++) row[j] *= p;
    row[c] = p; this.b[r] *= p;
    for (let i = 0; i < this.a.length; i++) {
      if (i === r) continue;
      const other = this.a[i], k = other[c];
      if (k === 0) continue;
      for (let j = 0; j < n; j++) other[j] -= k * row[j];
      other[c] = -k * p;
      this.b[i] -= k * this.b[r];
    }
    const k = this.cost[c];
    if (k !== 0) {
      for (let j = 0; j < n; j++) this.cost[j] = Math.max(0, this.cost[j] - k * row[j]);
      this.cost[c] = Math.max(0, -k * p);
      this.value += k * this.b[r];
    }
    const enter = this.cols[c], leave = this.basic[r];
    this.cols[c] = leave; this.basic[r] = enter; this.where[enter] = ~r; this.where[leave] = c;
  }
  /** Every variable's value (the first `count`). */
  values(count: number): Float64Array {
    const x = new Float64Array(count);
    for (let v = 0; v < count; v++) { const w = this.where[v]; x[v] = w >= 0 ? 0 : this.b[~w]; }
    return x;
  }
}
