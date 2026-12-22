// What can be counted on a game's screens without a picture and without a model, said with a line and what to write there.
// `done` tells one of them at a time and stops for none: these are facts, and whether a screen looks right is for eyes
// (docs/FIRST-SCREEN-2026-12-22.ko.md: games people made have them too, less often).
//   first   the first screen: how much of it is one colour, and whether anything moves in five seconds
//   quiet   a game in which something happens and no scene has `sound`
//   title   a menu whose every text is the usual size
//   cut     a text wider than a phone held upright
//   over    a text written over another
import { basename } from 'node:path';
import { ONE } from './fx.ts';
import { loadMods } from './load.ts';
import { loadBackend, physicsOf } from './physics.ts';
import { run } from './run.ts';
import { parseScene } from './scene.ts';
import { at as over, boundsOf, screenOf } from './screen.ts';
import type { Screen } from './screen.ts';
import { labelText } from './sim.ts';
import { linesOf } from './ui.ts';
import type { World } from './world.ts';

export interface LookNote { file: string; line: number; kind: 'first' | 'quiet' | 'title' | 'cut' | 'over'; say: string; fix: string }

const VIEW = { width: 960, height: 600 };
/** Units across the shorter side of the view: what a pinned thing's unit is a twelfth of (web/player.ts). */
const ACROSS = 12;
/** A character is this wide, of its size: the player's monospace face. */
const WIDE = 0.6;

interface Text { id: number; name: string; text: string; x: number; y: number; w: number; h: number; size: number; pinned: boolean }
/** The texts on the screen, in pixels of VIEW. Left out: what a grid, a tab or a pause menu places or hides, and rich text. */
function texts(w: World, scale: number, ox: number, oy: number): Text[] {
  const out: Text[] = [], v = (id: number, c: string, f: string): number => ((w.get(id, c)?.[f] as number) ?? 0) / ONE;
  for (const id of w.query('label')) {
    if (['in', 'menu', 'page', 'field', 'rich', 'parent'].some((c) => w.has(id, c))) continue;
    const pin = w.get(id, 'pin'), text = labelText(w, id);
    if (!text.trim() || (!pin && (!scale || !w.has(id, 'pos')))) continue;
    const u = pin ? Math.min(VIEW.width, VIEW.height) / ACROSS : scale, where = String(pin?.where ?? ''), size = Math.max(11, u * (w.has(id, 'font') ? v(id, 'font', 'size') : 0.42)), lines = linesOf(w, id, text);
    const bw = v(id, 'box', 'w') * u, bh = v(id, 'box', 'h') * u, side = (lo: string, hi: string): number => (where.includes(lo) ? 0 : where.includes(hi) ? 1 : 0.5);
    const x = pin ? (VIEW.width - bw) * side('left', 'right') + v(id, 'pin', 'dx') * u : v(id, 'pos', 'x') * scale + ox, y = pin ? (VIEW.height - bh) * side('top', 'bottom') + v(id, 'pin', 'dy') * u : v(id, 'pos', 'y') * scale + oy;
    const tw = Math.max(...lines.map((l) => l.length)) * size * WIDE, th = size * (1 + (lines.length - 1) * 1.43), boxed = w.has(id, 'box');
    // As web/player.ts draws it: in a button's box, above any other box, at its place when pinned alone.
    const inside = w.has(id, 'button') || (boxed && (w.has(id, 'font') || w.has(id, 'wrap')));
    const cx = boxed || !pin ? x + bw / 2 - tw / 2 : where.includes('left') ? x : where.includes('right') ? x - tw : x - tw / 2;
    const cy = inside ? y + bh / 2 - th / 2 : boxed || !pin ? y - 3 - th : where.includes('top') ? y : where.includes('bottom') ? y - th : y - th / 2;
    out.push({ id, name: w.names[id]!, text, x: cx, y: cy, w: tw, h: th, size: size / u, pinned: !!pin });
  }
  return out;
}

const short = (s: string): string => `'${s.length > 32 ? `${s.slice(0, 29)}...` : s}'`;

/** The share of the screen, 0 to 1, that is its commonest colour, read off the display list on a grid; a picture is every colour. */
function oneColour(s: Screen): number {
  const n = new Map<string, number>(), W = 64, H = 40;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const it = over(s, ((i + 0.5) * s.width) / W, ((j + 0.5) * s.height) / H), c = it?.kind === 'image' ? `picture ${i} ${j}` : it?.color ?? s.background;
    n.set(c, (n.get(c) ?? 0) + 1);
  }
  return Math.max(...n.values()) / (W * H);
}

/**
 * The first screen of a game: the share that is one colour (from half of it on), and whether nothing at all moves in its
 * first five seconds with no key pressed. A scene with `art` has neither. `line`: where the entity to add would go.
 */
