// The practice grader for scripts/make3d.ts: the six items of bench/compare3d/CONTRACT.ko.md on a set of specs.
//
//   node bench/compare3d/grade.ts                        practice.json, its p1 (things that stand still)
//   node bench/compare3d/grade.ts SET.json ...           other sets of the same form (`want` may be left out)
//     --only ID        one spec          --part object   items 1 to 4 only, before there is a scene
//     --json           the results as JSON
//
// Each spec is made by the command in an empty folder with only PATH and HOME set, the folder is moved, and
// what is in it is measured. It is asked three times: as it is, with other numbers and colours (`alt`), and
// under another name (`other`, told apart and not counted). An item is ok when the first two are.
// Item 2 needs the validator: npm ci --prefix tools/gltf-validator.
//
// Not measured here: that no network is used, the state hash on three OSes (item 6 is two runs on this one),
// and the movement of a thing that moves (its item 5 fails, since not measured is not passed).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../../scripts/forge.ts';
import { gaps, judge, measure, wantOf, type Box, type Measured, type V3, type Want } from '../../scripts/make3d/measure.ts';
import type { Spec } from '../../scripts/make3d/spec.ts';
import { command } from '../../src/commands.ts';
import { toNum } from '../../src/fx.ts';
import { loadMods } from '../../src/load.ts';
import { loadBackend, physicsOf } from '../../src/physics.ts';
import { read, run, type RunResult } from '../../src/run.ts';
import type { World } from '../../src/world.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MAKE_S = 120, SOLVE_S = 60, MOST_TICKS = 1800, OFF = 0.05, GAP = 0.02;

/** Why each item failed; an item with no reasons is ok. Items not asked for are not there. */
export type Items = Partial<Record<1 | 2 | 3 | 4 | 5 | 6, string[]>>;
export interface Made { code: number | null; out: string; late: boolean }
export interface Word { id: string; spec: Spec; want?: Want[]; alt?: Spec; other?: string }
export interface Bad { id: string; spec: unknown; fields: string[] }
export type Part = 'object' | 'all';

const message = (e: unknown): string => String((e as Error)?.message ?? e).split('\n')[0];
const warnings = (text: string): string[] => text.split('\n').filter((l) => /^[WE] /.test(l));
const off = (got: number, want: number): boolean => Math.abs(got - want) > OFF * want + 1e-6;
const show = (v: number[]): string => v.map((n) => Number(n.toPrecision(4))).join('×');

