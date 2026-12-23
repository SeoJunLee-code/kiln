import type { Diag, Scene } from './scene.ts';
import type { Clip } from './clips.ts';
import { clipsOf } from './clips.ts';
import { paintOf, suggest } from './scene.ts';
import { ONE, fmtFx, parseFx } from './fx.ts';
import { INPUTS, refsOf } from './sim.ts';
import { registry } from './world.ts';
import { lapOf } from './expect.ts';
import './stay.ts';
import './ui.ts';
import { steps } from './widgets.ts';
import { KINDS } from './art.ts';
import { signFaults } from './signcheck.ts';
import { samplesOf } from '../web/audio.ts';
import { SOUNDS, TRACKS } from '../web/synth.ts';
import { padError } from './pad.ts';
import type { Fault } from './assetcheck.ts';

const PLACES = ['pos', 'edge', 'top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];

// A component that does nothing unless these are on the same entity.
const NEEDS: Record<string, string[]> = {
  vel: ['pos'],
  box: ['pos'],
  solid: ['pos', 'box'],
  body: ['pos', 'vel'],
  ctrl: ['vel'],
  pace: ['pos', 'vel'],
  push: ['solid', 'box'],
  trigger: ['pos', 'box'],
  tiles: ['pos'],
  sprite: ['pos', 'box'],
  anim: ['sprite'],
  particles: ['pos'],
  label: ['pos'],
  camera: ['pos'],
  eye: ['pos'],
  rot: ['pos', 'box'],
  quat: ['pos', 'box'],
  rigid: ['pos', 'box'],
  button: ['box'],
  joint: ['rigid'],
  nav: ['pos', 'vel', 'box'],
  impulse: ['rigid'],
  drive: ['rigid'],
  car: ['pos', 'vel', 'box'],
  timer: [],
  when: [],
  force: ['rigid'],
  poly: ['pos', 'box'],
  bounce: ['pos', 'vel', 'box'],
  slider: ['box'],
  field: ['box'],
  wrap: ['label'],
  font: ['label'],
  meter: ['tally', 'box'],
};

/**
 * Mistakes that are not errors: the scene loads and runs, but part of it silently does
 * nothing. Each is a warning with a code, the entity, and what to add.
 * `exists` answers whether a file next to the scene is there; without it, file checks are skipped.
 * `text` is the scene as written, for what parsing does not keep (comments).
 * `faults` answers what is wrong with a file that is there (src/assetcheck.ts).
 */
/** Every event name the scene's own lines can emit. */
function emitted(w: Scene['world']): Set<string> {
  const out = new Set<string>(['load']);
  for (const comp of ['trigger', 'button', 'timer', 'nav', 'slider', 'field', 'tabs', 'list', 'tween', 'rich']) for (const c of w.comps.get(comp)?.values() ?? []) if (c.event) out.add(c.event as string);
  for (const c of w.comps.get('tally')?.values() ?? []) if (c.then) out.add(c.then as string);
  for (const c of w.comps.get('trigger')?.values() ?? []) if (c.exit) out.add(c.exit as string);
  // A joint that may break says so when it does.
  for (const c of w.comps.get('joint')?.values() ?? []) if (c.break) out.add(c.event as string);
  // A race says go, each lap, and its end (car.ts).
  for (const c of w.comps.get('race')?.values() ?? []) for (const e of ['go', 'lap', c.end as string]) out.add(e);
  for (const comp of ['trigger', 'button', 'timer', 'when']) for (const c of w.comps.get(comp)?.values() ?? []) {
    for (const a of (c.action as string).split('+')) if (a.startsWith('emit:')) out.add(a.slice(5));
  }
  return out;
}

/** Where a file named by a scene is not: next to it, or (an http or https address) on another site. */
const REMOTE_HINT = 'save the file next to the scene and name it there';
const remote = (f: string): boolean => /^https?:\/\//i.test(f);
const notHere = (f: string): string => (remote(f) ? 'which is on another site (a built game and kiln desktop do not carry it)' : 'which is not next to the scene');

/** What in a menu (src/ui.ts) is written so that it does nothing, or not what it seems to. */
function menus(w: Scene['world'], id: number, name: string, warn: (code: string, msg: string, hint?: string) => void, exists?: (name: string) => boolean): void {
  const file = w.get(id, 'font')?.file as string;
  if (file && exists && !exists(file)) warn('K365', `font on '${name}' is '${file}', ${notHere(file)}${remote(file) ? '' : ', so its label is in the usual font'}`, remote(file) ? REMOTE_HINT : undefined);
  const cell = w.get(id, 'in'), gr = w.get(id, 'grid'), sl = w.get(id, 'slider');
  if (cell) {
    const g = w.ids.get(cell.grid as string);
    if (g === undefined || !w.has(g, 'grid')) warn('K360', `'${name}' is in '${cell.grid}', which is not an entity with 'grid', so it is not drawn`, suggest(cell.grid as string, w.query('grid').map((i) => w.names[i]!)) ?? `add grid to '${cell.grid}'`);
    else if (g === id) warn('K360', `'${name}' is in itself, so it is not drawn`);
    if (w.has(id, 'pin') || w.has(id, 'pos')) warn('K361', `'${name}' is in grid '${cell.grid}' and has ${w.has(id, 'pin') ? 'pin' : 'pos'}: the grid places it`, `drop ${w.has(id, 'pin') ? 'pin' : 'pos'} from '${name}'`);
  }
  if (gr) {
    if (!w.query('in').some((i) => w.get(i, 'in')!.grid === name)) warn('K362', `grid '${name}' has no cells: no entity has 'in ${name}'`, `add 'in ${name}' to the entities it lays out`);
    if (!cell && !w.has(id, 'pin') && !w.has(id, 'pos')) warn('K310', `'${name}' has 'grid' but no 'pin' or 'pos', so it is nowhere`, `add pin center to '${name}'`);
    if ((gr.cols as number) < 1 || (gr.show as number) < 0) warn('K363', `grid on '${name}' has cols=${gr.cols} show=${gr.show}: cols is at least 1 and show is 0 (all rows) or more`);
  }
  if (sl && ((sl.max as number) <= (sl.min as number) || (sl.by as number) < 0)) warn('K363', `slider on '${name}' has min=${fmtFx(sl.min as number)} max=${fmtFx(sl.max as number)} by=${fmtFx(sl.by as number)}: max must be above min and by 0 or more`);
  // Tabs, lists, tweens and nine-slice images (src/widgets.ts).
  const pg = w.get(id, 'page'), tw = w.get(id, 'tween'), ls = w.get(id, 'list');
  if (pg && !w.has(w.ids.get(pg.tabs as string) ?? -1, 'tabs')) warn('K367', `'${name}' is a page of '${pg.tabs}', which is not an entity with 'tabs', so it is always drawn`, suggest(pg.tabs as string, w.query('tabs').map((i) => w.names[i]!)) ?? `add tabs to '${pg.tabs}'`);
  if (w.has(id, 'tabs') && !w.query('page').some((i) => w.get(i, 'page')!.tabs === name)) warn('K367', `tabs '${name}' has no pages: no entity has 'page ${name}'`, `add 'page ${name} TITLE' to the entities it shows one at a time`);
  // Each line of a chain too (its lines after the first are kept in `more`).
  for (const t of tw ? [tw, ...steps(tw)] : []) {
    const [c, f] = String(t.what).split('.'), v = w.get(id, c);
    if (typeof v?.[f] !== 'number') warn('K366', `tween on '${name}' moves '${t.what}', which is not a number '${name}' has, so it does nothing`, `name a component and its field that '${name}' has, as pos.x`);
  }
  if (ls && !ls.items) warn('K368', `list on '${name}' has no items`, `add items=first|second`);
  if (w.has(id, 'slice') && !w.get(id, 'sprite')?.image) warn('K368', `'${name}' has 'slice' but no sprite image to cut in nine`, `add sprite image=panel.png to '${name}'`);
  if (w.has(id, 'focus')) {
    if (!['button', 'slider', 'field', 'tabs', 'list'].some((c) => w.has(id, c))) warn('K364', `'${name}' has 'focus' but is not a button, slider, field, tabs or list, so keys do nothing with it`, `give focus to a control`);
    else if (w.query('focus')[0] !== id) warn('K364', `'${name}' has 'focus', but '${w.names[w.query('focus')[0]]}' has it already and only one keeps it`, 'put focus on one control');
  }
}

/** The engine's own components (scripts define theirs later, when a scene loads them). */
const ENGINE = new Set(registry.keys());

export function lint(scene: Scene, file: string, exists?: (name: string) => boolean, text = '', faults?: (name: string) => Fault[], scripts = ''): Diag[] {
  const w = scene.world, out: Diag[] = [];
  const warn = (code: string, msg: string, hint?: string): void => void out.push({ code, file, line: 0, msg, hint });
  // A file the scene draws or plays (`by` says who): is it there (K312), and is it whole and not too big. The second is said once a file.
  const read = new Set<string>();
  const uses = (by: string, f: string, hint?: string): void => {
    if (!exists) return;
    if (!exists(f)) return warn('K312', `${by}, ${notHere(f)}`, remote(f) ? REMOTE_HINT : hint);
    if (read.has(f)) return;
    read.add(f);
    for (const d of faults?.(f) ?? []) warn(d.code, `${by}, ${d.msg}`, d.hint);
  };

  // `pass`: a name or #tag that nothing has, in the scene, its prefabs or its scripts.
  const prefabs = [...scene.prefabs ?? []], tagged = new Set([...w.comps.get('tag')?.values() ?? []].map((t) => t.name as string));
  for (const [, lines] of prefabs) for (const { tok } of lines) if (tok[0] === 'tag' && tok[1]) tagged.add(tok[1].replace(/^name=/, ''));
  const passes = (who: string, what: string, ref: string): void => {
    const tag = ref.startsWith('#'), bare = tag ? ref.slice(1) : ref, named = [...w.ids.keys(), ...prefabs.map((p) => p[0])];
    if ((tag ? tagged.has(bare) : named.includes(bare)) || new RegExp(`['"\`]${bare.replace(/[^\w-]/g, '\\$&')}['"\`]`).test(scripts)) return;
    const other = tag ? (named.includes(bare) ? bare : undefined) : tagged.has(bare) ? `#${bare}` : undefined;
    warn('K386', `pass on '${who}' lists '${ref}', but ${tag ? 'no entity has that tag' : 'no entity has that name'}, so it still blocks`,
      other ? `write 'pass ${what.split(',').map((r) => (r === ref ? other : r)).join(',')}'` : suggest(ref, tag ? [...tagged].map((t) => `#${t}`) : named) ?? (tag ? `add 'tag ${bare}' to what it goes through` : 'names and #tags, joined by commas'));
  };
  for (const [p, lines] of prefabs) for (const { tok } of lines) if (tok[0] === 'pass' && tok[1]) {
    const what = tok[1].replace(/^what=/, '');
    for (const ref of refsOf(what)) if (!w.match(ref).length) passes(p, what, ref);
  }
  /** Whether `a` may stop `b`: it is a wall, or a rigid body, and `b` moves. */
  const holds = (a: number, b: number): boolean => {
    const rigid = (i: number): boolean => w.has(i, 'rigid'), moves = rigid(b) || w.has(b, 'push') || (w.has(b, 'vel') && !w.has(b, 'solid'));
    return (w.has(a, 'solid') || w.has(a, 'tiles') || rigid(a)) && moves;
  };

  w.names.forEach((name, id) => {
    if (name == null) return;
    // An entity named as a prefab is not made from it: only `like` (or a tiles spawn) gives it the prefab's components.
    const twin = scene.took?.some((t) => t[0] === id && t[1] === name) ? undefined : scene.prefabs?.get(name);
    if (twin) warn('K343', `'${name}' has the name of prefab '${name}' but is not like it, so it has none of the prefab's components`, `add 'like ${name}' under entity '${name}'`);
    for (const [comp, needs] of Object.entries(NEEDS)) {
      if (!w.has(id, comp)) continue;
      // A pinned entity has its place on the screen instead of pos, and a cell of a grid its place in the grid. A spot is
      // aimed by its turn, box or none.
      const missing = needs.filter((n) => !w.has(id, n) && !(n === 'pos' && (w.has(id, 'pin') || w.has(id, 'in'))) && !(n === 'box' && (comp === 'rot' || comp === 'quat') && (w.get(id, 'light')?.cone as number) > 0));
      // What is missing may be what the writer thought the prefab of the same name gave.
      const like = twin && missing.every((m) => twin.some((l) => l.tok[0] === m || (m === 'pos' && l.tok[0] === 'pin')));
      if (missing.length) warn('K310', `'${name}' has '${comp}' but no ${missing.map((m) => `'${m}'`).join(' or ')}, so it does nothing`, like ? `add 'like ${name}' under entity '${name}': prefab '${name}' has ${missing.join(', ').replace('pos', 'pin')}` : `add ${missing.join(', ')} to '${name}'`);
    }
    const tr = w.get(id, 'trigger');
    if (tr) {
      if (tr.exit && (tr.action as string).split('+').includes('despawn-self')) warn('K388', `trigger on '${name}' has exit=${tr.exit}, but it despawns itself as '${tr.target}' comes in, so it never sees it leave`, 'drop despawn-self or exit');
      const refs = [tr.target as string, ...(tr.action as string).split('+').filter((a) => a.startsWith('despawn:')).map((a) => a.slice(8))];
      for (const ref of refs) {
        if (!w.match(ref).length) warn('K311', `trigger on '${name}' refers to '${ref}', which matches no entity`, ref.startsWith('#') ? 'no entity has that tag' : suggest(ref, w.ids.keys()));
      }
      for (const a of (tr.action as string).split('+')) {
        if (a.startsWith('load:') && exists && !exists(a.slice(5))) warn('K312', `trigger on '${name}' loads '${a.slice(5)}', ${notHere(a.slice(5))}`, remote(a.slice(5)) ? REMOTE_HINT : undefined);
      }
    }
    if (w.has(id, 'rigid') && !w.physics) warn('K316', `'${name}' has 'rigid' but the world has no physics backend, so it does nothing (a 2D scene runs on Box2D and a 3D one on Box3D unasked)`, 'name a backend on the world line: physics=box3d or physics=rapier');
    const player = (w.get(id, 'ctrl')?.player as number | undefined) ?? 1;
    if (player > w.players) warn('K324', `'${name}' is steered by player ${player}, but the world has ${w.players}`, `add players=${player} to the world line`);
    const seat = w.get(id, 'for')?.player as number | undefined;
    if (seat !== undefined && (seat < 1 || seat > w.players)) warn('K324', `'${name}' is for player ${seat}, but the world has ${w.players}`, seat < 1 ? 'players are numbered from 1' : `add players=${seat} to the world line`);
    const nv = w.get(id, 'nav');
    if (nv) {
      if (!w.match(nv.to as string).length) warn('K311', `nav on '${name}' walks to '${nv.to}', which matches no entity`, (nv.to as string).startsWith('#') ? 'no entity has that tag' : suggest(nv.to as string, w.ids.keys()));
      if (nv.plane === 'xy' && w.gy < 0 && w.has(id, 'body')) warn('K323', `nav on '${name}' walks a side view, but gravity pulls up: it plans only for gravity down y`, 'e.g. world gravity=0,20');
    }
    const nl = w.get(id, 'navlink');
    if (nl && !w.ids.has(nl.to as string)) warn('K311', `navlink on '${name}' goes to '${nl.to}', which is no entity`, suggest(nl.to as string, w.ids.keys()));
    if ((w.get(id, 'navcost')?.k as number) < 0) warn('K311', `navcost on '${name}' is below 0, which counts as 0: never entered`, 'e.g. navcost 3 (kept off), navcost 0.5 (kept to), navcost 0 (never entered)');
    if ((nl || w.has(id, 'navcost')) && !w.has(id, 'box')) warn('K311', `'${name}' has ${nl ? 'navlink' : 'navcost'} but no box, so no walker can step into it`, `add box to '${name}'`);
    const jt = w.get(id, 'joint');
    if (jt && jt.to !== 'world') {
      const to = w.ids.get(jt.to as string);
      if (to === undefined) warn('K311', `joint on '${name}' refers to '${jt.to}', which matches no entity`, suggest(jt.to as string, w.ids.keys()) ?? 'name an entity, or world');
      else if (to === id || !w.has(to, 'box') || !['rigid', 'solid', 'vel', 'push'].some((c) => w.has(to, c))) warn('K322', `joint on '${name}' ties it to '${jt.to}', which has no body, so it does nothing`, 'the other end needs pos, box and rigid, solid or vel (or use world)');
    }
    const sp = w.get(id, 'sprite');
    for (const field of ['image', 'mesh']) {
      const f = sp?.[field] as string | undefined;
      if (f) uses(`sprite on '${name}' uses ${field} '${f}'`, f);
    }
    const env = w.get(id, 'sky')?.env as string | undefined;
    if (env) uses(`sky on '${name}' uses env '${env}'`, env, 'make one with node scripts/envmap.ts');
    const ar = w.get(id, 'art');
    if (ar && !Object.hasOwn(KINDS, ar.kind as string)) warn('K384', `art on '${name}' is '${ar.kind}', which is no kind, so it is drawn as hills`, suggest(ar.kind as string, Object.keys(KINDS)) ?? `one of: ${Object.keys(KINDS).join(' ')}`);
    if (ar && w.query('art')[0] !== id) warn('K384', `art on '${name}' does nothing: '${w.names[w.query('art')[0]]}' has the scene's`, 'keep one');
    const pt = w.get(id, 'particles');
    if (pt) {
      const on = pt.on as string;
      const heard = new Set(['load', ...w.query('trigger').flatMap((t) => [w.get(t, 'trigger')!.event as string, w.get(t, 'trigger')!.exit as string]), ...w.query('button').map((t) => w.get(t, 'button')!.event as string)]);
      if ((pt.rate as number) <= 0 && !on) warn('K332', `particles on '${name}' have neither rate= nor on=, so there are none`, 'e.g. particles rate=20, or particles on=coin');
      else if ((pt.life as number) <= 0 || (pt.size as number) <= 0 || (on && (pt.count as number) < 1)) warn('K332', `particles on '${name}' need life, size and count above 0`);
      else if (on && !scene.uses.length && !heard.has(on)) warn('K326', `particles on '${name}' burst on '${on}', which no trigger or button here emits`, suggest(on, heard));
      const im = pt.image as string;
      if (im === 'sprite' && !sp?.image) warn('K332', `particles on '${name}' are drawn as its sprite's image, but '${name}' has no sprite image`, `add image=FILE to the sprite of '${name}', or give particles image=FILE`);
      else if (im && im !== 'sprite' && !/\.(svg|png|jpe?g|webp|gif)$/i.test(im)) warn('K332', `particles on '${name}' have image '${im}', which is not a picture (svg, png, jpg, webp, gif) nor sprite`);
      else if (im && im !== 'sprite') uses(`particles on '${name}' use image '${im}'`, im);
      if ((pt.hit as number) < 0 || (pt.hit as number) > 65536 || (pt.grow as number) < 0) warn('K332', `particles on '${name}' have hit=${fmtFx(pt.hit as number)} grow=${fmtFx(pt.grow as number)}: hit is a share of speed kept, 0 to 1, and grow is not below 0`);
    }
    const an = w.get(id, 'anim');
    if (an && sp) {
      const n = an.frames as number, idle = an.idle as number;
      if (n < 1 || (an.fps as number) < 1 || idle < 0 || idle >= n) warn('K320', `anim on '${name}' has frames=${n} fps=${an.fps} idle=${idle}: frames and fps start at 1, and idle must leave at least one frame for moving`, 'e.g. anim 4 idle=1');
      else if (!sp.image) warn('K321', `'${name}' has 'anim' but its sprite has no image, so there are no frames to show`, `add image=SHEET.png to the sprite of '${name}'`);
      else if (idle && !w.has(id, 'vel')) warn('K322',`anim on '${name}' has idle=${idle} but '${name}' has no 'vel', so it never shows the moving frames`, `add vel to '${name}', or drop idle`);
      if (w.query('eye').length && sp.mesh) warn('K323', `'${name}' has 'anim', but its sprite is a mesh in this 3D scene, and only an image has frames`, 'a model moves by clip (guide 3d)');
      const clips = an.clips ? clipsOf(an.clips as string) : new Map<string, Clip>();
      if (typeof clips !== 'string') {
        for (const [c, clip] of clips) {
          const over = clip.frames.find((f) => f >= n);
          if (over !== undefined) warn('K345', `clip '${c}' of '${name}' shows frame ${over}, but its sheet has ${n} frames (0 to ${n - 1})`, `anim ${over + 1} ..., or a frame under ${n}`);
        }
        if (an.play && !clips.has(an.play as string)) warn('K345', `anim on '${name}' plays '${an.play}', which is not one of its clips`, suggest(an.play as string, clips.keys()) ?? `clips: ${[...clips.keys()].join(', ') || 'none'}`);
      }
    }
    // A clip is shown by an action of the entity's own trigger, button, timer, `when` or clip.
    const own = ['trigger', 'button', 'timer', 'when'].map((c) => String(w.get(id, c)?.action ?? '')).join('+');
    const mine = an?.clips ? clipsOf(an.clips as string) : undefined;
    const clipActs = mine && typeof mine !== 'string' ? [...mine.values()].flatMap((c) => [c.end, ...c.acts]).join('+') : '';
    for (const a of `${own}+${clipActs}`.split('+')) {
      if (!a.startsWith('anim:') || a === 'anim:') continue;
      if (!an) warn('K345', `'${name}' does ${a}, but has no 'anim', so nothing changes`, `add anim with clips to '${name}'`);
      else if (mine && typeof mine !== 'string' && !mine.has(a.slice(5))) warn('K345', `'${name}' does ${a}, but has no clip '${a.slice(5)}'`, suggest(a.slice(5), mine.keys()) ?? `clips: ${[...mine.keys()].join(', ') || 'none'}`);
      else if (!mine) warn('K345', `'${name}' does ${a}, but its anim has no clips`, 'e.g. anim 8 clips=idle:0-3,hit:4-7!anim:');
    }
    for (const k of String(w.get(id, 'keep')?.what ?? '').split(',').filter(Boolean)) {
      if (!w.has(id, k) || k === 'tiles') warn('K324', `'${name}' keeps '${k}', ${k === 'tiles' ? 'which cannot be carried to another scene' : registry.has(k) ? `but has no '${k}'` : 'which is not a component'}, so nothing is carried`, k === 'tiles' ? undefined : registry.has(k) ? `add ${k} to '${name}'` : suggest(k, registry.keys()));
    }
    // What `save` writes, and whether anything ever makes it write (src/stay.ts).
    const sv = w.get(id, 'save');
    for (const k of String(sv?.what ?? '').split(',').filter(Boolean)) {
      if (!w.has(id, k) || k === 'tiles') warn('K346', `'${name}' saves '${k}', ${k === 'tiles' ? 'which cannot be saved' : registry.has(k) ? `but has no '${k}'` : 'which is not a component'}, so nothing of it is saved`, k === 'tiles' ? undefined : registry.has(k) ? `add ${k} to '${name}'` : suggest(k, registry.keys()));
    }
    if (sv && !scene.uses.length && !emitted(w).has(sv.on as string)) warn('K346', `save on '${name}' writes on event '${sv.on}', which nothing in the scene emits, so it never saves`, suggest(sv.on as string, emitted(w)) ?? 'on=load saves as a load: leaves the scene');
    if (w.has(id, 'stay') && w.physics) warn('K347', `'${name}' has 'stay', but a physics backend's state is not kept with the scene, so going back starts its bodies anew`, 'leave out physics= or stay');
    // What a timer or a `when` acts on, and whether anything can ever make a `when` act.
    for (const comp of ['timer', 'when']) {
      const c = w.get(id, comp);
      if (!c) continue;
      for (const a of (c.action as string).split('+')) {
        const ref = a.startsWith('despawn:') ? a.slice(8) : a.startsWith('reset:') && a !== 'reset:all' ? a.slice(6) : '';
        if (ref && !w.match(ref).length) warn('K311', `${comp} on '${name}' refers to '${ref}', which matches no entity`, ref.startsWith('#') ? 'no entity has that tag' : suggest(ref, w.ids.keys()));
        if (a.startsWith('load:') && exists && !exists(a.slice(5))) warn('K312', `${comp} on '${name}' loads '${a.slice(5)}', ${notHere(a.slice(5))}`, remote(a.slice(5)) ? REMOTE_HINT : undefined);
      }
      if (comp === 'when' && !scene.uses.length && !emitted(w).has(c.event as string)) {
        warn('K335', `when on '${name}' waits for event '${c.event}', which nothing in the scene emits, so it never acts`, suggest(c.event as string, emitted(w)) ?? 'events come from trigger, button, timer, tally then=, nav event=, joint break=, emit:');
      }
    }
    // A capsule (round in a box that is not square) or a polygon by its corners turns with a rot about z only (2026-12-16).
    const rb = w.has(id, 'round') ? w.get(id, 'box') : undefined, cp = !!(rb && rb.w !== rb.h) || (w.get(id, 'poly')?.pts ?? 'turned') !== 'turned';
    const ro = w.get(id, 'rot');
    if (cp && (w.has(id, 'quat') || (ro && ro.axis !== 'z' && (ro.angle || ro.spin)))) warn('K352', `'${name}' is ${rb ? 'a capsule' : 'a polygon by its corners'} turned by ${ro ? `rot axis=${ro.axis}` : 'quat'}: movers and triggers meet it unturned; only a rot about z turns it`, 'for a slab turned in 3D: a box with poly turned');
    else if (cp && ro?.spin && w.has(id, 'solid')) warn('K353', `'${name}' spins: it is met as it stands each tick, but does not sweep aside what it turns into or carry round what stands on it`, 'for a turnstile or a turntable: a box with poly turned');
    // A polygon that is not one, or reaches out of the box that finds it.
    const pl = w.get(id, 'poly'), pb = w.get(id, 'box');
    if (pl && pb) {
      const c = (pl.pts as string).split(',').map((t) => parseFx(t)) as number[];
      const n = c.length;
      // `poly turned` is the box as rot or quat turns it: for a solid (a crate too), for what moves by itself and for what a trigger looks at.
      if (pl.pts === 'turned') {
        const why = !w.has(id, 'rot') && !w.has(id, 'quat') ? 'has no rot or quat' : w.has(id, 'rigid') ? 'is rigid (that turns by itself)'
          : !w.has(id, 'solid') && !w.has(id, 'vel') && !w.has(id, 'trigger') && !w.query('trigger').some((t) => w.match(w.get(t, 'trigger')!.target as string).includes(id)) ? 'is neither solid nor in a trigger, and does not move (no vel)' : '';
        if (why) warn('K338', `poly turned on '${name}' does nothing: it makes a solid, a mover and what a trigger looks at stand as rot or quat turns it, and '${name}' ${why}`, 'for a ramp: solid, rot ANGLE axis=x (or y, z), poly turned');
      } else if (n < 6 || n % 2 || c.includes(null as unknown as number)) warn('K338', `poly on '${name}' is '${pl.pts}': it needs three corners or more, as x,y,x,y,... with no spaces`, 'a ramp in box 4 2: poly 0,2,4,0,4,2');
      else {
        let left = 0, right = 0;
        for (let i = 0; i < n; i += 2) {
          const j = (i + 2) % n, k = (i + 4) % n, turn = (c[j] - c[i]) * (c[k + 1] - c[j + 1]) - (c[j + 1] - c[i + 1]) * (c[k] - c[j]);
          if (turn > 0) left++;
          if (turn < 0) right++;
        }
        if (!(left + right)) warn('K338', `poly on '${name}' has no inside: all its corners lie on a line`, 'corners in order round the outline; it may bend inwards but not cross itself');
        else if (c.some((v, i) => v < 0 || v > (pb[i % 2 ? 'h' : 'w'] as number))) warn('K338', `poly on '${name}' has a corner outside its box: nothing meets it there`, 'corners are x,y from pos; make the box as wide and as high as the furthest of them');
      }
      // A slope nobody can walk: a body goes up one only with step. (One turned about y alone is a wall, not a slope.)
      const slopes = (s: number): boolean => w.get(s, 'poly')!.pts !== 'turned' || w.has(s, 'quat') || w.get(s, 'rot')?.axis !== 'y';
      const walker = w.has(id, 'solid') && w.query('poly', 'solid').find(slopes) === id ? w.query('body', 'ctrl').find((m) => !w.get(m, 'body')!.step && !w.has(m, 'round') && w.gy > 0) : undefined;
      if (walker !== undefined) warn('K340', `'${w.names[walker]}' has body without step, so the slope of '${name}' stops it like a wall and it hops going down`, `give '${w.names[walker]}' body step=0.25 (the height it may rise or drop in one tick)`);
    }
    const bn = w.get(id, 'bounce');
    if (bn && w.has(id, 'rigid')) warn('K339', `'${name}' has bounce and rigid: a rigid body bounces by its own rigid bounce=`, `drop bounce from '${name}'`);
    if (w.has(id, 'friction') && w.has(id, 'rigid')) warn('K339', `'${name}' has friction and rigid: a rigid body is slowed by its own rigid friction= and damp=`, `drop friction from '${name}'`);
    const tal = w.get(id, 'tally');
    if (tal && tal.then && !tal.by) warn('K336', `tally on '${name}' has then=${tal.then} but by=0, so n never reaches ${tal.hit}`);
    const bt = w.get(id, 'button'), pn = w.get(id, 'pin');
    if (bt) {
      for (const a of (bt.action as string).split('+')) {
        if (a.startsWith('despawn:') && !w.match(a.slice(8)).length) warn('K311', `button on '${name}' refers to '${a.slice(8)}', which matches no entity`, a[8] === '#' ? 'no entity has that tag' : suggest(a.slice(8), w.ids.keys()));
        if (a.startsWith('load:') && exists && !exists(a.slice(5))) warn('K312', `button on '${name}' loads '${a.slice(5)}', ${notHere(a.slice(5))}`, remote(a.slice(5)) ? REMOTE_HINT : undefined);
      }
      if (bt.key && !INPUTS.includes(bt.key as string)) warn('K328', `button on '${name}' has key=${bt.key}, which is not an input action or key, so no key presses it`, suggest(bt.key as string, INPUTS) ?? 'valid: left right up down a b enter, or a key: c..z 0..9 escape space tab shift backspace delete minus plus');
      if (!pn && !w.has(id, 'pos') && !w.has(id, 'in')) warn('K310', `'${name}' has 'button' but no 'pos' or 'pin', so it is nowhere to click`, `add pin center to '${name}'`);
    }
    if (pn) {
      if (!PLACES.includes(pn.where as string)) warn('K329', `pin on '${name}' has where=${pn.where}, which is not a place on the screen, so it is drawn in the centre`, suggest(pn.where as string, PLACES) ?? `valid: ${PLACES.join(' ')}`);
      const own = pn.where === 'pos' || pn.where === 'edge';
      if (own && !w.has(id, 'pos') && !w.has(id, 'parent')) warn('K310', `'${name}' has 'pin ${pn.where}' but no 'pos' or 'parent', so there is no place it is at`, `add pos, or parent NAME 0 -1 0 to follow NAME`);
      if (w.has(id, 'pos') && !own) warn('K330', `'${name}' has 'pin' and 'pos': it is drawn where pin says, while collisions and triggers still use pos`, `drop pos from '${name}', or drop pin`);
      if (!w.has(id, 'box') && !w.has(id, 'label') && !w.has(id, 'grid')) warn('K310', `'${name}' has 'pin' but no 'box' or 'label', so there is nothing to draw`);
    }
    menus(w, id, name, warn, exists);
    const so = w.get(id, 'sound');
    if (so) {
      if (id !== w.query('sound')[0]) warn('K327', `'${name}' has 'sound', but '${w.names[w.query('sound')[0]]}' has one already and only the first is used`, 'put every EVENT:FILE pair on one sound line');
      // The player sounds every event the world emits: a timer's, a tally's then=, a when's emit: too.
      const heard = emitted(w);
      const named = new Set(String(so.buses).split(',').filter(Boolean).map((b) => b.split(':')[0]));
      for (const b of String(so.buses).split(',').filter(Boolean)) if (!/^[\w-]+:\d*\.?\d+$/.test(b)) warn('K325', `sound on '${name}' has bus '${b}', which is not NAME:VOL`, 'e.g. buses=ui:0.5,voice:1');
      const files = (so.on as string).split(',').filter(Boolean).map((pair) => {
        const one = samplesOf(pair);
        if (typeof one === 'string') return void warn('K325', `sound on '${name}' has ${one}, so it plays nothing`, 'EVENT:FILE, then @VOL ^PITCH ~SPREAD #BUS or ! (from where the entity is), e.g. coin:coin.wav,jump:jump.wav^1.5@0.8!');
        const [event, s] = [...one][0];
        if (!scene.uses.length && !heard.has(event)) warn('K326', `sound on '${name}' plays '${s.file}' on '${event}', which nothing in the scene emits`, suggest(event, heard));
        if (s.bus && !named.has(s.bus)) warn('K325', `sound on '${name}' sends '${s.file}' to bus '${s.bus}', which buses= does not name, so it is not heard`, suggest(s.bus, named) ?? `add buses=${s.bus}:1`);
        return s.file;
      });
      for (const pair of String(so.tracks).split(',').filter(Boolean)) {
        const [event, file, more] = pair.split(':');
        if (!event || !file || more !== undefined) { warn('K325', `sound on '${name}' has track '${pair}', which is not EVENT:FILE or EVENT:-`, 'e.g. tracks=boss:boss.ogg,over:-'); continue; }
        if (!scene.uses.length && !heard.has(event)) warn('K326', `sound on '${name}' changes the music on '${event}', which nothing in the scene emits`, suggest(event, heard));
        if (file !== '-') files.push(file);
      }
      for (const file of [...files, so.music as string]) {
        if (!file) continue;
        const kit = /^kit\/(.*)$/.exec(file)?.[1], all = { ...SOUNDS, ...TRACKS };
        if (kit !== undefined) { if (!Object.hasOwn(all, kit)) warn('K325', `sound on '${name}' uses '${file}', which the kit does not have`, suggest(kit, Object.keys(all)) ?? `it has ${Object.keys(all).join(' ')}`); } else if (!/\.(wav|mp3|ogg)$/i.test(file)) warn('K325', `sound on '${name}' uses '${file}', which is not a .wav, .mp3 or .ogg file`);
        else uses(`sound on '${name}' uses '${file}'`, file);
      }
    }
    const pd = w.get(id, 'pad');
    if (pd) {
      const why = padError(pd as { map: string; dead: number; rumble: string; player: number }, INPUTS);
      if (why) warn('K350', `pad on '${name}': ${why}, so the pad does not do what it says`, 'e.g. pad map=a:2,pause:9 dead=0.25 rumble=hit:0.8:0.3');
      else if (!scene.uses.length) {
        const heard = emitted(w);
        for (const e of String(pd.rumble).split(',').filter(Boolean)) {
          const event = e.split(':')[0];
          if (!heard.has(event)) warn('K351', `pad on '${name}' rumbles on '${event}', which nothing in the scene emits`, suggest(event, heard));
        }
      }
    }
    const tl = w.get(id, 'tiles');
    // a script's own component on the entity (a board) may change the rows: a paint for later is no typo
    const scripted = scene.uses.length > 0 && [...w.comps.keys()].some((c) => !ENGINE.has(c) && w.has(id, c));
    if (tl?.paint) for (const [ch, [, image]] of paintOf(tl.paint as string)) {
      if (!(tl.rows as string).includes(ch) && !scripted) warn('K317', `tiles on '${name}' paints '${ch}', which is in none of its rows`);
      if (!image) continue;
      uses(`tiles on '${name}' paints '${ch}' with image '${image}'`, image);
      if (w.query('eye').length) warn('K318', `tiles on '${name}' paints '${ch}' with an image, but the scene is drawn in 3D, where only colors show`, `use a color, e.g. ${ch}:teal`);
    }
    // One-way platforms and a pause menu (the parts `oneway` and `pause`).
    const ow = w.get(id, 'oneway');
    if (ow && !(tl ? ow.chars : w.has(id, 'solid'))) warn('K369', tl ? `'oneway' on '${name}' names no characters, so none of its tiles is one-way` : `'oneway' on '${name}', which is not solid, does nothing`, tl ? `e.g. oneway chars=- (the tiles that block only from above)` : `add solid to '${name}'`);
    // Box2D and Box3D cannot keep a rigid body apart from what it goes through yet: the run stops (src/rigid.ts).
    if (w.has(id, 'rigid') && (w.physics === 'box2d' || w.physics === 'box3d') && (w.has(id, 'pass') || w.query('pass').some((o) => refsOf(w.get(o, 'pass')!.what as string).some((r) => w.match(r).includes(id))))) {
      warn('K387', `'${name}' is rigid and ${w.has(id, 'pass') ? 'has pass' : 'a pass lists it'}, which physics=${w.physics} cannot do yet: the run stops there`, 'write physics=rapier on the world line, or drop the pass (movers, solids and tiles can have it on any backend)');
    }
    // Ice and trampolines (the part `surface`): what it does nothing on, and whom it does not move.
    const sf = w.get(id, 'surface');
    if (sf) {
      const at = `'surface' on '${name}'`, solid = ((tl?.solid as string | undefined) ?? '') + ((w.get(id, 'oneway')?.chars as string | undefined) ?? ''), chars = sf.chars as string;
      if (w.has(id, 'rigid')) warn('K390', `${at}, which is rigid, does nothing`, 'a rigid body has its own: rigid friction= bounce=');
      else if (!tl && !w.has(id, 'solid')) warn('K390', `${at}, which is not solid, does nothing`, `put it on the solid or the tiles that '${name}' meets`);
      else if (chars && !tl) warn('K390', `${at} names characters, and '${name}' has no tiles`, 'drop chars=');
      else if (tl && [...chars].some((c) => !solid.includes(c))) warn('K390', `${at} is for '${[...chars].find((c) => !solid.includes(c))}', which its tiles do not have as solid`, `tiles solid=${tl.solid}${[...chars].filter((c) => !solid.includes(c)).join('')}`);
      if ((sf.friction as number) < 0 || (sf.bounce as number) < 0 || (sf.bounce as number) > ONE) warn('K390', `${at}: friction is 0 or more, bounce from 0 to 1 (above 1 every landing is faster than the last)`, 'ice: friction=0.05. A trampoline: bounce=0.9');
      if (tl && chars && w.physics === 'rapier' && w.query('rigid').length && [...solid].some((c) => !chars.includes(c) && (tl.rows as string).includes(c))) warn('K390', `${at}: on physics=rapier a rigid body is jolted where these tiles meet the others, and comes to rest nearer or farther than it should`, 'leave out physics= (Box2D and Box3D carry it over better)');
      if ((sf.friction as number) < ONE / 2) {
        const keys = w.query('ctrl', 'vel').filter((m) => !w.has(m, 'rigid')), stiff = keys.find((m) => !w.has(m, 'body') || !(w.gy > 0));
        if (stiff !== undefined) warn('K390', `${at}: '${w.names[stiff]}' does not slide on it, as ${w.gy > 0 ? 'it has no body' : 'no gravity pulls it down (y)'}`, w.gy > 0 ? `add body to '${w.names[stiff]}'` : 'slippery ground is for games with gravity; without, a script sets vel');
        else if (keys.length && (w.has(id, 'poly') || w.has(id, 'rot') || w.has(id, 'quat'))) warn('K390', `${at}, a slope: '${w.names[keys[0]]}' is slow to start and stop there, but does not slide down it by itself (a rigid body does)`, 'to throw it down: a script, or a rigid hero with drive');
      }
    }
    if (w.has(id, 'solid') && !w.has(id, 'vel') && !w.has(id, 'rigid') && !w.has(id, 'push')) for (const c of ['bounce', 'friction']) {
      if (w.has(id, c)) warn('K390', `'${c}' on '${name}', a solid that stands still, does nothing: it is for what moves`, c === 'bounce' ? 'a trampoline: surface bounce=0.9' : 'ice: surface friction=0.05');
    }
    if (w.has(id, 'blocked')) {
      if (w.ids.has('none')) warn('K389', `blocked on '${name}': an expect reads none as nothing in the way, and an entity here is called none`, 'give that entity another name');
      if (w.has(id, 'rigid')) warn('K389', `'${name}' is rigid, and blocked cannot say what stops a rigid body yet: the run stops there`, 'put blocked on the mover that meets it, or drop it');
      else if (!scene.uses.length) {
        const is = ['car', 'solid'].find((c) => w.has(id, c)), no = ['vel', 'box'].find((c) => !w.has(id, c));
        if (is || no) warn('K389', `blocked on '${name}', which ${is ? `is ${is === 'car' ? 'a car' : is}` : `has no ${no}`}, says nothing: it is for movers (vel and box, not solid)`, is ? 'put blocked on the mover that meets it, or drop it' : `add ${no} to '${name}', or drop blocked`);
      }
    }
    const ps = w.get(id, 'pass');
    if (ps) for (const ref of refsOf(ps.what as string)) {
      const met = w.match(ref);
      if (!met.length) passes(name, ps.what as string, ref);
      // Two that nothing holds apart in the first place. (A script may make one of them solid or rigid.)
      else if (!scene.uses.length && !met.some((o) => holds(id, o) || holds(o, id))) warn('K386', `pass on '${name}' lists '${ref}', but neither is solid, tiles or rigid, and movers never block each other, so it does nothing`, `drop ${ref} from the line; a trigger says when they touch`);
    }
    if (w.has(id, 'menu') && !scene.uses.length && !['trigger', 'button', 'timer', 'when'].some((c) => [...w.comps.get(c)?.values() ?? []].some((v) => /(^|\+)pause(\+|$)/.test(v.action as string)))) {
      warn('K370', `'${name}' is a pause menu, but nothing in the scene pauses the game, so it is never drawn or heard`, `add a button with action=pause, e.g. 'button paused pause escape'`);
    }
    if (w.has(id, 'face') && (!w.has(id, 'vel') || (w.get(id, 'rot')?.axis !== 'y' && !w.has(id, 'clip')))) {
      warn('K341', `'face' on '${name}' does nothing: it turns the rot (axis=y) and sets the clip of something that has vel`, `add 'vel' and 'rot 0 axis=y'`);
    }
    const pa = w.get(id, 'parent');
    if (pa) {
      const to = pa.to as string, p = w.ids.get(to);
      let up = p, ring = false;
      for (let k = 0; up !== undefined && k < w.names.length; k++) { if (up === id) { ring = true; break; } const n = w.get(up, 'parent')?.to as string | undefined; up = n === undefined ? undefined : w.ids.get(n); }
      if (p === undefined) warn('K344', `'${name}' has parent '${to}', but no entity has that name, so it is despawned on the first tick`, suggest(to, w.names.filter((n): n is string => n != null && n !== name)) ?? 'parent NAME x y z: NAME is an entity of this scene');
      else if (ring) warn('K344', `'${name}' is carried by '${to}', which is carried, in the end, by '${name}': nothing in that ring is placed`, 'one of them must have no parent');
      else if (!w.has(p, 'pos')) warn('K344', `'${name}' is carried by '${to}', which has no pos, so it stays where it is`, `add pos to '${to}'`);
      const moves = ['vel', 'body', 'ctrl', 'pace', 'nav', 'rigid', 'drive'].filter((c) => w.has(id, c));
      if (moves.length) warn('K344', `'${name}' is put where '${to}' holds it every tick, so its ${moves.join(', ')} ${moves.length > 1 ? 'do' : 'does'} nothing`, `drop ${moves.join(', ')} from '${name}'; a script moves it by writing parent x y z`);
      const q = w.get(id, 'quat');
      if (q && (q.sx || q.sy || q.sz)) warn('K344', `'${name}' is turned as '${to}' turns, so the spin of its quat is lost`, `give '${name}' its own turn as rot spin=N axis=x|y|z`);
    }
    const li = w.get(id, 'light');
    if (li) {
      const cone = li.cone as number, soft = li.soft as number;
      if (cone < 0 || cone >= 180 * 65536 || soft < 0 || soft > 65536 || (li.shadow !== 0 && li.shadow !== 1)) {
        warn('K354', `light on '${name}' has cone=${fmtFx(cone)} soft=${fmtFx(soft)} shadow=${li.shadow}: cone is a spot's width in degrees, 0 (none) to below 180; soft the share of it that fades, 0 to 1; shadow 0 or 1`, 'e.g. light white range=8 cone=40 soft=0.3 shadow=1');
      }
    }
    if (w.has(id, 'sky') && !w.query('eye').length) warn('K341', `'sky' on '${name}' does nothing: only the 3D view has one, and nothing has 'eye'`);
    if (w.has(id, 'sky') && (w.get(id, 'sky')!.fog as number) <= 0) warn('K342', `'sky' on '${name}' has fog ${fmtFx(w.get(id, 'sky')!.fog as number)}, which fades everything, however near; it is a distance`, `fog=60 is the usual day, fog=12 a thick mist`);
    if (w.has(id, 'sky')) {
      // The sky's post effects (parts grade, fog, dof): a value out of its range draws nothing sensible.
      const k = w.get(id, 'sky')! as Record<string, number>, bad: string[] = [];
      for (const g of ['bright', 'contrast', 'sat', 'vignette', 'fogheight', 'dof']) if (k[g] < 0) bad.push(`${g}=${fmtFx(k[g])}`);
      if (k.vignette > 65536) bad.push(`vignette=${fmtFx(k.vignette)}`);
      if (k.dof > 0 && k.dofrange <= 0) bad.push(`dofrange=${fmtFx(k.dofrange)}`);
      if (k.dof > 0 && !(k.dofblur >= 1 && k.dofblur <= 16)) bad.push(`dofblur=${k.dofblur}`);
      if (bad.length) warn('K348', `'sky' on '${name}' has ${bad.join(' ')}: bright, contrast, sat, fogheight and dof are not below 0, vignette is 0 to 1, dofrange is above 0 and dofblur 1 to 16 pixels`, 'sky bright=1.1 contrast=1.2 sat=0.8 vignette=0.4, fogheight=4, dof=8 dofrange=2 dofblur=6');
    }
    if (w.has(id, 'ctrl') && w.get(id, 'ctrl')!.plane === 'xz' && !w.query('eye').length) {
      warn('K313', `'${name}' walks on the x/z plane but nothing has 'eye', so the player will draw it in 2D`, `add 'eye 0 -8 9' to '${name}'`);
    }
  });

  // Shadows are cast by the four lamps nearest what the camera looks at (web/shade.ts CASTERS): more ask, some never cast.
  const casting = w.query('light').filter((id) => w.get(id, 'light')!.shadow === 1).length;
  if (casting > 4) warn('K354', `${casting} lights have shadow=1, but only the 4 nearest what the eye looks at cast shadows in a frame`, 'keep shadow=1 for the lamps that matter');
  // A prefab nothing takes makes nothing. (One whose name an entity has was told above.)
  for (const p of scene.prefabs?.keys() ?? []) {
    // A script that calls spawn and has the name in quotes may make it.
    if (scene.took!.some((t) => t[1] === p) || w.ids.has(p) || (/\bspawn\(/.test(scripts) && new RegExp(`['"\`]${p}['"\`]`).test(scripts))) continue;
    // A spawn table may name it and no row have its character: the table is gone once read, the text has it.
    const ch = new RegExp(`\\sspawn=(?:\\S*,)?(\\S):${p}(?=[,\\s]|$)`).exec(text)?.[1];
    if (ch) warn('K343', `prefab '${p}' is spawned by '${ch}' in a tiles spawn table, but no row has '${ch}', so it makes nothing`, `put '${ch}' in a row where one should stand`);
    else warn('K343', `prefab '${p}' is used by no tiles spawn and no like, so it makes nothing`, `spawn it from a tiles line (spawn=CHAR:${p}), add 'like ${p}' under an entity, or call w.spawn('${p}') in a script`);
  }
  // A comment that starts where a component's first text value would go was probably meant
  // as the value: `sprite # red` has no glyph. (A tiles line keeps its '#', see parseScene.)
  text.split(/\r?\n/).forEach((raw, i) => {
    const m = /^\s+([\w-]+)\s+#(?![\w-])/.exec(raw), first = m && m[1] !== 'tiles' ? registry.get(m[1])?.fields[0] : undefined;
    if (first?.type === 'str' && first.def !== undefined) {
      warn('K319', `line ${i + 1}: '#' after '${m![1]}' starts a comment, so ${first.name} is empty`, `for the character '#' write ${first.name}=#; put a comment on its own line`);
    }
  });
  if (!['ctrl', 'drive', 'car', 'button', 'slider', 'field', 'tabs', 'list'].some((c) => w.query(c).length) && scene.expects.some((e) => /^(reach|gone|event)\b/.test(e.text))) {
    warn('K314', `nothing has 'ctrl', 'drive' or 'car', so input cannot affect the scene and solve has nothing to steer`);
  }
  for (const e of scene.expects) {
    const m = /^(event|count) lap (?:by|(\S+) (\d+) at) (\d+)$/.exec(e.text), mine = m && lapOf(w, { kind: m[1] as 'event' | 'count', a: 'lap', b: '', op: m[2] ?? '', val: +(m[3] ?? 0) });
    if (mine) warn('K355', `line ${e.line}: 'expect ${e.text}' is met by any car's lap, a car the computer drives too`, `expect ${m[1]} lap of ${mine} ${e.text.slice(m[1].length + 5)}`);
  }
  if (!scene.expects.length) warn('K300', `no expect lines: nothing says what "working" means`, 'add e.g. expect reach hero exit by 600');
  for (const f of signFaults(scene)) warn('K331', f.say, f.fix);
  return out;
}

export const fmtWarn = (d: Diag): string => `W ${d.code} ${d.file} ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`;
