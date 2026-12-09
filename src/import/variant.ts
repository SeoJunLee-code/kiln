/**
 * Godot's text resource format (.tscn, .tres, project.godot), read without Godot: sections in
 * brackets, `key = value` lines, values in Godot's variant syntax (numbers, strings, arrays,
 * dictionaries, constructors such as Vector2(1, 2) or ExtResource("1_ab")). Only the file
 * format is read; nothing here comes from Godot's source.
 */

export interface Call { call: string; args: V[] }
export type V = number | string | boolean | null | V[] | { [k: string]: V } | Call;

export interface Section { tag: string; attrs: Record<string, V>; props: Map<string, V>; line: number }
export interface ResourceFile { head: Map<string, V>; sections: Section[] }

export const isCall = (v: V | undefined, name?: string): v is Call =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as Call).call === 'string' && Array.isArray((v as Call).args) && (name === undefined || (v as Call).call === name);

/** The numbers of a constructor such as Vector2(1, 2) or PackedVector2Array(...). */
export const nums = (v: V | undefined): number[] | null =>
  isCall(v) && v.args.every((a) => typeof a === 'number') ? (v.args as number[]) : null;

class Reader {
  i = 0;
  s: string;
  file: string;
  constructor(s: string, file: string) { this.s = s; this.file = file; }

  fail(msg: string): never {
    const line = this.s.slice(0, this.i).split('\n').length;
    throw new Error(`${this.file}:${line}: ${msg}`);
  }

  space(comments = false): void {
    for (;;) {
      const c = this.s[this.i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') this.i++;
      else if (comments && c === ';') while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++;
      else return;
    }
  }

  string(): string {
    this.i++; // opening quote
    let out = '';
    for (;;) {
      const c = this.s[this.i++];
      if (c === undefined) this.fail('string not closed');
      if (c === '"') return out;
      if (c !== '\\') { out += c; continue; }
      const e = this.s[this.i++];
      if (e === 'n') out += '\n';
      else if (e === 't') out += '\t';
      else if (e === 'r') out += '\r';
      else if (e === 'u') { out += String.fromCharCode(parseInt(this.s.slice(this.i, this.i + 4), 16)); this.i += 4; }
      else out += e;
    }
  }

  value(): V {
    this.space();
    const c = this.s[this.i];
    if (c === '"') return this.string();
    if ((c === '&' || c === '^') && this.s[this.i + 1] === '"') { this.i++; return this.string(); } // StringName, NodePath
    if (c === '[') return this.list(']');
    if (c === '{') {
      this.i++;
      const out: { [k: string]: V } = {};
      for (;;) {
        this.space();
        if (this.s[this.i] === '}') { this.i++; return out; }
        const k = this.value();
        this.space();
        if (this.s[this.i++] !== ':') this.fail('expected : in a dictionary');
        out[String(k)] = this.value();
        this.space();
        if (this.s[this.i] === ',') this.i++;
      }
    }
    const num = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(this.s.slice(this.i, this.i + 64));
    if (num) { this.i += num[0].length; return Number(num[0]); }
    const id = /^-?[A-Za-z_]\w*/.exec(this.s.slice(this.i, this.i + 128));
    if (!id) this.fail(`unexpected '${c ?? 'end of file'}'`);
    this.i += id[0].length;
    const word = id[0];
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null' || word === 'nil') return null;
    if (word === 'inf' || word === 'inf_neg' || word === '-inf') return word === 'inf' ? Infinity : -Infinity;
    if (word === 'nan') return NaN;
    this.space();
    if (this.s[this.i] !== '(') this.fail(`unexpected word '${word}'`);
    if (word === 'Object') {
      // Object(Class, "key": value, ...)
      this.i++;
      this.space();
      const cls = /^\w+/.exec(this.s.slice(this.i, this.i + 128))?.[0] ?? this.fail('Object without a class');
      this.i += cls.length;
      const props: { [k: string]: V } = {};
      for (;;) {
        this.space();
        if (this.s[this.i] === ')') { this.i++; return { call: 'Object', args: [cls, props] }; }
        if (this.s[this.i] === ',') { this.i++; continue; }
        const k = this.value();
        this.space();
        if (this.s[this.i++] !== ':') this.fail('expected : in an Object');
        props[String(k)] = this.value();
      }
    }
    // A packed byte array may be written as one base64 string (Godot 4.3+).
    return { call: word, args: this.list(')') };
  }

  list(close: string): V[] {
    this.i++;
    const out: V[] = [];
    for (;;) {
      this.space();
      if (this.s[this.i] === close) { this.i++; return out; }
      out.push(this.value());
      this.space();
      if (this.s[this.i] === ',') this.i++;
      else if (this.s[this.i] !== close) this.fail(`expected , or ${close}`);
    }
  }
}

/** Every section of a Godot text resource, and the keys before the first one (project.godot has some). */
export function parseResource(text: string, file = 'resource'): ResourceFile {
  const r = new Reader(text.replace(/^﻿/, ''), file);
  const head = new Map<string, V>();
  const sections: Section[] = [];
  let props = head;
  for (;;) {
    r.space(true);
    if (r.i >= r.s.length) break;
    if (r.s[r.i] === '[') {
      const line = r.s.slice(0, r.i).split('\n').length;
      r.i++;
      const tag = /^\w+/.exec(r.s.slice(r.i, r.i + 64))?.[0] ?? r.fail('section without a name');
      r.i += tag.length;
      const attrs: Record<string, V> = {};
      for (;;) {
        r.space();
        if (r.s[r.i] === ']') { r.i++; break; }
        const key = /^[\w/]+/.exec(r.s.slice(r.i, r.i + 128))?.[0] ?? r.fail(`bad section attribute in [${tag}]`);
        r.i += key.length;
        r.space();
        if (r.s[r.i++] !== '=') r.fail(`expected = after ${key}`);
        attrs[key] = r.value();
      }
      const s: Section = { tag, attrs, props: new Map(), line };
      sections.push(s);
      props = s.props;
      continue;
    }
    const eq = r.s.indexOf('=', r.i);
    const nl = r.s.indexOf('\n', r.i);
    if (eq < 0 || (nl >= 0 && nl < eq)) r.fail('expected key = value');
    const key = r.s.slice(r.i, eq).trim();
    r.i = eq + 1;
    props.set(key, r.value());
  }
  return { head, sections };
}

/** The bytes of a PackedByteArray: numbers, or one base64 string. */
export function bytesOf(v: V | undefined): Uint8Array | null {
  if (!isCall(v, 'PackedByteArray')) return null;
  if (v.args.length === 1 && typeof v.args[0] === 'string') return new Uint8Array(Buffer.from(v.args[0], 'base64'));
  return v.args.every((a) => typeof a === 'number') ? Uint8Array.from(v.args as number[]) : null;
}