/** Grade a folder the command left: items 1 to 4, and 5 and 6 when `part` is all. `made` is how the command ended. */
export async function gradeFolder(dir: string, want: Want[], part: Part = 'all', made: Made = { code: 0, out: '', late: false }): Promise<Items> {
  const items: Items = { 1: [], 2: [], 3: [], 4: [], ...(part === 'all' ? { 5: [], 6: [] } : {}) };
  const say = (n: keyof Items, why: string): void => { items[n]?.push(why); };
  if (made.late) say(1, `${MAKE_S}초 안에 끝나지 않았다`);
  else if (made.code !== 0) say(1, `종료 코드 ${made.code}: ${made.out.trim().split('\n').slice(-3).join(' / ').slice(0, 300)}`);

  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.glb$/i.test(f)).sort();
  const object = join(dir, 'object.glb'), scene = join(dir, 'scene.kiln');
  let m: Measured | undefined;
  if (!existsSync(object)) say(1, 'object.glb가 없다');
  else try { m = measure(new Uint8Array(readFileSync(object))); } catch (e) { say(1, `object.glb: ${message(e)}`); }

  // 2. The Khronos glTF-Validator on every GLB.
  if (!files.length) say(2, 'GLB가 없다');
  for (const f of files) {
    const v = await validate(new Uint8Array(readFileSync(join(dir, f)))).catch((e) => message(e));
    if (v === undefined) { say(2, '못 잼: glTF-Validator가 없다(npm ci --prefix tools/gltf-validator)'); break; }
    if (typeof v === 'string') say(2, `${f}: ${v}`);
    else if (v.errors || v.warnings) say(2, `${f}: 오류 ${v.errors}, 경고 ${v.warnings} (${v.messages[0] ?? ''})`);
  }

  // 3. kiln check on the scene and every GLB. K375 (pieces) is left to the gaps, K377-K379 to item 2.
  if (!files.length) say(3, 'GLB가 없다');
  if (part === 'all' && !existsSync(scene)) say(3, 'scene.kiln이 없다');
  for (const f of [...(part === 'all' && existsSync(scene) ? ['scene.kiln'] : []), ...files]) {
    const r = await command('check', { file: join(dir, f) }).catch((e) => ({ text: `E ${message(e)}`, code: 2 }));
    const left = warnings(r.text).filter((l) => !(f === 'scene.kiln' ? /^W K375 / : /^[WE] K37[5789] /).test(l));
    for (const l of left) say(3, `${f}: ${l}`);
    if (r.code !== 0 && !warnings(r.text).length) say(3, `${f}: check가 ${r.code}로 끝났다`);
  }
  if (m) { const g = gaps(m); if (g > GAP + 1e-9) say(3, `object.glb의 조각이 떨어져 있다: 틈이 가장 긴 변의 ${(g * 100).toFixed(1)}%`); }

  // 4. The spec against the triangles.
  if (!m) say(4, '잴 object.glb가 없다');
  else for (const v of judge(m, want)) if (!v.ok) say(4, `${JSON.stringify(v.want)} 잰 값: ${v.got}`);

  if (part === 'all') {
    if (!m) { say(5, '견줄 object.glb가 없다'); say(6, '견줄 object.glb가 없다'); }
    else if (!existsSync(scene)) { say(5, 'scene.kiln이 없다'); say(6, 'scene.kiln이 없다'); }
    else await gradeScene(dir, m, want, say).catch((e) => { say(5, message(e)); say(6, message(e)); });
  }
  return items;
}

