// A page on which a person plays five games, three times each, and which gives back the keys they pressed, to be played again
// here (docs/PLAYFEEL-2026-12-22.ko.md §12). One file that asks for nothing outside itself, names no game and no value of ours.
//   node bench/people.ts page OUT.html            make the page
//   node bench/people.ts read ANSWER.txt          play the keys again, headless: is every hash the one the page had?
//   node bench/people.ts hands                    where the automatic hands lose, written down before anyone answers
//   node bench/people.ts compare ANSWER.txt       does one of them lose where this person does?
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { build } from '../src/build.ts';
import { loadMods } from '../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { PARTS, feel } from '../src/feel.ts';
import { open } from './feel.ts';
import { shaken } from './feelspot.ts';

/** What a person is told of each: what to do, what ends it, the keys. In the order they are played. */
export const GAMES: { file: string; say: string; keys: string; /** what the round button of the touch controls presses; none: not shown */ act?: string; /** its parts are of the time, not of the way: it has no way to go */ timed?: boolean }[] = [
  { file: 'proof/lite/game/level3.kiln', say: '보석을 모두 모으면 문이 열립니다. 문으로 나가세요. 빨간 것에 닿으면 끝납니다. 주황 상자는 밀립니다.', keys: '방향키 (휴대폰은 화면의 화살표)' },
  { file: 'proof/standard/game/level1.kiln', say: '보석 넷을 모으면 출구가 열립니다. 발판에서 떨어지지 마세요.', keys: '방향키로 걷고 Z나 스페이스로 뜁니다 (휴대폰은 화살표와 A)', act: 'a' },
  { file: 'proof/demos/dodge/play.kiln', say: '20초 동안 아무것에도 닿지 말고 버티세요.', keys: '방향키 (휴대폰은 화면의 화살표)', timed: true },
  { file: 'proof/demos/platformer/level2.kiln', say: '동전을 모두 모으면 문이 열립니다. 끝에 있는 F로 가세요. 적과 가시는 피하세요.', keys: '좌우로 걷고 위로 뜁니다. 공중에서 한 번 더 뛸 수 있습니다 (휴대폰은 화살표로 걷고 A로 뜁니다)', act: 'up' },
  { file: 'proof/compare/runs-2026-12-03/H3-norecipes-2/game/level3.kiln', say: '공을 굴려 골까지 가세요. 떨어지지 마세요.', keys: '방향키 (휴대폰은 화면의 화살표)' },
];
export const PLAYS = 3, SECONDS = 35;
export interface Heard { g: number; n: number; t: number; h: string; end: string; keys: string }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), BASE = 'https://kiln.invalid/';
const TYPES: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', json: 'application/json' };

