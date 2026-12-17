// Where a world keeps its components: one table per component, each field one column over the
// entities that have it (docs/RUNTIME-2026-12-09.ko.md). Numbers sit in a typed array, strings
// and anything else in a plain array, so a pass over many entities reads memory in a row instead
// of one object per entity behind a hash lookup.
//
// A table answers as the Map<id, object> it replaces did (get, has, set, delete, keys, values,
// entries, forEach, size, in the order the ids came in), so a script and every older part of the
// engine work unchanged. What `get` hands out is a view: an object whose fields read and write
// the table's columns. One view per entity and component, made the first time it is asked for and
// kept, so the same component is the same object as before. A view whose component is taken away
// keeps a copy of what it held, as the old object did. Code that runs over many entities reads the
// columns (`cols`, `row`) and makes no views at all.
//
// A view's fields are accessors on its prototype, not its own properties (a view costs ~13 ns to
// make that way, ~730 ns with fields of its own, and a search makes many). So `{ ...comp }`,
// Object.assign and Object.keys see none of them: a copy is `w.read(id, comp)` (or `plain`). Reading
// and writing fields, `for...in`, `in` and JSON.stringify work as on the object it was.
import { registry } from './world.ts';

/** A component as the world hands it out: a view whose fields are the table's columns at its row. */
type Comp = Record<string, any>;

/**
 * The fields a component's tables have, the same for every world. A field nobody declared, set by a
 * script or kept by the engine beside the declared ones (`tiles.rows`), is added the first time it is
 * written; numbers are kept typed only in declared numeric fields.
 */
export interface Schema { name: string; fields: string[]; num: boolean[]; at: Map<string, number>; View: new (t: Table, r: number) => ViewBase }

