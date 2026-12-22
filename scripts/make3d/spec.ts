// The spec a maker is given (bench/compare3d/CONTRACT.ko.md): read, and every fault said by its field.

export type Axis = 'x' | 'y' | 'z';
export const AXES: Axis[] = ['x', 'y', 'z'];
export const DIMS = ['width', 'height', 'depth'] as const;
export const COLORS = ['black', 'white', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'] as const;
export type Color = (typeof COLORS)[number];
export const RELATIONS = ['above', 'below', 'left', 'right', 'back', 'front', 'sides', 'inside', 'corners'] as const;
export type Relation = (typeof RELATIONS)[number];

export type Place = { word: Relation; of: string } | { word: 'row'; along: Axis } | { word: 'ring'; about: Axis };
export type Size = Partial<Record<'width' | 'height' | 'depth' | 'thick' | 'long', number>>;
export interface Move { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean }
export interface Part { role: string; count: number; color: Color; size: Size; place: Place[]; move?: Move; with?: string }
export interface Spec { name: string; size: Size; parts: Part[] }

/** A field of the spec that cannot be, and why. */
export interface Fault { field: string; why: string }
export const fmtFault = (f: Fault): string => `E ${f.field} ${f.why}`;

const say = (v: unknown): string => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 57)}...` : s; };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Read a spec's text. Faults come in the order of the file; a spec with any is not made. */
export function readSpec(text: string): { spec?: Spec; faults: Fault[] } {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { return { faults: [{ field: 'spec', why: `not JSON: ${(e as Error).message}` }] }; }
  return checkSpec(raw);
}

export function checkSpec(raw: unknown): { spec?: Spec; faults: Fault[] } {
  const faults: Fault[] = [];
  const bad = (field: string, why: string): void => void faults.push({ field, why });
  if (!isObject(raw)) return { faults: [{ field: 'spec', why: 'must be an object { "name", "size", "parts" }' }] };
  const fields = (o: Record<string, unknown>, at: string, known: readonly string[]): void => {
    for (const k of Object.keys(o)) if (!known.includes(k)) bad(at ? `${at}.${k}` : k, `unknown field (known here: ${known.join(', ')})`);
  };
  const word = (o: Record<string, unknown>, k: string, at: string, known: readonly string[]): boolean => {
    if (!own(o, k)) { bad(`${at}.${k}`, `missing: one of ${known.join(', ')}`); return false; }
    if (typeof o[k] !== 'string' || !known.includes(o[k] as string)) { bad(`${at}.${k}`, `unknown word ${say(o[k])} (one of ${known.join(', ')})`); return false; }
    return true;
  };
  const sizeOf = (v: unknown, at: string, known: readonly string[]): Size => {
    const out: Size = {};
    if (v === undefined) return out;
    if (!isObject(v)) { bad(at, `must be an object of lengths in metres (${known.join(', ')})`); return out; }
    fields(v, at, known);
    for (const k of known) if (own(v, k)) {
      const n = v[k];
      if (typeof n !== 'number' || !Number.isFinite(n)) bad(`${at}.${k}`, `must be a number of metres, not ${say(n)}`);
      else if (n <= 0) bad(`${at}.${k}`, `must be more than 0, not ${n}`);
      else (out as Record<string, number>)[k] = n;
    }
    return out;
  };

  fields(raw, '', ['name', 'size', 'parts']);
  if (typeof raw.name !== 'string' || !raw.name.trim()) bad('name', own(raw, 'name') ? `must be a name, not ${say(raw.name)}` : 'missing');
  const size = sizeOf(raw.size, 'size', DIMS);
  if (!Array.isArray(raw.parts) || !raw.parts.length) { bad('parts', own(raw, 'parts') ? 'must be a list of one part or more' : 'missing'); return { faults }; }

  const roles = new Map<string, number>(), colors = new Map<string, number>(), parts: Part[] = [];
  const list = raw.parts as unknown[];
  for (const p of list) if (isObject(p) && typeof p.role === 'string') roles.set(p.role, (roles.get(p.role) ?? 0) + 1);
  const known = [...roles.keys()].map(say).join(', '), met = new Set<string>();
  list.forEach((p, i) => {
    const at = `parts[${i}]`;
    if (!isObject(p)) return bad(at, 'must be an object { "role", "count", "color", ... }');
    fields(p, at, ['role', 'count', 'color', 'size', 'place', 'move', 'with']);
    const role = p.role;
    if (typeof role !== 'string' || !role.trim()) bad(`${at}.role`, own(p, 'role') ? `must be a name, not ${say(role)}` : 'missing');
    else { if (met.has(role)) bad(`${at}.role`, `${say(role)} is the role of an earlier part too: each part needs its own`); met.add(role); }
    const count = p.count;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) bad(`${at}.count`, own(p, 'count') ? `must be a whole number, 1 or more, not ${say(count)}` : 'missing');
    if (word(p, 'color', at, COLORS)) {
      const c = p.color as string;
      if (colors.has(c)) bad(`${at}.color`, `${c} is the color of parts[${colors.get(c)}] too: parts are told apart by color`);
      else colors.set(c, i);
    }
    const part: Part = { role: role as string, count: count as number, color: p.color as Color, size: sizeOf(p.size, `${at}.size`, [...DIMS, 'thick', 'long']), place: [] };
    if (own(p, 'place')) {
      if (!Array.isArray(p.place)) bad(`${at}.place`, 'must be a list of places');
      else p.place.forEach((w: unknown, k: number) => {
        const here = `${at}.place[${k}]`;
        if (!isObject(w)) return bad(here, 'must be an object { "word", ... }');
        if (!word(w, 'word', here, [...RELATIONS, 'row', 'ring'])) return;
        const arg = w.word === 'row' ? 'along' : w.word === 'ring' ? 'about' : 'of';
        fields(w, here, ['word', arg]);
        if (arg !== 'of') { if (word(w, arg, here, AXES)) part.place.push(w as Place); return; }
        if (typeof w.of !== 'string') bad(`${here}.of`, own(w, 'of') ? `must be the role of another part, not ${say(w.of)}` : 'missing: the role of another part');
        else if (!roles.has(w.of)) bad(`${here}.of`, `no part has the role ${say(w.of)} (the roles: ${known})`);
        else if (w.of === role) bad(`${here}.of`, `${say(w.of)} is this part itself: name another part`);
        else part.place.push(w as Place);
      });
    }
    if (own(p, 'move')) {
      const m = p.move, here = `${at}.move`;
      if (!isObject(m)) bad(here, 'must be an object { "kind", "axis", ... }');
      else {
        const kind = word(m, 'kind', here, ['turn', 'slide', 'spin']);
        fields(m, here, ['kind', 'axis', 'amount', 'together']);
        const axis = word(m, 'axis', here, AXES);
        if (own(m, 'together') && typeof m.together !== 'boolean') bad(`${here}.together`, `must be true or false, not ${say(m.together)}`);
        if (kind && m.kind !== 'spin') {
          if (typeof m.amount !== 'number' || !Number.isFinite(m.amount) || m.amount <= 0) bad(`${here}.amount`, own(m, 'amount') ? `must be a number more than 0, not ${say(m.amount)}` : `missing: how far it ${m.kind === 'turn' ? 'turns, in degrees' : 'slides, in metres'}`);
        } else if (kind && own(m, 'amount')) bad(`${here}.amount`, 'a spin goes round and round: it takes no amount');
        if (kind && axis) part.move = m as unknown as Move;
      }
    }
    if (own(p, 'with')) {
      if (typeof p.with !== 'string') bad(`${at}.with`, `must be the role of a part that moves, not ${say(p.with)}`);
      else if (!roles.has(p.with)) bad(`${at}.with`, `no part has the role ${say(p.with)} (the roles: ${known})`);
      else if (p.with === role) bad(`${at}.with`, `${say(p.with)} is this part itself: name another part`);
      else part.with = p.with;
    }
    parts.push(part);
  });
  if (faults.length) return { faults };
  const spec: Spec = { name: raw.name as string, size, parts };
  parts.forEach((p, i) => {
    const w = p.with === undefined ? undefined : parts.find((q) => q.role === p.with);
    if (w && !w.move) bad(`parts[${i}].with`, `${say(p.with)} does not move`);
  });
  circles(spec, bad);
  numbers(spec, bad);
  return faults.length ? { faults } : { spec, faults };
}

/** Places that go round: A above B and B above A. Said at the place that closes the circle. */
function circles(spec: Spec, bad: (field: string, why: string) => void): void {
  const way: Record<string, [number, number]> = { above: [1, 1], below: [1, -1], right: [0, 1], left: [0, -1], front: [2, 1], back: [2, -1] };
  const by = new Map(spec.parts.map((p, i) => [p.role, i])), past: Set<number>[][] = [0, 1, 2].map(() => spec.parts.map(() => new Set<number>()));
  const reaches = (a: number, from: number, to: number, seen = new Set<number>()): boolean => from === to || (!seen.has(from) && (seen.add(from), [...past[a][from]].some((n) => reaches(a, n, to, seen))));
  spec.parts.forEach((p, i) => p.place.forEach((w, k) => {
    if (!('of' in w) || !way[w.word]) return;
    const [a, side] = way[w.word], q = by.get(w.of)!, [far, near] = side > 0 ? [i, q] : [q, i];
    if (reaches(a, near, far)) bad(`parts[${i}].place[${k}].word`, `${w.word} ${say(w.of)} goes against the other places: they put it on the other side`);
    else past[a][far].add(near);
  }));
}

/** Numbers that cannot be together, seen field by field. What only shows in the layout is layout.ts's to say. */
function numbers(spec: Spec, bad: (field: string, why: string) => void): void {
  const total = DIMS.map((d) => spec.size[d]), said = total.filter((v) => v !== undefined) as number[];
  const over = (a: number, b: number): boolean => a > b * 1.01;
  const m = (v: number): string => String(Number(v.toPrecision(6)));
  spec.parts.forEach((p, i) => {
    const at = `parts[${i}]`, s = p.size;
    let big = false;
    DIMS.forEach((d, a) => {
      if (s[d] !== undefined && total[a] !== undefined && over(s[d]!, total[a]!)) { big = true; bad(`${at}.size.${d}`, `${m(s[d]!)} m is more than the whole object's ${d}, ${m(total[a]!)} m (size.${d})`); }
    });
    if (s.thick !== undefined) {
      const least = Math.min(...said);
      if (over(s.thick, least)) { big = true; bad(`${at}.size.thick`, `its shortest side, ${m(s.thick)} m, is more than the whole object's shortest side, ${m(least)} m`); }
      for (const d of [...DIMS, 'long'] as const) if (s[d] !== undefined && over(s.thick, s[d]!)) bad(`${at}.size.thick`, `the shortest side, ${m(s.thick)} m, is more than its ${d}, ${m(s[d]!)} m`);
    }
    if (s.long !== undefined) {
      const most = Math.max(...said);
      if (said.length === 3 && over(s.long, most)) { big = true; bad(`${at}.size.long`, `its longest side, ${m(s.long)} m, is more than the whole object's longest side, ${m(most)} m`); }
      for (const d of DIMS) if (s[d] !== undefined && over(s[d]!, s.long)) bad(`${at}.size.long`, `the longest side, ${m(s.long)} m, is less than its ${d}, ${m(s[d]!)} m`);
    }
    if (DIMS.every((d) => s[d] !== undefined)) {
      const own = DIMS.map((d) => s[d]!);
      if (s.thick !== undefined && over(Math.min(...own), s.thick)) bad(`${at}.size.thick`, `none of its sides is that short: the shortest is ${m(Math.min(...own))} m`);
      if (s.long !== undefined && over(s.long, Math.max(...own))) bad(`${at}.size.long`, `none of its sides is that long: the longest is ${m(Math.max(...own))} m`);
    }
    for (const [k, w] of p.place.entries()) {
      if (w.word === 'sides' && p.count % 2) bad(`${at}.count`, `${p.count} cannot be half on the left and half on the right (place[${k}]: sides): it must be even`);
      if (w.word === 'corners' && p.count < 4) bad(`${at}.count`, `${p.count} cannot be at all four corners (place[${k}]: corners): it must be 4 or more`);
    }
    if (big) return;
    // Inside one other part: no larger than it, one by one or in a line.
    for (const w of p.place) if (w.word === 'inside') {
      const q = spec.parts.find((o) => o.role === w.of)!, j = spec.parts.indexOf(q);
      if (q.count === 1) for (const [a, d] of DIMS.entries()) {
        const key = s[d] !== undefined ? d : 'thick', room = q.size[d], many = p.place.some((v) => v.word === 'row' && AXES.indexOf(v.along) === a) ? p.count : 1;
        if (s[key] === undefined || room === undefined || !over(s[key]! * many, room)) continue;
        return bad(`${at}.size.${key}`, `${many > 1 ? `${many} in a line, ${m(s[key]!)} m each, are` : `${m(s[key]!)} m is`} more than the ${d} of what it is inside, ${m(room)} m (parts[${j}].size.${d})`);
      }
    }
    // Side by side along an axis: how many there are in a line, times the least one can take there.
    const line = new Map<number, number>();
    for (const w of p.place) {
      if (w.word === 'row') line.set(AXES.indexOf(w.along), p.count);
      if (w.word === 'sides' || w.word === 'corners') line.set(0, Math.max(line.get(0) ?? 0, 2));
      if (w.word === 'corners') line.set(2, Math.max(line.get(2) ?? 0, 2));
    }
    for (const [a, many] of line) {
      const key = s[DIMS[a]] !== undefined ? DIMS[a] : 'thick', one = s[key];
      if (one === undefined || total[a] === undefined || !over(one * many, total[a]!)) continue;
      const why = `${many} in a line along ${AXES[a]}, ${m(one)} m each, take ${m(one * many)} m, more than the whole object's ${DIMS[a]}, ${m(total[a]!)} m`;
      bad(`${at}.size.${key}`, why);
      bad(`${at}.count`, why);
      break;
    }
  });
}
