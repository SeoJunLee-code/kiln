// Reads one spec (bench/compare3d/CONTRACT.ko.md): every field and word is checked, and what is
// wrong is said as `E field reason`. A part larger than the whole is wrong however little it is over;
// the contract's 5% is for what is made, not for what is asked.

export type Axis = 'x' | 'y' | 'z';
export type Dim = 'width' | 'height' | 'depth';
export const DIMS: Dim[] = ['width', 'height', 'depth'];
export const AXES: Axis[] = ['x', 'y', 'z'];
export const COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', orange: '#ff8000', yellow: '#ffe000',
  green: '#00a000', blue: '#0050ff', purple: '#8000c0', pink: '#ff80c0', brown: '#8b4513',
};
export const OF_WORDS = ['above', 'below', 'left', 'right', 'back', 'front', 'sides', 'inside', 'corners'];
export interface Place { word: string; of?: string; along?: Axis; about?: Axis }
export interface Move { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean }
export interface Part {
  role: string; count: number; color: string;
  size?: Partial<Record<Dim | 'thick' | 'long', number>>; place?: Place[]; move?: Move; with?: string;
}
export interface Spec { name: string; size: Partial<Record<Dim, number>>; parts: Part[] }
export interface Fault { field: string; why: string }

/** The contract's tolerance: sizes may be off by this much, places by this much of the longest side. */
export const TOL = 0.05;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** The spec, or everything wrong with it. */
export function readSpec(text: string): { spec?: Spec; faults: Fault[] } {
  let v: unknown;
  try { v = JSON.parse(text.replace(/^\ufeff/, '')); } catch (e) { return { faults: [{ field: 'spec', why: `JSON이 아니다: ${(e as Error).message.replace(/\s+/g, ' ')}` }] }; }
  const faults = checkSpec(v);
  return faults.length ? { faults } : { spec: v as Spec, faults };
}

export function checkSpec(v: unknown): Fault[] {
  const out: Fault[] = [];
  const e = (field: string, why: string): void => { out.push({ field, why }); };
  if (!isObj(v)) { e('spec', '물건 하나({name, size, parts})가 아니다'); return out; }
  const at = (base: string, k: string): string => base ? `${base}.${k}` : k;
  const only = (o: Record<string, unknown>, base: string, ok: string[]): void => {
    for (const k of Object.keys(o)) if (!ok.includes(k)) e(at(base, k), `모르는 칸이다. 쓸 수 있는 칸: ${ok.join(', ')}`);
  };
  const need = (o: Record<string, unknown>, base: string, ks: string[]): void => { for (const k of ks) if (!has(o, k)) e(at(base, k), '빠졌다'); };
  const positive = (x: unknown, field: string): boolean => {
    if (typeof x !== 'number' || !Number.isFinite(x)) { e(field, '수가 아니다'); return false; }
    if (x <= 0) { e(field, '0보다 커야 한다'); return false; }
    return true;
  };
  const oneOf = (x: unknown, field: string, ok: string[], what: string): boolean => {
    if (typeof x === 'string' && ok.includes(x)) return true;
    e(field, `모르는 ${what}이다: ${JSON.stringify(x)}. 쓸 수 있는 것: ${ok.join(', ')}`); return false;
  };
  only(v, '', ['name', 'size', 'parts']); need(v, '', ['name', 'size', 'parts']);
  if (has(v, 'name') && typeof v.name !== 'string') e('name', '글자가 아니다');
  const whole: Partial<Record<Dim, number>> = {};
  if (has(v, 'size')) {
    if (!isObj(v.size)) e('size', 'width, height, depth를 담은 것이 아니다');
    else { only(v.size, 'size', DIMS); for (const d of DIMS) if (has(v.size, d) && positive(v.size[d], `size.${d}`)) whole[d] = v.size[d] as number; }
  }
  if (!has(v, 'parts')) return out;
  if (!Array.isArray(v.parts) || !v.parts.length) { e('parts', '부품이 하나는 있어야 한다'); return out; }
  const roles = new Map<string, number>(), colors = new Map<string, number>();
  v.parts.forEach((p, i) => {
    if (!isObj(p)) return;
    if (typeof p.role === 'string') { if (roles.has(p.role)) e(`parts[${i}].role`, `parts[${roles.get(p.role)}]와 같은 role이다`); else roles.set(p.role, i); }
    if (typeof p.color === 'string' && has(COLORS, p.color)) { if (colors.has(p.color)) e(`parts[${i}].color`, `parts[${colors.get(p.color)}]와 같은 색이다`); else colors.set(p.color, i); }
  });
  const target = (x: unknown, field: string, self: number): void => {
    if (typeof x !== 'string') e(field, '다른 부품의 role이 아니다');
    else if (!roles.has(x)) e(field, `없는 부품을 가리킨다: ${JSON.stringify(x)}`);
    else if (roles.get(x) === self) e(field, '자기를 가리킨다');
  };
  v.parts.forEach((p, i) => {
    const b = `parts[${i}]`;
    if (!isObj(p)) { e(b, '부품이 아니다'); return; }
    only(p, b, ['role', 'count', 'color', 'size', 'place', 'move', 'with']); need(p, b, ['role', 'count', 'color']);
    if (has(p, 'role') && (typeof p.role !== 'string' || !p.role)) e(`${b}.role`, '빈 글자이거나 글자가 아니다');
    if (has(p, 'count') && positive(p.count, `${b}.count`) && !Number.isInteger(p.count)) e(`${b}.count`, '정수가 아니다');
    if (has(p, 'color')) oneOf(p.color, `${b}.color`, Object.keys(COLORS), '색');
    if (has(p, 'size')) {
      if (!isObj(p.size)) e(`${b}.size`, '크기 칸을 담은 것이 아니다');
      else { only(p.size, `${b}.size`, [...DIMS, 'thick', 'long']); for (const k of [...DIMS, 'thick', 'long']) if (has(p.size, k)) positive(p.size[k], `${b}.size.${k}`); }
    }
    if (has(p, 'place')) {
      if (!Array.isArray(p.place)) e(`${b}.place`, '목록이 아니다');
      else p.place.forEach((w, j) => {
        const f = `${b}.place[${j}]`;
        if (!isObj(w)) { e(f, '자리가 아니다'); return; }
        if (!has(w, 'word')) { e(`${f}.word`, '빠졌다'); return; }
        if (!oneOf(w.word, `${f}.word`, [...OF_WORDS, 'row', 'ring'], '낱말')) return;
        const k = w.word === 'row' ? 'along' : w.word === 'ring' ? 'about' : 'of';
        only(w, f, ['word', k]); need(w, f, [k]);
        if (!has(w, k)) return;
        if (k === 'of') target(w.of, `${f}.of`, i); else oneOf(w[k], `${f}.${k}`, AXES, '축');
      });
    }
    if (has(p, 'move')) {
      const f = `${b}.move`, m = p.move;
      if (!isObj(m)) e(f, '움직임이 아니다');
      else if (!has(m, 'kind')) e(`${f}.kind`, '빠졌다');
      else if (oneOf(m.kind, `${f}.kind`, ['turn', 'slide', 'spin'], '움직임')) {
        const ks = m.kind === 'spin' ? ['kind', 'axis'] : ['kind', 'axis', 'amount'];
        only(m, f, [...ks, 'together']); need(m, f, ks);
        if (has(m, 'axis')) oneOf(m.axis, `${f}.axis`, AXES, '축');
        if (m.kind !== 'spin' && has(m, 'amount')) positive(m.amount, `${f}.amount`);
        if (has(m, 'together') && typeof m.together !== 'boolean') e(`${f}.together`, 'true나 false가 아니다');
      }
    }
    if (has(p, 'with')) target(p.with, `${b}.with`, i);
  });
  if (!out.length) sizes(v as unknown as Spec, e);
  return out;
}