export async function firstScreen(file: string, source: string): Promise<LookNote[]> {
  await loadBackend(physicsOf(source), file);
  const mods = await loadMods(source, file), scene = parseScene(source, file), bounds = boundsOf(scene.world), three = scene.world.query('eye').length > 0;
  if (scene.world.query('art').length && !three) return [];
  const shot = (ticks: number): Screen => screenOf(run(source, { ticks, file, mods }).world, bounds, VIEW), a = shot(2), share = oneColour(a), facts: string[] = [];
  if (share < 0.5 || (three && scene.world.query('sky').length)) return [];
  facts.push(`${Math.round(share * 100)}% of it is one colour`);
  const still = (s: Screen): string => JSON.stringify(s.items.map((i) => [i.id, i.x, i.y, i.w, i.h, i.color, i.text, i.turn, i.alpha]));
  if (!scene.world.query('particles').length && !scene.world.query('anim').length && still(a) === still(shot(Math.round(5 * scene.world.hz)))) facts.push('nothing moves in 5 seconds');
  const line = source.split(/\r?\n/).findIndex((l) => /^entity\s/.test(l)) + 1 || 1;
  return [{ file: basename(file), line, kind: 'first', say: `the first screen: ${facts.join(', ')}`, fix: three ? 'an entity with `sky #87b5e8`' : 'an entity with `art hills` (or forest city cave sea space dusk room: guide art)' }];
}

/** A game no scene of which has a sound of its own, though something in it emits an event. `scenes`: each one's name and text. */
export function quiet(scenes: [file: string, text: string][]): LookNote[] {
  if (scenes.some(([, t]) => /^\s+sound\s/m.test(t))) return [];
  for (const [file, t] of scenes) {
    const rows = t.split(/\r?\n/), i = rows.findIndex((l) => /^\s+(trigger|button)\s/.test(l)), m = i < 0 ? null : /^\s+trigger\s+\S+\s+([\w-]+)|^\s+button\s+([\w-]+)/.exec(rows[i]), name = m?.[1] ?? m?.[2];
    if (name) return [{ file, line: i + 1, kind: 'quiet', say: `'${name}', as every event, is a plain beep, and there is no music`, fix: `an entity in each scene with \`sound ${name}:kit/${m![1] ? 'coin' : 'start'} music=kit/calm\` (no file needed: guide audio)` }];
  }
  return [];
}

/** What there is to say of the texts of one scene. A scene that does not load has nothing said of it: `check` does. */
export async function looksOf(file: string, source: string): Promise<LookNote[]> {
  await loadBackend(physicsOf(source), file);
  const name = basename(file), out: LookNote[] = [], mods = await loadMods(source, file), scene = parseScene(source, file), bounds = boundsOf(scene.world);
  const w = run(source, { ticks: 2, file, mods }).world, screen = screenOf(w, bounds, VIEW), rows = source.split(/\r?\n/);
  const at = (id: number, c: string): number => scene.at.get(`${id} ${c}`) ?? (rows.findIndex((l) => /^(entity|prefab)\s/.test(l)) + 1 || 1);
  const note = (line: number, kind: LookNote['kind'], say: string, fix: string): void => void out.push({ file: name, line, kind, say, fix });

  const all = texts(w, screen.layout?.scale ?? 0, screen.layout?.ox ?? 0, screen.layout?.oy ?? 0);
  // A menu: something to press that opens a scene, and nobody to steer.
  const menu = w.query('button').some((id) => String(w.get(id, 'button')!.action).includes('load:')) && !['ctrl', 'drive', 'car'].some((c) => w.query(c).length);
  const heads = all.filter((t) => t.pinned && !w.has(t.id, 'button'));
  if (menu && !w.query('art').length && heads.length && all.every((t) => t.size < 0.6)) {
    const top = heads.reduce((a, b) => (b.y < a.y ? b : a));
    note(at(top.id, 'label'), 'title', `the title ${short(top.text)} is no bigger than the rest`, `under it: font 1.3`);
  }
  for (const t of all) if (t.pinned && t.w > ACROSS * (VIEW.height / ACROSS)) {
    note(at(t.id, 'label'), 'cut', `${short(t.text)} is about ${Math.ceil(t.w / (VIEW.height / ACROSS))} units wide, and a phone held upright shows ${ACROSS}`, `under it: wrap ${ACROSS - 1} (guide menus), or fewer words`);
  }
  const told = new Set<number>();
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (told.has(b.id) || across < 0.25 * Math.min(a.w, b.w) || down < 0.4 * Math.min(a.h, b.h)) continue;
    told.add(b.id);
    note(at(b.id, 'label'), 'over', `${short(b.text)} is written over ${short(a.text)}`, `move one: another place or offset on its pin line, or an empty label until it is needed`);
  }
  return out;
}

/** What `done` prints: the first note alone, in one line, and how many wait behind it. */
export const tellLooks = (notes: LookNote[]): string | null => {
  const n = notes[0], more = notes.length - 1;
  return n ? `seen, not judged: ${n.file}:${n.line} ${n.say}. To change it: ${n.fix}${more ? ` (${more} more after this one)` : ''}` : null;
};
