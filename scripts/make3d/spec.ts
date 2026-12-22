// Read a make3d spec (bench/compare3d/CONTRACT.ko.md, "명세") and say which fields are wrong.
// Calling a good spec wrong is the worst thing this file can do: a number is refused only when no
// object could have it. The contract's 5% is for measuring a GLB, not for what a spec says.

export type Axis = 'x' | 'y' | 'z';
export interface Place { word: string; of?: string; along?: Axis; about?: Axis }
export interface Part {
  role: string;
  count: number;
  color: string;
  size?: Partial<Record<'width' | 'height' | 'depth' | 'thick' | 'long', number>>;
  place?: Place[];
  move?: { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean };
  with?: string;
}
export interface Spec { name: string; size: Partial<Record<'width' | 'height' | 'depth', number>>; parts: Part[] }
export interface SpecError { field: string; why: string }

/** The 11 colour names a spec may use, and what each is (sRGB). */
export const COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', orange: '#ff8000', yellow: '#ffe000',
  green: '#00a000', blue: '#0050ff', purple: '#8000c0', pink: '#ff80c0', brown: '#8b4513',
};
/** Words that place a part against another one (`of`). `row` takes `along`, `ring` takes `about`. */
export const OF_WORDS = ['above', 'below', 'left', 'right', 'back', 'front', 'sides', 'inside', 'corners'];
export const DIMS = [['width', 'x'], ['height', 'y'], ['depth', 'z']] as const;

/** Is `a` more than `b`? Rounding (3 × 0.3 against 0.9) is not more. */
const over = (a: number, b: number): boolean => a > b * (1 + 1e-6);

// The most basic faults first: what the text says, then what is missing, then what it points at, then sums.
const SHAPE = 0, VALUE = 1, MISSING = 2, POINTS = 3, SUM = 4;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (o: Obj, k: string): boolean => Object.hasOwn(o, k);
const show = (v: unknown): string => {
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 40 ? s.slice(0, 37) + '...' : s;
};