/** Sizes that cannot be together: anything over is over (0.1 three times is 0.3), but two numbers for one length may differ by what is made's tolerance. */
function sizes(spec: Spec, e: (field: string, why: string) => void): void {
  const over = (part: number, room: number): boolean => part > room * (1 + 1e-9), differ = (more: number, less: number): boolean => more * (1 - TOL) > less * (1 + TOL);
  const what: Record<string, string> = { width: '넓다', height: '높다', depth: '깊다' };
  spec.parts.forEach((p, i) => {
    const s = p.size ?? {}, f = `parts[${i}].size`;
    const row = p.place?.find((w) => w.word === 'row');
    const homes = (p.place ?? []).filter((w) => w.word === 'inside').map((w) => spec.parts.find((q) => q.role === w.of)!);
    const rooms: { name: string; size: Partial<Record<string, number>> }[] = [{ name: '물건 전체', size: spec.size }];
    for (const h of homes) if (h.count === 1 && h.size) rooms.push({ name: JSON.stringify(h.role), size: h.size });
    const said = new Set<string>();
    const say = (k: string, why: string): void => { if (!said.has(k)) { said.add(k); e(k, why); } };
    for (const r of rooms) {
      for (const d of DIMS) {
        const room = r.size[d];
        if (room === undefined) continue;
        if (s[d] !== undefined && over(s[d], room)) say(`${f}.${d}`, `${r.name}보다 ${what[d]}`);
        if (s.thick !== undefined && over(s.thick, room)) say(`${f}.thick`, `${r.name}의 ${d}보다 두껍다`);
        if (row && AXES.indexOf(row.along!) === DIMS.indexOf(d) && p.count > 1) {
          const one = s[d] ?? s.thick;
          if (one !== undefined && !over(one, room) && over(one * p.count, room)) say(`${f}.${s[d] !== undefined ? d : 'thick'}`, `${p.count}개를 ${row.along}로 늘어놓으면 ${r.name}를 넘는다`);
        }
      }
      if (s.long !== undefined && DIMS.every((d) => r.size[d] !== undefined) && over(s.long, Math.max(...DIMS.map((d) => r.size[d]!)))) say(`${f}.long`, `${r.name}의 가장 긴 변보다 길다`);
      if (r.size.long !== undefined && s.long !== undefined && homes.length && over(s.long, r.size.long)) say(`${f}.long`, `${r.name}보다 길다`);
    }
    const sides = DIMS.filter((d) => s[d] !== undefined);
    for (const d of sides) {
      if (s.thick !== undefined && over(s.thick, s[d]!)) say(`${f}.thick`, `가장 짧은 변인데 ${d}보다 크다`);
      if (s.long !== undefined && over(s[d]!, s.long)) say(`${f}.long`, `가장 긴 변인데 ${d}보다 작다`);
    }
    if (s.thick !== undefined && s.long !== undefined && over(s.thick, s.long)) say(`${f}.thick`, '가장 짧은 변이 가장 긴 변보다 크다');
    if (sides.length === 3) {
      const v = sides.map((d) => s[d]!);
      if (s.thick !== undefined && differ(Math.min(...v), s.thick)) say(`${f}.thick`, '가장 짧은 변보다 작다');
      if (s.long !== undefined && differ(s.long, Math.max(...v))) say(`${f}.long`, '가장 긴 변보다 크다');
    }
  });
}
