// The spec make3d reads (bench/compare3d/CONTRACT.ko.md): its types, and every field that is wrong,
// said as `E field why`.

export type Axis = 'x' | 'y' | 'z';
export const AXES: Axis[] = ['x', 'y', 'z'];
export const DIMS = ['width', 'height', 'depth'] as const;
export const COLORS = ['black', 'white', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'] as const;
export type Color = (typeof COLORS)[number];
export const BY_PART = ['above', 'below', 'left', 'right', 'back', 'front', 'sides', 'inside', 'corners'] as const;

export interface Place { word: string; of?: string; along?: Axis; about?: Axis }
export interface Move { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean }
export interface PartSize { width?: number; height?: number; depth?: number; thick?: number; long?: number }
export interface Part { role: string; count: number; color: Color; size?: PartSize; place?: Place[]; move?: Move; with?: string }
export interface Spec { name: string; size: { width?: number; height?: number; depth?: number }; parts: Part[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: readonly string[]): string => v.join(', ');

/** Every wrong field of a spec, as `E field why`; none when it can be built (as far as reading it tells). */
export function faults(s: unknown): string[] {
  const out: string[] = [];
  const e = (at: string, why: string): void => { out.push(`E ${at} ${why}`); };
  const known = (o: Record<string, unknown>, at: string, keys: readonly string[]): void => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) e(at ? `${at}.${k}` : k, `모르는 칸 (쓸 수 있는 칸: ${list(keys)})`);
  };
  const length = (v: unknown, at: string): number | undefined => {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    e(at, typeof v === 'number' ? '0보다 커야 한다' : '수(m)여야 한다');
    return undefined;
  };
  if (!isObject(s)) { e('(명세)', '{ "name", "size", "parts" } 꼴의 객체여야 한다'); return out; }
  known(s, '', ['name', 'size', 'parts']);
  if (typeof s.name !== 'string' || !s.name.trim()) e('name', '물건 이름(글)이 있어야 한다');
  const whole: (number | undefined)[] = [undefined, undefined, undefined];
  if (!isObject(s.size)) e('size', '{ "width", "height", "depth" } 가운데 정해진 것을 담은 객체여야 한다');
  else {
    known(s.size, 'size', DIMS);
    DIMS.forEach((d, a) => { if ((s.size as Record<string, unknown>)[d] !== undefined) whole[a] = length((s.size as Record<string, unknown>)[d], `size.${d}`); });
  }
  if (!Array.isArray(s.parts) || !s.parts.length) { e('parts', '부품이 하나 이상 있어야 한다'); return out; }
  const roles = s.parts.map((p) => (isObject(p) && typeof p.role === 'string' ? p.role : undefined));
  const refers = (v: unknown, at: string, own: number): void => {
    if (typeof v !== 'string') e(at, '다른 부품의 role을 적어야 한다');
    else if (!roles.includes(v)) e(at, `'${v}'라는 부품이 없다 (있는 부품: ${roles.filter((r) => r !== undefined && r !== roles[own]).join(', ') || '없음'})`);
    else if (v === roles[own]) e(at, '자기 자신을 가리킨다');
  };
  const axis = (v: unknown, at: string): v is Axis => { if (AXES.includes(v as Axis)) return true; e(at, `축은 ${list(AXES)} 가운데 하나다`); return false; };
  const colors = new Map<string, number>();
  s.parts.forEach((p: unknown, i) => {
    const at = `parts[${i}]`;
    if (!isObject(p)) { e(at, '객체여야 한다'); return; }
    known(p, at, ['role', 'count', 'color', 'size', 'place', 'move', 'with']);
    if (typeof p.role !== 'string' || !p.role.trim()) e(`${at}.role`, '부품 이름(글)이 있어야 한다');
    else if (roles.indexOf(p.role) !== i) e(`${at}.role`, `'${p.role}'는 parts[${roles.indexOf(p.role)}]도 쓴다: role은 하나뿐이어야 한다`);
    const n = Number.isInteger(p.count) && (p.count as number) >= 1 ? (p.count as number) : undefined;
    if (n === undefined) e(`${at}.count`, '1 이상의 정수여야 한다');
    if (!COLORS.includes(p.color as Color)) e(`${at}.color`, `색은 ${list(COLORS)} 가운데 하나다`);
    else if (colors.has(p.color as string)) e(`${at}.color`, `parts[${colors.get(p.color as string)}]와 같은 색이다: 부품마다 달라야 한다`);
    else colors.set(p.color as string, i);
    // Each way across, the least one piece takes: what it says, or its thinnest side.
    const own: (number | undefined)[] = [undefined, undefined, undefined], where = ['', '', ''];
    if (p.size !== undefined) {
      if (!isObject(p.size)) e(`${at}.size`, '객체여야 한다');
      else {
        const size = p.size;
        known(size, `${at}.size`, [...DIMS, 'thick', 'long']);
        DIMS.forEach((d, a) => {
          if (size[d] === undefined) return;
          own[a] = length(size[d], `${at}.size.${d}`); where[a] = `${at}.size.${d}`;
          if (own[a] !== undefined && whole[a] !== undefined && own[a]! > whole[a]! * (1 + 1e-9)) e(`${at}.size.${d}`, `물건 전체(${whole[a]})보다 크다`);
        });
        const thick = size.thick === undefined ? undefined : length(size.thick, `${at}.size.thick`);
        const long = size.long === undefined ? undefined : length(size.long, `${at}.size.long`);
        const across = Math.min(...whole.map((v) => v ?? Infinity));
        if (thick !== undefined && thick > across * (1 + 1e-9)) e(`${at}.size.thick`, `물건 전체(${across})보다 두껍다`);
        if (long !== undefined && whole.every((v) => v !== undefined) && long > Math.max(...(whole as number[])) * (1 + 1e-9)) e(`${at}.size.long`, '물건 전체보다 길다');
        if (thick !== undefined && long !== undefined && thick > long) e(`${at}.size.thick`, '가장 짧은 변이 가장 긴 변(long)보다 길다');
        DIMS.forEach((d, a) => {
          if (own[a] === undefined) return;
          if (thick !== undefined && own[a]! < thick) e(`${at}.size.${d}`, `가장 짧은 변(thick ${thick})보다 짧다`);
          if (long !== undefined && own[a]! > long) e(`${at}.size.${d}`, `가장 긴 변(long ${long})보다 길다`);
        });
        if (thick !== undefined) for (let a = 0; a < 3; a++) if (own[a] === undefined) { own[a] = thick; where[a] = `${at}.size.thick`; }
      }
    }
    if (p.place !== undefined) {
      if (!Array.isArray(p.place)) e(`${at}.place`, '목록이어야 한다');
      else p.place.forEach((q: unknown, k) => {
        const pa = `${at}.place[${k}]`;
        if (!isObject(q)) { e(pa, '객체여야 한다'); return; }
        if (q.word === 'row' || q.word === 'ring') {
          const key = q.word === 'row' ? 'along' : 'about';
          known(q, pa, ['word', key]);
          if (axis(q[key], `${pa}.${key}`) && q.word === 'row' && n !== undefined) {
            const a = AXES.indexOf(q[key] as Axis);
            if (own[a] !== undefined && whole[a] !== undefined && own[a]! <= whole[a]! * (1 + 1e-9) && own[a]! * n > whole[a]! * (1 + 1e-9)) e(where[a], `${n}개를 ${AXES[a]}로 늘어놓으면 ${+(own[a]! * n).toFixed(4)}로 물건 전체(${whole[a]})를 넘는다`);
          }
        } else if (BY_PART.includes(q.word as never)) {
          known(q, pa, ['word', 'of']);
          refers(q.of, `${pa}.of`, i);
          if (q.word === 'corners' && n !== undefined && n < 4) e(`${at}.count`, `네 귀퉁이(corners)에는 4개 이상이 있어야 한다`);
          if (q.word === 'sides' && n !== undefined && n % 2) e(`${at}.count`, `양쪽(sides)에 절반씩 두려면 짝수여야 한다`);
        } else e(`${pa}.word`, `모르는 낱말 (쓸 수 있는 낱말: ${list([...BY_PART, 'row', 'ring'])})`);
      });
    }
    if (p.move !== undefined) {
      const m = p.move, ma = `${at}.move`;
      if (!isObject(m)) e(ma, '객체여야 한다');
      else {
        if (m.kind !== 'turn' && m.kind !== 'slide' && m.kind !== 'spin') { known(m, ma, ['kind', 'axis', 'amount', 'together']); e(`${ma}.kind`, '모르는 움직임 (turn, slide, spin 가운데 하나다)'); }
        else {
          known(m, ma, m.kind === 'spin' ? ['kind', 'axis', 'together'] : ['kind', 'axis', 'amount', 'together']);
          if (m.kind !== 'spin') {
            if (typeof m.amount !== 'number' || !Number.isFinite(m.amount)) e(`${ma}.amount`, m.kind === 'turn' ? '몇 도 도는지 적어야 한다' : '몇 m 가는지 적어야 한다');
            else if (m.amount <= 0) e(`${ma}.amount`, '0보다 커야 한다');
          }
        }
        axis(m.axis, `${ma}.axis`);
        if (m.together !== undefined && typeof m.together !== 'boolean') e(`${ma}.together`, 'true나 false여야 한다');
      }
    }
    if (p.with !== undefined) refers(p.with, `${at}.with`, i);
  });
  return out;
}