/** What every view is: its table and row, kept private (a spread or Object.keys sees neither). */
class ViewBase {
  #t: Table;
  #r: number;
  constructor(t: Table, r: number) { this.#t = t; this.#r = r; }
  static tableOf(v: object): Table | undefined { return #t in v ? (v as ViewBase).#t : undefined; }
  static rowOf(v: object): number { return (v as ViewBase).#r; }
  static move(v: ViewBase, t: Table, r: number): void { v.#t = t; v.#r = r; }
  _g(k: number): unknown { const c = this.#t.cols[k]; return c === undefined ? undefined : c[this.#r]; }
  _s(k: number, x: unknown): void { this.#t.put(k, this.#r, x); }
  toJSON(): Record<string, unknown> { return copyRow(this.#t, this.#r); }
}

const SCHEMAS = new Map<string, Schema>();

export function schemaOf(name: string): Schema {
  let s = SCHEMAS.get(name);
  if (s) return s;
  s = { name, fields: [], num: [], at: new Map(), View: class extends ViewBase {} };
  SCHEMAS.set(name, s);
  for (const f of registry.get(name)?.fields ?? []) field(s, f.name, f.type !== 'str');
  // Kept by the engine beside the declared fields: the rows of a map, written under its line.
  if (name === 'tiles') field(s, 'rows', false);
  return s;
}

/** A field: column k, read and written through an accessor on the component's view class (enumerable, so `for...in` lists it). */
function field(s: Schema, name: string, num: boolean): number {
  const k = s.fields.length;
  s.fields.push(name); s.num.push(num); s.at.set(name, k);
  Object.defineProperty(s.View.prototype, name, {
    enumerable: true, configurable: true,
    get(this: ViewBase) { return this._g(k); },
    set(this: ViewBase, v: unknown) { this._s(k, v); },
  });
  return k;
}

const fieldAt = (s: Schema, name: string): number => s.at.get(name) ?? field(s, name, false);

const view = (t: Table, r: number): Comp => new t.schema.View(t, r) as unknown as Comp;

/**
 * A number column starts as an Int32Array (fixed-point values are whole and fit, and the engine's
 * loops read them as such); a number that does not fit makes it a Float64Array, which holds any
 * number exactly, and anything but a number makes it a plain array. So a column never changes a value.
 */
type Col = Int32Array | Float64Array | unknown[];

const EMPTY = new Int32Array(0);

/*play*/
/**
 * Number columns in shared memory, for the threads that move many entities in one tick (src/lanes.ts, `run --threads`,
 * node only). Off unless asked for; a built game never carries it. `sab`: an array of `like`'s kind with n places there.
 */
export const mem = { shared: false };
export const sab = <T extends Int32Array | Float64Array>(like: T | Int32ArrayConstructor, n: number): T => {
  const C = (typeof like === 'function' ? like : like.constructor) as Int32ArrayConstructor;
  return new C(new SharedArrayBuffer(n * C.BYTES_PER_ELEMENT)) as unknown as T;
};
// The tools copy tables by the hundred thousand (a search keeps a copy of a world per state, src/solve.ts), and V8 gives
// a typed array of more than 64 bytes memory of its own outside the heap, which costs about a microsecond to get and to
// give back. So there such a copy is cut from a block shared with others. A built game copies as it always did, and
// carries none of this.
let slab = new ArrayBuffer(0), slabAt = 0;
const dup = <T extends Int32Array | Float64Array>(a: T): T => {
  const bytes = a.byteLength;
  if (bytes <= 64) return a.slice() as T;
  if (slabAt + bytes > slab.byteLength) { slab = new ArrayBuffer(Math.max(1 << 16, bytes)); slabAt = 0; }
  const b = new (a.constructor as Float64ArrayConstructor)(slab, slabAt, a.length) as T;
  // (A Float64Array starts at a multiple of 8.)
  slabAt += (bytes + 7) & ~7;
  b.set(a as Float64Array);
  return b;
};
/*/play*/

/** Counts every change of who is in any table, of any world: an answer kept as of this count still holds (`sim.ts` find). */
export const changes = { n: 0 };

export class Table {
  readonly schema: Schema;
  /** By field index (schema.fields), the value of each row. */
  cols: Col[] = [];
  /** By row, the entity it holds, or -1 for a row whose entity left (rows keep the order entities came in). */
  ids: Int32Array;
  /** By entity id, its row here, or -1. */
  row: Int32Array;
  /** Rows in use, gaps included; entities held. */
  n = 0;
  size = 0;
  views: (Comp | undefined)[] = [];
  /**
   * Which entities are here, as a stamp: a new value of `changes.n` at each change (not of values), so no two
   * tables that hold different entities have the same one. A copy keeps its source's until either changes:
   * an answer kept for one holds for the other (a search's copies of a world ask the same questions).
   */
  version = ++changes.n;
  /**
   * Its arrays may be another table's too (`clone`): the first write of any kind copies them, so a copied
   * world costs nothing until it changes, and then only the tables it changes (a search keeps many).
   */
  lent = false;
  /**
   * Counts the values written through `put` (a view's setter, `set`, `write`): the engine's own loops write the
   * columns without it. Whoever keeps something worked out from the values (src/kernel.ts) sees by it that a script
   * or a tool changed one.
   */
  writes = 0;
  /** While lent: which columns are still another table's too (bit k: column k), and whether `ids` and `row` are. */
  shared = 0;
  sharedIds = false;

  constructor(name: string | Schema, cap = 8) {
    this.schema = typeof name === 'string' ? schemaOf(name) : name;
    this.ids = cap ? new Int32Array(cap) : EMPTY;
    this.row = EMPTY;
  }

  get [Symbol.toStringTag](): string { return 'Table'; }

  /** Makes its arrays its own before a write (see `lent`). */
  own(): void {
    if (!this.lent) return;
    for (let k = 0; k < this.cols.length; k++) this.ownCol(k);
    this.ownIds();
    this.lent = false;
  }

  /** Column k made this table's own, if it is still shared. */
  private ownCol(k: number): void {
    if (k > 30 ? this.lent : this.shared & (1 << k)) {
      const c = this.cols[k];
      if (c !== undefined) this.cols[k] = /*play*/mem.shared && !Array.isArray(c) ? ((m: Int32Array) => (m.set(c as Int32Array), m))(sab(c, c.length)) : !Array.isArray(c) ? dup(c) : /*/play*/c.slice() as Col;
      if (k <= 30) this.shared &= ~(1 << k);
    }
  }

  /** `ids` and `row` made its own, before who is here changes. */
  ownIds(): void {
    if (!this.sharedIds) return;
    this.ids = /*play*/dup(this.ids) ||/*/play*/ this.ids.slice();
    this.row = /*play*/dup(this.row) ||/*/play*/ this.row.slice();
    this.sharedIds = false;
  }

  /** The column of field k to read (made when first needed). Not to be written: that is `col`. */
  read(k: number): Col {
    return this.cols[k] ?? this.col(k);
  }

  /** The column of field k to read and write, made when first needed. */
  col(k: number): Col {
    if (this.lent) { if (k > 30) this.own(); else this.ownCol(k); }
    let c = this.cols[k];
    if (c === undefined) {
      c = this.schema.num[k] ? /*play*/mem.shared ? sab(Int32Array, this.ids.length) : /*/play*/new Int32Array(this.ids.length) : new Array(this.ids.length).fill(undefined);
      for (let i = this.cols.length; i < k; i++) if (this.cols[i] === undefined) this.cols[i] = undefined as never;
      this.cols[k] = c;
    }
    return c;
  }

  /** Writes a value; a number column that is given anything but a number becomes a plain array. */
  put(k: number, r: number, v: unknown): void {
    this.writes++;
    if (this.lent) { if (k > 30) this.own(); else this.ownCol(k); }
    let c = this.cols[k] ?? this.col(k);
    if (c instanceof Int32Array) {
      if (typeof v === 'number' && (v | 0) === v) { c[r] = v; return; }
      this.cols[k] = c = typeof v === 'number' ? Float64Array.from(c) : Array.from(c);
    }
    if (typeof v !== 'number' && c instanceof Float64Array) this.cols[k] = c = Array.from(c);
    (c as unknown[])[r] = v;
  }

  has(id: number): boolean { return id < this.row.length && id >= 0 && this.row[id] >= 0; }

  get(id: number): Comp | undefined {
    const r = id < this.row.length && id >= 0 ? this.row[id] : -1;
    if (r < 0) return undefined;
    return this.views[r] ??= view(this, r);
  }

  /** The row of `id`, or -1. */
  at(id: number): number { return id < this.row.length && id >= 0 ? this.row[id] : -1; }

  /** Puts a component on `id` (or over the one it has): each field of `data`, copied. The view it now has. */
  set(id: number, data: Record<string, unknown>): this {
    this.write(id, data);
    return this;
  }

  write(id: number, data: Record<string, unknown>): Comp {
    let r = this.at(id);
    if (r < 0) r = this.open(id);
    const s = this.schema;
    // Every declared field: one the data leaves out reads as undefined, as it did on the object it was.
    if (s.fields.length) for (let k = 0; k < s.fields.length; k++) this.put(k, r, data[s.fields[k]]);
    for (const f in data) if (!s.at.has(f)) this.put(fieldAt(s, f), r, data[f]);
    return this.views[r] ??= view(this, r);
  }

  /** A new row at the end for `id`. */
  private open(id: number): number {
    this.ownIds();
    if (this.n === this.ids.length) this.grow(Math.max(8, this.n * 2));
    if (id >= this.row.length) {
      const more = new Int32Array(Math.max(id + 1, this.row.length * 2)).fill(-1);
      more.set(this.row);
      this.row = more;
    }
    const r = this.n++;
    this.ids[r] = id;
    this.row[id] = r;
    this.size++;
    this.version = ++changes.n;
    return r;
  }

  private grow(cap: number): void {
    const ids = new Int32Array(cap);
    ids.set(this.ids.subarray(0, this.n));
    this.ids = ids;
    for (let k = 0; k < this.cols.length; k++) {
      const c = this.cols[k];
      if (c instanceof Int32Array || c instanceof Float64Array) {
        const m = /*play*/mem.shared ? sab(c, cap) : /*/play*/new (c.constructor as Int32ArrayConstructor)(cap);
        m.set(c.subarray(0, this.n));
        this.cols[k] = m;
        if (k <= 30) this.shared &= ~(1 << k);
      }
    }
  }

  delete(id: number): boolean {
    const r = this.at(id);
    if (r < 0) return false;
    this.ownIds();
    const v = this.views[r];
    // A view of a component taken away keeps what it held, on a table of its own.
    if (v) {
      const t = new Table(this.schema, 1);
      for (let k = 0; k < this.cols.length; k++) if (this.cols[k] !== undefined) t.put(k, 0, this.cols[k][r]);
      t.ids[0] = -1; t.n = 1;
      ViewBase.move(v as unknown as ViewBase, t, 0);
      this.views[r] = undefined;
    }
    this.ids[r] = -1;
    this.row[id] = -1;
    this.size--;
    this.version = ++changes.n;
    if (this.n - this.size > 16 && this.n - this.size > this.size) this.compact();
    else if (r === this.n - 1) this.n--;
    return true;
  }

  /** Closes the gaps left by entities that went, keeping the order the rest came in. */
  private compact(): void {
    this.own();
    let to = 0;
    for (let r = 0; r < this.n; r++) {
      const id = this.ids[r];
      if (id < 0) continue;
      if (to !== r) {
        this.ids[to] = id;
        this.row[id] = to;
        for (let k = 0; k < this.cols.length; k++) { const c = this.cols[k]; if (c !== undefined) c[to] = c[r] as never; }
        const v = this.views[r];
        if (v) ViewBase.move(v as unknown as ViewBase, this, to);
        this.views[to] = v;
      }
      to++;
    }
    for (let r = to; r < this.n; r++) {
      this.views[r] = undefined;
      for (let k = 0; k < this.cols.length; k++) { const c = this.cols[k]; if (Array.isArray(c)) c[r] = undefined; }
    }
    this.n = to;
    this.views.length = to;
  }

  clear(): void {
    const ids: number[] = [];
    for (let r = 0; r < this.n; r++) if (this.ids[r] >= 0) ids.push(this.ids[r]);
    for (const id of ids) this.delete(id);
  }

  /** The ids here, in the order they came. */
  *keys(): IterableIterator<number> {
    for (let r = 0; r < this.n; r++) { const id = this.ids[r]; if (id >= 0) yield id; }
  }

  *values(): IterableIterator<Comp> {
    for (let r = 0; r < this.n; r++) { const id = this.ids[r]; if (id >= 0) yield this.get(id)!; }
  }

  *entries(): IterableIterator<[number, Comp]> {
    for (let r = 0; r < this.n; r++) { const id = this.ids[r]; if (id >= 0) yield [id, this.get(id)!]; }
  }

  [Symbol.iterator](): IterableIterator<[number, Comp]> { return this.entries(); }

  forEach(fn: (v: Comp, id: number, t: this) => void): void {
    for (let r = 0; r < this.n; r++) { const id = this.ids[r]; if (id >= 0) fn(this.get(id)!, id, this); }
  }

  /**
   * A field a script set on a view that its component did not have is, for the moment, the view's own
   * property: it is put in a column of its own, as every field is, before the table is copied or read whole.
   */
  absorb(): void {
    const s = this.schema;
    for (let r = 0; r < this.n; r++) {
      const v = this.views[r];
      if (v === undefined) continue;
      // (A view has no properties of its own: its fields are on its class. Any it has a script gave it.)
      const keys = Object.keys(v);
      if (!keys.length) continue;
      for (const f of keys) {
        const x = v[f];
        delete v[f];
        this.put(fieldAt(s, f), r, x);
      }
    }
  }

  /** An independent copy: the same rows and values, no views yet. Both share their arrays until either writes (`lent`). */
  clone(): Table {
    this.absorb();
    const t = new Table(this.schema, 0);
    t.ids = this.ids; t.row = this.row; t.cols = this.cols.slice();
    t.n = this.n; t.size = this.size; t.version = this.version;
    t.lent = this.lent = true;
    t.shared = this.shared = -1;
    t.sharedIds = this.sharedIds = true;
    // (A plain object or array a script put in a field is the same reference in both, as `{ ...comp }` gave.)
    return t;
  }

  /** The component of `id` as a plain object (what `{ ...comp }` gave when it was an object). */
  plain(id: number): Record<string, unknown> | undefined {
    const r = this.at(id);
    if (r < 0) return undefined;
    return copyRow(this, r);
  }
}

/** Whether a component object is a view of a table (then `plain` copies it), and of which. */
export const tableOf = (v: object): Table | undefined => ViewBase.tableOf(v);
export const rowOf = (v: object): number => ViewBase.rowOf(v);

/** A component as a plain object, from a view or an object. */
export function plain(v: Record<string, unknown>): Record<string, unknown> {
  const t = tableOf(v);
  return t ? copyRow(t, rowOf(v)) : { ...v };
}

/** Row r as an object: each field that has a value (a declared field always, as the parser fills them all). */
function copyRow(t: Table, r: number): Record<string, unknown> {
  t.absorb();
  const out: Record<string, unknown> = {}, s = t.schema;
  for (let k = 0; k < t.cols.length; k++) {
    const c = t.cols[k];
    if (c === undefined) continue;
    const v = c[r];
    if (v !== undefined || s.num[k]) out[s.fields[k]] = v;
  }
  return out;
}
