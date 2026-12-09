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
import { registry } from './world.ts';

const T = Symbol('table'), R = Symbol('row');
/** A component as the world hands it out: a view whose fields are the table's columns at its row. */
type Comp = Record<string, any>;

/**
 * The fields a component's tables have, the same for every world. A field nobody declared, set by a
 * script or kept by the engine beside the declared ones (`tiles.rows`), is added the first time it is
 * written; numbers are kept typed only in declared numeric fields.
 */
export interface Schema { name: string; fields: string[]; num: boolean[]; at: Map<string, number>; desc: PropertyDescriptorMap }

const SCHEMAS = new Map<string, Schema>();

export function schemaOf(name: string): Schema {
  let s = SCHEMAS.get(name);
  if (s) return s;
  s = { name, fields: [], num: [], at: new Map(), desc: {} };
  SCHEMAS.set(name, s);
  for (const f of registry.get(name)?.fields ?? []) field(s, f.name, f.type !== 'str');
  // Kept by the engine beside the declared fields: the rows of a map, written under its line.
  if (name === 'tiles') field(s, 'rows', false);
  return s;
}

/**
 * A view's fields are its own enumerable properties, as an object's were, so `{ ...comp }`,
 * Object.keys and JSON see them. Each reads column k of the view's table at its row. The getters
 * and setters are made once per field, so every view of a component has the same shape.
 */
function field(s: Schema, name: string, num: boolean): number {
  const k = s.fields.length;
  s.fields.push(name); s.num.push(num); s.at.set(name, k);
  s.desc[name] = {
    enumerable: true, configurable: true,
    get(this: any) { const c = this[T].cols[k]; return c === undefined ? undefined : c[this[R]]; },
    set(this: any, v: unknown) { this[T].put(k, this[R], v); },
  };
  return k;
}

const fieldAt = (s: Schema, name: string): number => s.at.get(name) ?? field(s, name, false);

/** A view: a plain object, as the component was, whose table and row are hidden (not enumerable, not copied by a spread). */
function view(t: Table, r: number): Comp {
  const v = {};
  Object.defineProperty(v, T, { value: t, writable: true });
  Object.defineProperty(v, R, { value: r, writable: true });
  return Object.defineProperties(v, t.schema.desc);
}

/**
 * A number column starts as an Int32Array (fixed-point values are whole and fit, and the engine's
 * loops read them as such); a number that does not fit makes it a Float64Array, which holds any
 * number exactly, and anything but a number makes it a plain array. So a column never changes a value.
 */
type Col = Int32Array | Float64Array | unknown[];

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
  /** Counts changes to which entities are here (not to their values). */
  version = 0;

  constructor(name: string | Schema, cap = 8) {
    this.schema = typeof name === 'string' ? schemaOf(name) : name;
    this.ids = new Int32Array(cap);
    this.row = new Int32Array(0);
  }

  get [Symbol.toStringTag](): string { return 'Table'; }

  /** The column of field k, made when first needed. */
  col(k: number): Col {
    let c = this.cols[k];
    if (c === undefined) {
      c = this.schema.num[k] ? new Int32Array(this.ids.length) : new Array(this.ids.length).fill(undefined);
      for (let i = this.cols.length; i < k; i++) if (this.cols[i] === undefined) this.cols[i] = undefined as never;
      this.cols[k] = c;
    }
    return c;
  }

  /** Writes a value; a number column that is given anything but a number becomes a plain array. */
  put(k: number, r: number, v: unknown): void {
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
    this.version++;
    return r;
  }

  private grow(cap: number): void {
    const ids = new Int32Array(cap);
    ids.set(this.ids.subarray(0, this.n));
    this.ids = ids;
    for (let k = 0; k < this.cols.length; k++) {
      const c = this.cols[k];
      if (c instanceof Int32Array || c instanceof Float64Array) { const m = new (c.constructor as Int32ArrayConstructor)(cap); m.set(c.subarray(0, this.n)); this.cols[k] = m; }
    }
  }

  delete(id: number): boolean {
    const r = this.at(id);
    if (r < 0) return false;
    const v = this.views[r];
    // A view of a component taken away keeps what it held, on a table of its own.
    if (v) {
      const t = new Table(this.schema, 1);
      for (let k = 0; k < this.cols.length; k++) if (this.cols[k] !== undefined) t.put(k, 0, this.cols[k][r]);
      t.ids[0] = -1; t.n = 1;
      v[T] = t; v[R] = 0;
      this.views[r] = undefined;
    }
    this.ids[r] = -1;
    this.row[id] = -1;
    this.size--;
    this.version++;
    if (this.n - this.size > 16 && this.n - this.size > this.size) this.compact();
    else if (r === this.n - 1) this.n--;
    return true;
  }

  /** Closes the gaps left by entities that went, keeping the order the rest came in. */
  private compact(): void {
    let to = 0;
    for (let r = 0; r < this.n; r++) {
      const id = this.ids[r];
      if (id < 0) continue;
      if (to !== r) {
        this.ids[to] = id;
        this.row[id] = to;
        for (let k = 0; k < this.cols.length; k++) { const c = this.cols[k]; if (c !== undefined) c[to] = c[r] as never; }
        const v = this.views[r];
        if (v) v[R] = to;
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
      const keys = Object.keys(v);
      // (A view is made with every field its schema has: as many keys, and it holds nothing else.)
      if (keys.length === s.fields.length) continue;
      for (const f of keys) {
        if (s.at.has(f) && Object.getOwnPropertyDescriptor(v, f)!.get) continue;
        const x = v[f];
        delete v[f];
        const k = fieldAt(s, f);
        this.put(k, r, x);
        Object.defineProperty(v, f, s.desc[f]);
      }
    }
  }

  /** An independent copy: the same rows and values, no views yet. */
  clone(): Table {
    this.absorb();
    const t = new Table(this.schema, Math.max(8, this.n));
    t.ids.set(this.ids.subarray(0, this.n));
    t.row = this.row.slice();
    t.n = this.n; t.size = this.size;
    for (let k = 0; k < this.cols.length; k++) {
      const c = this.cols[k];
      if (c === undefined) continue;
      if (c instanceof Int32Array || c instanceof Float64Array) { const m = new (c.constructor as Int32ArrayConstructor)(t.ids.length); m.set(c.subarray(0, this.n)); t.cols[k] = m; }
      else t.cols[k] = c.slice(0, this.n);
    }
    // A plain object or array a script put in a field is copied one level down, as `{ ...comp }` did not: the same reference.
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
export const tableOf = (v: object): Table | undefined => (v as any)[T];
export const rowOf = (v: object): number => (v as any)[R];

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
