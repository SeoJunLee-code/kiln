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
  /** Rows of `row · nonbasic <= b`, one after another in one array (`rows` of them, `cols.length` wide), each with the variable basic in it. */
  private a = new Float64Array(0);
  private b: number[] = [];
  private basic: number[] = [];
  /** The variable in each column, and where each variable is: column c as c, row r as ~r. */
  private cols: number[] = [];
  private where: number[] = [];
  private cost: number[] = [];
  /** How much of `a` is this one's to write. */
  private room = 0;
  value = 0;
  dead = false;

  /** Arrays no longer used, to be used again: most copies are found to have no answer and dropped at once. */
  private static spare: Float64Array[] = [];
  private static scratch = new Float64Array(0);
  /** Done with: its array may be another's. */
  drop(): void { if (LP.spare.length < 16) LP.spare.push(this.a); this.a = new Float64Array(0); this.dead = true; }
  /** A copy, with room for `more` rows. */
  copy(more = 24): LP {
    const o = new LP(), n = this.cols.length, used = this.b.length * n, want = used + more * n, i = LP.spare.findIndex((x) => x.length >= want && x.length < want * 1.5);
    if (i >= 0) { o.a = LP.spare[i]; LP.spare.splice(i, 1); o.a.fill(0, used, want); } else o.a = new Float64Array(want);
    o.a.set(this.a.subarray(0, used)); o.room = want;
    o.b = this.b.slice(); o.basic = this.basic.slice(); o.cols = this.cols.slice();
    o.where = this.where.slice(); o.cost = this.cost.slice(); o.value = this.value; o.dead = this.dead;
    return o;
  }
  /** A new variable, 0 or more, at this cost. Variables come before the first row. */
  variable(cost = 0): number {
    if (this.b.length) throw new Error('make3d lp: a variable after the first row');
    const v = this.where.length;
    this.where.push(this.cols.length); this.cols.push(v); this.cost.push(cost);
    return v;
  }
  /** e <= 0 */
  le(e: Lin): void {
    const n = this.cols.length, at = this.b.length * n;
    if (at + n > this.room) { this.room = Math.max(at + 24 * n, this.room * 2); const wider = new Float64Array(this.room); wider.set(this.a.subarray(0, at)); this.a = wider; }
    const b = this.row(e, this.a, at);
    this.where.push(~this.b.length); this.basic.push(this.where.length - 1);
    this.b.push(b);
  }
  /** `e` in the variables that are not basic, added to the zeros at `to[at..]`; and its right side. */
  private row(e: Lin, to: Float64Array, at: number): number {
    const n = this.cols.length, a = this.a;
    let b = -e.c;
    for (const [v, k] of e.k) {
      const w = this.where[v];
      if (w >= 0) { to[at + w] += k; continue; }
      const r = ~w * n;
      for (let j = 0; j < n; j++) to[at + j] -= k * a[r + j];
      b -= k * this.b[~w];
    }
    return b;
  }
  /** Whether e <= 0 alone is already against the rows there are (it may be so and not be seen here). */
  refuses(e: Lin): boolean {
    const n = this.cols.length;
    if (LP.scratch.length < n) LP.scratch = new Float64Array(n * 2);
    const t = LP.scratch; t.fill(0, 0, n);
    if (this.row(e, t, 0) >= -TOL) return false;
    for (let j = 0; j < n; j++) if (t[j] < -1e-8) return false;
    return true;
  }
  ge(e: Lin): void { this.le(e.times(-1)); }
  eq(e: Lin): void { this.le(e); this.le(e.times(-1)); }

  /** Pivot until every row holds. False when none can: the rows contradict each other. */
  solve(): boolean {
    if (this.dead) return false;
    const n = this.cols.length, { a, b, cost, cols } = this;
    for (let step = 0; step < 4000; step++) {
      let r = -1, worst = -TOL;
      // The row furthest from holding; after many steps the first, so that no cycle lasts.
      for (let i = 0; i < b.length; i++) if (b[i] < worst) { r = i; if (step > 1500) break; worst = b[i]; }
      if (r < 0) return true;
      const at = r * n;
      let c = -1, best = Infinity;
      for (let j = 0; j < n; j++) if (a[at + j] < -1e-8) {
        const q = cost[j] / -a[at + j];
        if (q < best - 1e-12 || (q < best + 1e-12 && c >= 0 && (step > 1500 ? cols[j] < cols[c] : a[at + j] < a[at + c]))) { best = Math.min(best, q); c = j; }
      }
      if (c < 0) { this.dead = true; return false; }
      this.pivot(r, c);
    }
    this.dead = true;
    return false;
  }
  private pivot(r: number, c: number): void {
    const n = this.cols.length, a = this.a, at = r * n, p = 1 / a[at + c], cost = this.cost;
    for (let j = 0; j < n; j++) a[at + j] *= p;
    a[at + c] = p; this.b[r] *= p;
    // Most of a row is 0: only the columns that are not are worked on.
    const live: number[] = [];
    for (let j = 0; j < n; j++) if (j !== c && a[at + j] !== 0) live.push(j);
    for (let i = 0; i < this.b.length; i++) {
      if (i === r) continue;
      const o = i * n, k = a[o + c];
      if (k === 0) continue;
      for (let l = 0; l < live.length; l++) { const j = live[l]; a[o + j] -= k * a[at + j]; }
      a[o + c] = -k * p;
      this.b[i] -= k * this.b[r];
    }
    const k = cost[c];
    if (k !== 0) {
      for (const j of live) cost[j] = Math.max(0, cost[j] - k * a[at + j]);
      cost[c] = Math.max(0, -k * p);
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