/** A built game as names and contents, with every import a full address: in a page made of blobs none is near another. */
function packed(file: string): { files: Record<string, [type: string, text: string, bytes: 0 | 1]>; html: string; imports: Record<string, string>; scene: string } {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-people-')), files: ReturnType<typeof packed>['files'] = {};
  try {
    build(join(ROOT, file), dir);
    const walk = (at: string): string[] => readdirSync(join(dir, at)).flatMap((f) => (statSync(join(dir, at, f)).isDirectory() ? walk(posix.join(at, f)) : [posix.join(at, f)]));
    const own = (from: string, to: string): string => (to.startsWith('.') ? new URL(to, BASE + from).href : to);
    for (const f of walk('')) {
      const ext = f.slice(f.lastIndexOf('.') + 1);
      if (/LICENSE$|^index\.html$|manifest\.json$|\.input$/.test(f)) continue;
      const bytes = readFileSync(join(dir, f)), text = !/^(png|jpe?g|webp|gif|glb|bin|wav|mp3|ogg|ttf|otf|woff2?|wasm)$/.test(ext);
      let s = bytes.toString(text ? 'utf8' : 'base64');
      if (/^m?js$/.test(ext)) {
        s = s.replace(/(\bfrom\s*|\bimport\s*|\bimport\(\s*)(['"])([^'"`\n]+)\2/g, (all, a, q, to) => (to.startsWith('.') ? `${a}${q}${own(f, to)}${q}` : all)).replaceAll('import.meta.url', JSON.stringify(BASE + f));
        // It has no address of its own, and what it opens when a scene ends is for the page around it to say.
        if (f === 'engine/web/player.js' && (!s.includes('location.search=') || !s.includes('location.href'))) throw new Error('the player reads its address another way than this knows');
        s = s.replaceAll('location.href', JSON.stringify(BASE)).replaceAll('location.search=', 'window.kilnNext=');
      }
      files[f] = [TYPES[ext] ?? 'text/plain', s, text ? 0 : 1];
    }
    const html = readFileSync(join(dir, 'index.html'), 'utf8'), map = /<script type="importmap">(.*?)<\/script>/s.exec(html), imports = map ? JSON.parse(map[1]).imports as Record<string, string> : {};
    for (const k in imports) imports[k] = new URL(imports[k], BASE).href;
    return { files, html: html.replace(/<script type="importmap">.*?<\/script>/s, '').replace(/<script type="module"[^>]*><\/script>/, '<!--player-->'), imports, scene: posix.basename(file) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function page(): string {
  // What several games have alike is kept once.
  const store: [string, string, 0 | 1][] = [], known = new Map<string, number>();
  const games = GAMES.map((g) => {
    const p = packed(g.file), names: Record<string, number> = {};
    for (const [f, x] of Object.entries(p.files)) { const k = x.join('\0'); if (!known.has(k)) { known.set(k, store.length); store.push(x); } names[f] = known.get(k)!; }
    return { names, html: p.html, imports: p.imports, scene: p.scene, say: g.say, keys: g.keys, act: g.act };
  });
  // `</script` in a text would end the page's own script.
  const data = JSON.stringify({ base: BASE, plays: PLAYS, seconds: SECONDS, store, games }).replace(/</g, '\\u003c');
  return readFileSync(join(ROOT, 'bench/people.html'), 'utf8').replace('/*DATA*/null', () => data);
}

/** The text of the page back into plays. */
export function heard(text: string): Heard[] {
  const m = /K([01])\.([A-Za-z0-9_-]+)\.k/.exec(text.replace(/\s+/g, ''));
  if (!m) throw new Error('not an answer of the page: it begins with K0. or K1. and ends with .k');
  const bytes = Buffer.from(m[2], 'base64url');
  return JSON.parse((m[1] === '1' ? inflateRawSync(bytes) : bytes).toString('utf8'));
}
/** Plays one again, tick by tick; `each` sees the world after every tick. */
export async function again(p: Heard, each?: (w: World) => void): Promise<{ hash: string; world: World }> {
  const file = join(ROOT, GAMES[p.g].file), text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), mods = await loadMods(text, file);
  await loadBackend(physicsOf(text), file, text, async (f) => new Uint8Array(readFileSync(join(dirname(file), f))));
  const w = parseScene(text, file).world, script = parseInput(p.keys);
  w.pre = mods.pre; w.post = mods.post;
  each?.(w);
  while (w.tick < p.t) { step(w, script); each?.(w); }
  const h = hash(w);
  if (w.physics) freeLink(w);
  return { hash: h, world: w };
}

const HANDS_FILE = join(ROOT, 'bench/playtest/FEEL-HANDS-2026-12-22.json');
/** The three parts of each game in which each hand loses the most. Written before a person has played. */
async function hands(): Promise<void> {
  const out: { file: string; ahead: number[]; shaken: number[] }[] = [];
  for (const g of GAMES) {
    const s = (await open(join(ROOT, g.file))).scene!, f = feel(s, 40, 1), a = Array<number>(PARTS).fill(0), total = s.way!.at.length - 2;
    for (const p of f.all) if (p.hand !== 'exact') for (const i of new Set(p.lost.map((l) => partAt(g.timed ? l.tick - s.start : l.point, g.timed ? s.way!.ticks : total)))) a[i]++;
    out.push({ file: g.file, ahead: top(a), shaken: top(shaken(s)) });
    console.log(JSON.stringify({ ...out.at(-1), lost: a }));
  }
  writeFileSync(HANDS_FILE, `${JSON.stringify(out, null, 1)}\n`);
}
const partAt = (x: number, total: number): number => Math.max(0, Math.min(PARTS - 1, Math.floor((x / total) * PARTS)));
/** The three largest, the earlier first among equals; none where nothing was lost. */
const top = (x: number[]): number[] => x.map((v, i) => [v, i]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 3).map(([, i]) => i);

/** Where the person lost first in each play, held against the hands, by the rule of §12. */
async function compare(plays: Heard[]): Promise<void> {
  const own = JSON.parse(readFileSync(HANDS_FILE, 'utf8')) as { ahead: number[]; shaken: number[] }[], spots = new Map<string, [g: number, part: number]>(), been = GAMES.map(() => 0);
  let odd = 0;
  for (const p of plays) {
    const g = GAMES[p.g], s = (await open(join(ROOT, g.file))).scene!, at = s.way!.at, total = at.length - 2;
    let last: number[] | undefined, far = 0, lost = -1, heardN = 0, now = 0;
    const r = await again(p, (w) => {
      const id = w.ids.get(s.hero), q = id === undefined ? undefined : w.get(id, 'pos'), b = id === undefined ? undefined : w.get(id, 'box'), c = q && [(q.x as number) + ((b?.w as number) ?? 0) / 2, (q.y as number) + ((b?.h as number) ?? 0) / 2, (q.z as number) + ((b?.d as number) ?? 0) / 2];
      const d = (h: number[], j: number): number => Math.sqrt(h.reduce((a, v, k) => a + (v - at[j][k]) ** 2, 0)) / 65536, load = w.events.slice(heardN).find((e) => e.name === 'load' && e.a);
      heardN = w.events.length;
      const jump = last && c ? Math.sqrt(last.reduce((a, v, k) => a + (v - c[k]) ** 2, 0)) / 65536 : 0;
      if (lost < 0 && ((load && load.a !== s.way!.load) || (last && !c && !load) || jump > 1.5)) lost = now;
      if (c && lost < 0) {
        // The point of the way next to it; where the way comes by twice, the one next to how far it has come.
        let to = 0, near = Infinity;
        for (let j = 0; j < at.length; j++) { const x = d(c, j) + Math.abs(j - far) / 200; if (x < near) { near = x; to = j; } }
        far = Math.max(far, to);
        now = partAt(g.timed ? w.tick - s.start : to, g.timed ? s.way!.ticks : total);
        been[p.g] = Math.max(been[p.g], now + 1);
      }
      last = c;
    });
    if (r.hash !== p.h) { odd++; console.log(`game ${p.g + 1} play ${p.n}: another hash, not used`); continue; }
    console.log(`game ${p.g + 1} play ${p.n}: ${lost < 0 ? `not lost (${p.end})` : `lost first in part ${lost + 1}`}`);
    if (lost >= 0) spots.set(`${p.g} ${lost}`, [p.g, lost]);
  }
  if (odd > 3) return void console.log('more than three plays end elsewhere: nothing is said');
  const all = [...spots.values()];
  for (const hand of ['ahead', 'shaken'] as const) {
    let odds = [1], hit = 0;
    for (const [g, part] of all) { const mine = own[g][hand], chance = mine.filter((i) => i < been[g]).length / been[g]; if (mine.includes(part)) hit++; odds = [...odds, 0].map((q, i) => q * (1 - chance) + (i ? odds[i - 1] * chance : 0)); }
    const luck = odds.slice(hit).reduce((a, b) => a + b, 0);
    console.log(`${hand}: ${hit} of ${all.length} places, by luck ${luck.toPrecision(2)}: ${all.length < 6 ? 'too few places to say' : luck < 0.025 ? 'loses where this person does' : 'not shown to lose where this person does'}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, file] = process.argv.slice(2);
  if (what === 'page' && file) { const p = page(); writeFileSync(file, p); console.log(`${file} ${(Buffer.byteLength(p) / 1048576).toFixed(1)} MB`); }
  else if (what === 'read' && file) {
    let bad = 0;
    for (const p of heard(readFileSync(file, 'utf8'))) { const r = await again(p), ok = r.hash === p.h; if (!ok) bad++; console.log(`${ok ? 'same' : 'OTHER'} game ${p.g + 1} play ${p.n}: ${p.t} ticks, ${p.end}, ${p.keys.split('\n').filter(Boolean).length} key lines, hash ${p.h}${ok ? '' : ` here ${r.hash}`}`); }
    console.log(bad ? `fail ${bad} plays end elsewhere` : 'ok');
    process.exitCode = +!!bad;
  } else if (what === 'hands') await hands();
  else if (what === 'compare' && file) await compare(heard(readFileSync(file, 'utf8')));
  else { console.log('usage: node bench/people.ts page OUT.html | read ANSWER.txt | hands | compare ANSWER.txt'); process.exitCode = 2; }
}