/** The spec, or every wrong field in it, the most basic first. */
export function parseSpec(json: unknown): { spec?: Spec; errors: SpecError[] } {
  const found: (SpecError & { rank: number })[] = [];
  const bad = (rank: number, field: string, why: string): void => {
    if (!found.some((e) => e.field === field)) found.push({ rank, field, why });
  };
  const done = (): { spec?: Spec; errors: SpecError[] } => found.length
    ? { errors: found.sort((a, b) => a.rank - b.rank).map(({ field, why }) => ({ field, why })) }
    : { spec: json as Spec, errors: [] };

  const known = (o: Obj, at: string, fields: readonly string[]): void => {
    for (const k of Object.keys(o)) if (!fields.includes(k)) bad(SHAPE, at + k, `모르는 칸이다(쓸 수 있는 칸: ${fields.join(', ')})`);
  };
  /** The field's text, when it is there and is text. */
  const text = (o: Obj, at: string, k: string, need = true): string | undefined => {
    if (!has(o, k)) { if (need) bad(MISSING, at + k, '꼭 있어야 하는 칸이 없다'); return undefined; }
    if (typeof o[k] !== 'string') { bad(SHAPE, at + k, `글자여야 한다: ${show(o[k])}`); return undefined; }
    return o[k];
  };
  const oneOf = (o: Obj, at: string, k: string, names: readonly string[], what: string): string | undefined => {
    const v = text(o, at, k);
    if (v !== undefined && !names.includes(v)) { bad(VALUE, at + k, `모르는 ${what}: ${show(v)}(쓸 수 있는 것: ${names.join(', ')})`); return undefined; }
    return v;
  };
  const positive = (o: Obj, at: string, k: string): number | undefined => {
    const v = o[k];
    if (typeof v !== 'number') { bad(SHAPE, at + k, `수여야 한다: ${show(v)}`); return undefined; }
    if (!Number.isFinite(v) || v <= 0) { bad(VALUE, at + k, `0보다 큰 유한한 수여야 한다: ${v}`); return undefined; }
    return v;
  };
  const lengths = (v: unknown, at: string, names: readonly string[]): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!isObj(v)) { bad(SHAPE, at, `{ } 묶음이어야 한다: ${show(v)}`); return out; }
    known(v, `${at}.`, names);
    for (const k of names) if (has(v, k)) { const n = positive(v, `${at}.`, k); if (n !== undefined) out[k] = n; }
    return out;
  };
  const AXES = ['x', 'y', 'z'];

  if (!isObj(json)) { bad(SHAPE, 'spec', `명세는 { "name", "size", "parts" } 묶음이어야 한다: ${show(json)}`); return done(); }
  known(json, '', ['name', 'size', 'parts']);
  text(json, '', 'name');
  let whole: Record<string, number> = {};
  if (!has(json, 'size')) bad(MISSING, 'size', '꼭 있어야 하는 칸이 없다');
  else whole = lengths(json.size, 'size', ['width', 'height', 'depth']);
  if (!has(json, 'parts')) { bad(MISSING, 'parts', '꼭 있어야 하는 칸이 없다'); return done(); }
  if (!Array.isArray(json.parts)) { bad(SHAPE, 'parts', `[ ] 목록이어야 한다: ${show(json.parts)}`); return done(); }
  if (!json.parts.length) bad(MISSING, 'parts', '부품이 하나도 없다');

  const list: unknown[] = json.parts;
  const roles = list.map((p) => (isObj(p) && typeof p.role === 'string' ? p.role : undefined));
  const sizes: Record<string, number>[] = list.map(() => ({}));
  const colors = new Map<string, number>();
  const points = (at: string, to: string | undefined, i: number): void => {
    if (to === undefined) return;
    if (!roles.includes(to)) bad(POINTS, at, `없는 부품을 가리킨다: ${show(to)}`);
    else if (to === roles[i]) bad(POINTS, at, `자기 자신을 가리킨다: ${show(to)}`);
  };

  list.forEach((p, i) => {
    const at = `parts[${i}]`;
    if (!isObj(p)) { bad(SHAPE, at, `{ } 묶음이어야 한다: ${show(p)}`); return; }
    known(p, `${at}.`, ['role', 'count', 'color', 'size', 'place', 'move', 'with']);

    const role = text(p, `${at}.`, 'role');
    if (role !== undefined && roles.indexOf(role) < i) bad(POINTS, `${at}.role`, `parts[${roles.indexOf(role)}]과 이름이 같다: ${show(role)}`);
    const color = oneOf(p, `${at}.`, 'color', Object.keys(COLORS), '색');
    if (color !== undefined) {
      if (colors.has(color)) bad(POINTS, `${at}.color`, `parts[${colors.get(color)}]과 색이 같다(부품은 색으로 찾는다): ${color}`);
      else colors.set(color, i);
    }
    let count: number | undefined;
    if (!has(p, 'count')) bad(MISSING, `${at}.count`, '꼭 있어야 하는 칸이 없다');
    else if (typeof p.count !== 'number') bad(SHAPE, `${at}.count`, `수여야 한다: ${show(p.count)}`);
    else if (!Number.isInteger(p.count) || p.count < 1) bad(VALUE, `${at}.count`, `1 이상의 정수여야 한다: ${p.count}`);
    else count = p.count;

    if (has(p, 'size')) sizes[i] = lengths(p.size, `${at}.size`, ['width', 'height', 'depth', 'thick', 'long']);
    const size = sizes[i];

    const rows: Axis[] = [];
    if (has(p, 'place')) {
      if (!Array.isArray(p.place)) bad(SHAPE, `${at}.place`, `[ ] 목록이어야 한다: ${show(p.place)}`);
      else p.place.forEach((q: unknown, j) => {
        const pl = `${at}.place[${j}]`;
        if (!isObj(q)) { bad(SHAPE, pl, `{ } 묶음이어야 한다: ${show(q)}`); return; }
        const word = oneOf(q, `${pl}.`, 'word', [...OF_WORDS, 'row', 'ring'], '낱말');
        if (word === undefined) { known(q, `${pl}.`, ['word', 'of', 'along', 'about']); return; }
        if (word === 'row' || word === 'ring') {
          const k = word === 'row' ? 'along' : 'about';
          known(q, `${pl}.`, ['word', k]);
          const axis = oneOf(q, `${pl}.`, k, AXES, '축');
          if (word === 'row' && axis) rows.push(axis as Axis);
        } else {
          known(q, `${pl}.`, ['word', 'of']);
          points(`${pl}.of`, text(q, `${pl}.`, 'of'), i);
        }
      });
    }

    if (has(p, 'move')) {
      const m = p.move, mv = `${at}.move.`;
      if (!isObj(m)) bad(SHAPE, `${at}.move`, `{ } 묶음이어야 한다: ${show(m)}`);
      else {
        const kind = oneOf(m, mv, 'kind', ['turn', 'slide', 'spin'], '움직임');
        known(m, mv, kind === 'spin' ? ['kind', 'axis', 'together'] : ['kind', 'axis', 'amount', 'together']);
        oneOf(m, mv, 'axis', AXES, '축');
        if (has(m, 'together') && typeof m.together !== 'boolean') bad(SHAPE, `${mv}together`, `true나 false여야 한다: ${show(m.together)}`);
        if (kind !== 'spin') {
          if (has(m, 'amount')) positive(m, mv, 'amount');
          else if (kind) bad(MISSING, `${mv}amount`, `${kind}에는 얼마나 움직이는지 있어야 한다`);
        }
      }
    }
    if (has(p, 'with')) points(`${at}.with`, text(p, `${at}.`, 'with', false), i);

    // The part against itself: thick is its shortest side and long its longest.
    for (const [k] of DIMS) {
      if (size[k] === undefined) continue;
      if (size.thick !== undefined && over(size.thick, size[k])) bad(SUM, `${at}.size.thick`, `가장 짧은 변인데 ${k} ${size[k]}보다 길다: ${size.thick}`);
      if (size.long !== undefined && over(size[k], size.long)) bad(SUM, `${at}.size.long`, `가장 긴 변인데 ${k} ${size[k]}보다 짧다: ${size.long}`);
    }
    if (size.thick !== undefined && size.long !== undefined && over(size.thick, size.long)) bad(SUM, `${at}.size.thick`, `가장 짧은 변이 가장 긴 변 ${size.long}보다 길다: ${size.thick}`);
    const three = DIMS.map(([k]) => size[k]);
    if (three.every((n) => n !== undefined)) {
      if (size.thick !== undefined && over(Math.min(...three), size.thick)) bad(SUM, `${at}.size.thick`, `가장 짧은 변 ${Math.min(...three)}보다 짧다: ${size.thick}`);
      if (size.long !== undefined && over(size.long, Math.max(...three))) bad(SUM, `${at}.size.long`, `가장 긴 변 ${Math.max(...three)}보다 길다: ${size.long}`);
    }

    // The part against the whole. Every side is at least `thick`, so a whole thinner than that on any axis cannot
    // hold it; `long` may lie along an axis the spec leaves open, so it is wrong only when none is open.
    for (const [k, axis] of DIMS) {
      if (whole[k] === undefined) continue;
      const side = size[k] !== undefined ? k : 'thick';
      for (const s of ['thick', k]) if (size[s] !== undefined && over(size[s], whole[k])) bad(SUM, `${at}.size.${s}`, `물건 전체(${k} ${whole[k]})보다 크다: ${size[s]}`);
      const one = size[side];
      if (rows.includes(axis) && count !== undefined && one !== undefined && !over(one, whole[k]) && over(count * one, whole[k])) {
        bad(SUM, `${at}.count`, `${count}개를 ${axis}로 늘어놓으면 ${side} ${one}씩 물건 전체(${k} ${whole[k]})를 넘는다`);
      }
    }
    if (size.long !== undefined && DIMS.every(([k]) => whole[k] !== undefined) && over(size.long, Math.max(...DIMS.map(([k]) => whole[k])))) {
      bad(SUM, `${at}.size.long`, `물건 전체의 어느 변보다도 길다: ${size.long}`);
    }
  });

  // A part `inside` another that is smaller. The other's size is one piece's, so only one of a kind is a box of that size.
  list.forEach((p, i) => {
    if (!isObj(p) || !Array.isArray(p.place)) return;
    for (const q of p.place as unknown[]) {
      if (!isObj(q) || q.word !== 'inside') continue;
      const host = roles.indexOf(q.of as string);
      if (host < 0 || host === i || (list[host] as Obj).count !== 1) continue;
      for (const [k] of DIMS) {
        const mine = sizes[i][k], its = sizes[host][k];
        if (mine !== undefined && its !== undefined && over(mine, its)) bad(SUM, `parts[${i}].size.${k}`, `안에 든다는 parts[${host}](${k} ${its})보다 크다: ${mine}`);
      }
    }
  });
  // Pieces set beyond one another add up. A middle is beyond the other's far face, so half a piece at least is on top of
  // it. Each word is given the 5% the contract measures it with: what is refused here cannot be made at all.
  const longest = Math.max(0, ...DIMS.map(([k]) => whole[k] ?? 0), ...sizes.flatMap((s) => Object.values(s))), give = longest * 0.05;
  const PAST = [['right', 'left'], ['above', 'below'], ['front', 'back']];
  DIMS.forEach(([k], a) => {
    if (whole[k] === undefined) return;
    const side = sizes.map((s) => s[k] ?? s.thick ?? 0), lo = sizes.map(() => 0), hi = [...side], from = sizes.map(() => -1);
    for (let turn = 0; turn < list.length; turn++) list.forEach((p, i) => {
      if (!isObj(p) || !Array.isArray(p.place)) return;
      for (const q of p.place as unknown[]) {
        const o = isObj(q) ? roles.indexOf(q.of as string) : -1;
        if (o < 0 || o === i) continue;
        const w = (q as Obj).word, both = a === 0 && w === 'sides';
        if ((w === PAST[a][1] || both) && lo[i] + side[i] / 2 - give > lo[o]) { lo[o] = lo[i] + side[i] / 2 - give; from[o] = i; }
        hi[o] = Math.max(hi[o], lo[o] + side[o]);
        if ((w === PAST[a][0] || both) && hi[o] - give + side[i] / 2 > hi[i]) { hi[i] = hi[o] - give + side[i] / 2; if (!both) lo[i] = Math.max(lo[i], hi[o] - give - side[i] / 2); from[i] = o; }
      }
    });
    const worst = hi.indexOf(Math.max(...hi));
    if (from[worst] < 0 || !over(hi[worst], whole[k])) return;
    const at = [worst, from[worst]].find((i) => sizes[i][k] !== undefined || sizes[i].thick !== undefined);
    if (at !== undefined) bad(SUM, `parts[${at}].size.${sizes[at][k] !== undefined ? k : 'thick'}`, `parts[${worst}]과 parts[${from[worst]}]을 자리대로 놓으면 물건 전체(${k} ${whole[k]})를 넘는다`);
  });
  return done();
}