/** Item 5, everything under "scene.kiln" in the contract, and item 6 with the answer solve found. */
async function gradeScene(dir: string, m: Measured, want: Want[], say: (n: 5 | 6, why: string) => void): Promise<void> {
  const file = join(dir, 'scene.kiln'), text = readFileSync(file, 'utf8');
  await loadBackend(physicsOf(text), file, text);
  const mods = await loadMods(text, file);
  const { world: w, checks } = read(text, file);
  const boxOf = (world: World, id: number): Box | undefined => {
    const p = world.get(id, 'pos'), b = world.get(id, 'box');
    if (!p || !b) return undefined;
    const lo = [p.x, p.y, p.z].map((n) => toNum(n as number)) as V3, size = [b.w, b.h, b.d].map((n) => toNum(n as number));
    return { lo, hi: lo.map((l, a) => l + size[a]) as V3 };
  };
  const sizeOf = (b: Box): V3 => b.hi.map((h, a) => h - b.lo[a]) as V3;
  const midX = (b: Box): number => (b.lo[0] + b.hi[0]) / 2;

  // The things called object…: what is drawn is the object, at its own size and not turned.
  const drawn: Box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }, colors: Record<string, number> = {};
  let shown = 0;
  for (const [name, id] of w.ids) {
    if (!name.startsWith('object')) continue;
    const b = boxOf(w, id), sprite = w.get(id, 'sprite');
    if (!b) { say(5, `${name}에 pos와 box가 없다`); continue; }
    for (let at: number | undefined = id, n = 0; at !== undefined && n < 50; n++) {
      const rot = w.get(at, 'rot'), q = w.get(at, 'quat');
      if ((rot && toNum(rot.angle as number) % 360 !== 0) || (q && [q.x, q.y, q.z].some((v) => Math.abs(toNum(v as number)) > 1e-4))) say(5, `${name}이 처음부터 돌아가 있다`);
      const up = w.get(at, 'parent')?.to as string | undefined;
      at = up === undefined ? undefined : w.ids.get(up);
    }
    if (!sprite) continue; // it only stands in the way
    const mesh = String(sprite.mesh ?? ''), path = resolve(dir, mesh);
    if (!/\.glb$/i.test(mesh) || relative(dir, path).startsWith('..') || !existsSync(path)) { say(5, `${name}이 폴더 안의 GLB를 그리지 않는다(mesh=${mesh})`); continue; }
    let g: Measured;
    try { g = measure(new Uint8Array(readFileSync(path))); } catch (e) { say(5, `${name}의 ${mesh}: ${message(e)}`); continue; }
    if (sizeOf(b).some((s, a) => off(s, g.size[a]))) say(5, `${name}의 상자 ${show(sizeOf(b))}가 ${mesh}의 크기 ${show(g.size)}와 다르다`);
    for (let a = 0; a < 3; a++) { drawn.lo[a] = Math.min(drawn.lo[a], b.lo[a]); drawn.hi[a] = Math.max(drawn.hi[a], b.hi[a]); }
    for (const p of g.pieces) colors[p.color] = (colors[p.color] ?? 0) + 1;
    shown++;
  }
  if (!shown) say(5, 'GLB를 그리는 object… 엔티티가 없다');
  else {
    if (sizeOf(drawn).some((s, a) => off(s, m.size[a]))) say(5, `object…를 모은 크기 ${show(sizeOf(drawn))}가 object.glb의 ${show(m.size)}와 다르다`);
    const whole: Record<string, number> = {};
    for (const p of m.pieces) whole[p.color] = (whole[p.color] ?? 0) + 1;
    for (const c of new Set([...Object.keys(whole), ...Object.keys(colors)])) if (whole[c] !== colors[c]) say(5, `object…를 모은 ${c} 조각이 ${colors[c] ?? 0}개, object.glb는 ${whole[c] ?? 0}개`);
  }

  // The player and the goal, on the two sides of it.
  const player = w.ids.get('player'), goal = w.ids.get('goal');
  const body = player === undefined ? undefined : boxOf(w, player), end = goal === undefined ? undefined : boxOf(w, goal);
  if (!body || !w.has(player!, 'ctrl')) say(5, 'pos, box, ctrl이 있는 player가 없다');
  if (!end) say(5, 'pos, box가 있는 goal이 없다');
  if (shown && body && body.hi[0] > drawn.lo[0] + 1e-4) say(5, `player가 물건의 왼쪽에서 시작하지 않는다(오른쪽 끝 ${body.hi[0]}, 물건은 ${drawn.lo[0]}부터)`);
  if (shown && end && midX(end) <= midX(drawn)) say(5, `goal(가운데 ${midX(end)})이 물건 가운데(${midX(drawn)})보다 오른쪽이 아니다`);

  const reach = checks.find((c) => c.kind === 'reach' && c.a === 'player' && c.b === 'goal' && c.by <= MOST_TICKS);
  if (!reach) say(5, `expect reach player goal by N(N ≤ ${MOST_TICKS}) 줄이 없다`);
  const play = (input: string, each?: (w: World) => void, ticks?: number): RunResult => run(text, { input, file, mods, each, ticks });
  // With no key held for as long as any run may last.
  if (reach && play('', undefined, MOST_TICKS).expects.find((e) => e.line === reach.line)?.ok) say(5, '아무 키도 누르지 않아도 goal에 닿는다');

  // `right` alone, with the object in the way and with it let through: the way walked must differ by a body's width.
  if (body) {
    const walk = (through: boolean): number[] => {
      const xs: number[] = [];
      play('0 right down\n', (now) => {
        if (through) for (const [name, id] of now.ids) if (name.startsWith('object')) for (const c of ['solid', 'rigid', 'tiles']) now.drop(id, c);
        const id = now.ids.get('player'), p = id === undefined ? undefined : now.get(id, 'pos');
        if (p) xs.push(toNum(p.x as number));
      }, MOST_TICKS);
      return xs;
    };
    const met = walk(false), free = walk(true);
    const behind = Math.max(0, ...met.slice(0, free.length).map((x, i) => free[i] - x));
    if (behind < sizeOf(body)[0]) say(5, `right만 누를 때 물건이 막지 않는다(막지 않는 물건일 때와 ${behind.toFixed(2)}m 차이)`);
  }
  if (want.some((q) => q.k === 'move')) say(5, '못 잼: 움직이는 부분은 이 채점기가 아직 재지 않는다');

  // solve, and its answer played twice.
  const work = mkdtempSync(join(tmpdir(), 'kiln-grade-solve-'));
  try {
    const out = join(work, 'answer.input'), t0 = performance.now();
    const solved = await command('solve', { file, out, budget: SOLVE_S });
    const took = (performance.now() - t0) / 1000;
    if (solved.code !== 0 || took > SOLVE_S + 5) {
      say(5, `solve가 ${SOLVE_S}초 안에 풀지 못했다: ${solved.text.trim().split('\n').at(-1)}`);
      say(6, '못 잼: solve가 찾은 입력이 없다');
      return;
    }
    const answer = readFileSync(out, 'utf8'), a = play(answer), b = play(answer);
    if (!a.ok) say(5, `solve의 답을 돌리면 맞지 않는다: ${a.expects.filter((e) => !e.ok).map((e) => e.text).join('; ')}`);
    if (a.hash !== b.hash) say(6, `같은 입력을 두 번 돌린 해시가 다르다: ${a.hash} ${b.hash}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** What is wrong with the answer to a spec that is itself wrong; nothing when it was refused as it should be. */
export function gradeBad(dir: string, fields: string[], made: Made): string[] {
  const why: string[] = [];
  if (made.late) why.push(`${MAKE_S}초 안에 끝나지 않았다`);
  else if (made.code === 0) why.push('종료 코드가 0이다');
  if (existsSync(join(dir, 'object.glb'))) why.push('object.glb를 만들었다');
  const told = made.out.split('\n').flatMap((l) => { const e = /^E (\S+) \S/.exec(l); return e ? [e[1]] : []; });
  // The first line is the one a reader fixes first.
  if (!told.length) why.push('`E 칸 까닭` 줄이 없다');
  else if (!fields.includes(told[0])) why.push(`첫 E 줄의 칸이 ${told[0]}이다(맞는 칸: ${fields.join(', ')})`);
  return why;
}

/** Run the command on a spec in an empty folder, move the folder, and hand it to `then`. */
export async function made<T>(spec: unknown, then: (dir: string, made: Made) => T | Promise<T>): Promise<T> {
  const work = mkdtempSync(join(tmpdir(), 'kiln-grade-'));
  try {
    const file = join(work, 'spec.json'), out = join(work, 'out'), moved = join(work, 'moved', 'here');
    writeFileSync(file, JSON.stringify(spec));
    mkdirSync(out); mkdirSync(join(work, 'moved'));
    const r = spawnSync(process.execPath, ['scripts/make3d.ts', file, '--out', out], {
      cwd: ROOT, encoding: 'utf8', timeout: MAKE_S * 1000, killSignal: 'SIGKILL', maxBuffer: 1 << 26,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? work },
    });
    if (existsSync(out)) renameSync(out, moved); else mkdirSync(moved);
    return await then(moved, { code: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}`, late: (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface Result { id: string; items?: Record<string, boolean>; why: string[]; other?: Record<string, boolean>; otherWhy?: string[]; ok: boolean }

/** One spec, asked as it is, with other numbers and colours, and under another name. */
export async function gradeWord(w: Word, part: Part = 'all'): Promise<Result> {
  const one = (spec: Spec, want: Want[]): Promise<Items> => made(spec, (dir, how) => gradeFolder(dir, want, part, how));
  const asked: [string, Items][] = [['', await one(w.spec, w.want ?? wantOf(w.spec))]];
  if (w.alt) asked.push(['alt ', await one(w.alt, wantOf(w.alt))]);
  const other = w.other === undefined ? undefined : await one({ ...w.spec, name: w.other }, w.want ?? wantOf(w.spec));
  const keys = Object.keys(asked[0][1]) as unknown as (keyof Items)[];
  const flat = (label: string, i: Items): string[] => keys.flatMap((k) => i[k]!.map((why) => `${label}${k}: ${why}`));
  const items = Object.fromEntries(keys.map((k) => [k, asked.every(([, i]) => !i[k]!.length)]));
  return {
    id: w.id, items, why: asked.flatMap(([label, i]) => flat(label, i)), ok: Object.values(items).every(Boolean),
    ...(other ? { other: Object.fromEntries(keys.map((k) => [k, !other[k]!.length])), otherWhy: flat('other ', other) } : {}),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), sets: string[] = [];
  let only: string | undefined, part: Part = 'all', json = false;
  const fail = (why: string): never => { console.error(why); process.exit(2); };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--only') only = args[++i] ?? fail('--only ID');
    else if (args[i] === '--part') { const p = args[++i]; part = p === 'object' || p === 'all' ? p : fail('--part object|all'); }
    else if (args[i] === '--json') json = true;
    else if (args[i].startsWith('-')) fail(`모르는 옵션 ${args[i]}`);
    else sets.push(args[i]);
  }
  const words: Word[] = [], bads: Bad[] = [];
  for (const f of sets.length ? sets : [join(ROOT, 'bench', 'compare3d', 'practice.json')]) {
    const set = JSON.parse(readFileSync(f, 'utf8')) as { words?: Word[]; bad?: Bad[] };
    // practice.json's p2 moves; it is asked for by name.
    const mine = (x: { id: string }): boolean => (only !== undefined ? x.id === only : sets.length > 0 || x.id.startsWith('p1'));
    words.push(...(set.words ?? []).filter(mine)); bads.push(...(set.bad ?? []).filter(mine));
  }
  if (!words.length && !bads.length) fail('채점할 명세가 없다');
  const mark = (i: Record<string, boolean>): string => Object.values(i).map((ok) => (ok ? 'ok  ' : 'FAIL')).join(' ');
  const results: Result[] = [], log = (l: string): void => { if (!json) console.log(l); };
  if (words.length) log(`${'명세'.padEnd(10)} ${(part === 'all' ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4]).map((n) => `${n}   `).join(' ')}`);
  for (const w of words) {
    const r = await gradeWord(w, part);
    results.push(r);
    log(`${r.id.padEnd(12)} ${mark(r.items!)}${r.other ? `  (이름만 바꿈: ${Object.values(r.other).every(Boolean) ? 'ok' : `FAIL ${Object.entries(r.other).filter(([, ok]) => !ok).map(([k]) => k).join(',')}`})` : ''}`);
    for (const l of [...r.why, ...(r.otherWhy ?? [])]) log(`    ${l}`);
  }
  for (const b of bads) {
    const why = await made(b.spec, (dir, how) => gradeBad(dir, b.fields, how));
    results.push({ id: b.id, why, ok: !why.length });
    log(`${b.id.padEnd(12)} 틀린 명세 ${why.length ? 'FAIL' : 'ok'}`);
    for (const l of why) log(`    ${l}`);
  }
  const good = results.filter((r) => r.items), refused = results.filter((r) => !r.items);
  const cells = good.flatMap((r) => Object.values(r.items!));
  if (json) console.log(JSON.stringify(results, null, 1));
  log(`합계 명세 ${good.filter((r) => r.ok).length}/${good.length}, 항목 ${cells.filter(Boolean).length}/${cells.length}, 틀린 명세 ${refused.filter((r) => r.ok).length}/${refused.length}${part === 'all' ? ' (6번은 이 컴퓨터에서 두 번만: 세 OS는 못 잼)' : ''}`);
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
}
