// What the person who supervises an agent needs on the page `kiln play` serves: step through
// the run one tick at a time, back as well as forward, look into any entity, change one of its
// values at this tick and go on (src/set.ts), place, make, take out and paint by hand, and write
// the changes into the scene file.
// A built game never fetches this file and does not carry it.
import { fmtFx, ONE } from '../src/fx.ts';
import { compLine } from '../src/scene.ts';
import { applySets, fmt, parseSets, writeSets } from '../src/set.ts';
import type { SetLine } from '../src/set.ts';
import { registry } from '../src/world.ts';
import type { World } from '../src/world.ts';

export interface Inspected {
  world: () => World;
  /** go to a tick, paused */
  seek: (tick: number) => void;
  /** where an entity is drawn in the 2D view: left, top, width, height */
  rect: (id: number) => number[];
  canvas: HTMLCanvasElement;
  /** the point of the world (in units) under a point of the 2D view */
  spot?: (x: number, y: number) => number[];
  /** the 3D view, and the things under a point of it, nearest first (web/view3.ts `pick`) */
  canvas3?: HTMLCanvasElement;
  pick?: (x: number, y: number) => number[];
  /** the scene file's name and its text as the page read it (what a save is written over) */
  scene: string;
  text: string;
  /** the player calls this after each tick it steps, with the world at that tick */
  onStep: (f: (w: World) => void) => void;
  /** given what to call with the scene's text when the page reads it again after a change (web/player.ts) */
  onReload?: (f: (text: string) => void) => void;
}

/** An entity as scene text: the same lines a scene file would hold. */
export function entityText(w: World, id: number): string[] {
  const out: string[] = [];
  for (const def of registry.values()) {
    const c = w.get(id, def.name);
    if (!c) continue;
    out.push(compLine(def, c).trim());
    if (def.name === 'tiles') out.push(...(c.rows as string).split('\n').map((r) => `  ${r}`));
  }
  return out;
}

/** Adds the panel to the page and returns what the player calls after each draw. */
export function inspect(of: Inspected): () => void {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  };
  const go = (by: number): void => of.seek(Math.max(0, of.world().tick + by));
  const at = make('input', { id: 'goto', type: 'number', min: '0', placeholder: 'tick' });
  at.setAttribute('aria-label', 'Go to tick');
  at.style.cssText = 'width:7em;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:3px 6px';
  at.onchange = () => { if (/^\d+$/.test(at.value)) of.seek(+at.value); at.blur(); };
  const step = (label: string, by: number): HTMLButtonElement => make('button', { type: 'button', onclick: () => go(by) }, label);
  const pick = make('select', { id: 'entity' });
  pick.setAttribute('aria-label', 'Entity to look into');
  const body = make('pre', { id: 'inside' });
  // A change is a component line for the entity looked into, made at the tick shown.
  const change = make('input', { id: 'change', type: 'text', placeholder: 'vel y=-3   or   -solid', spellcheck: false });
  change.setAttribute('aria-label', 'Change a component of this entity at this tick');
  change.style.cssText = 'width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:3px 6px';
  const list = make('div', { id: 'changes' });
  list.style.cssText = 'margin:6px 0';
  const note = make('pre', { id: 'changed', className: 'open' });
  const save = make('button', { id: 'save', type: 'button', disabled: true }, 'Save to scene');
  // By hand: an entity made (with nothing but a place and a box, or as a copy of the one looked
  // into), the one looked into taken out; in the 2D view an entity is dragged to its place, and
  // with a character to paint a click or a drag over a tile map paints its cells.
  const button = (id: string, label: string, title: string, onclick: () => void): HTMLButtonElement => make('button', { id, type: 'button', title, onclick }, label);
  const brush = make('input', { id: 'paint', type: 'text', maxLength: 1, placeholder: '#', spellcheck: false });
  brush.setAttribute('aria-label', 'Paint tile cells with this character (empty: clicks choose)');
  brush.title = 'A character here: a click or drag on a tile map paints it';
  brush.style.cssText = 'width:2.5em;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:3px 6px;text-align:center';
  brush.onkeyup = brush.onkeydown = (e) => e.stopPropagation();
  const section = make('div', { id: 'inspect' },
    make('h2', {}, 'Step through'),
    make('div', { className: 'row' }, step('-10', -10), step('-1', -1), step('+1', 1), step('+10', 10), at),
    make('pre', { className: 'open' }, ', .  one tick    < >  ten ticks'),
    make('h2', {}, 'Look into'), pick, body,
    make('h2', {}, 'Change at this tick'), change,
    make('div', { className: 'row' },
      button('new-entity', 'New', 'Make an entity with a place and a box, in the middle of the view', () => made()),
      button('copy-entity', 'Copy', 'Make a copy of this entity beside it', () => made(chosen)),
      button('delete-entity', 'Delete', 'Take this entity out', () => { if (of.world().ids.has(chosen)) record([`${chosen} -entity`]); }),
      make('label', { htmlFor: 'paint', style: 'align-self:center' }, 'paint'), brush),
    make('pre', { className: 'open' }, 'drag an entity in the 2D view to move it'),
    list, make('div', { className: 'row' }, save), note);
  document.querySelector('aside h2:nth-of-type(2)')!.before(section);

  // The changes made so far, with their ticks. A rewind runs again from the start and makes each
  // one again at its tick, so what is shown is always a run of the scene plus these lines.
  // One entry for each thing done, with its lines (a copy is made and placed, a stroke paints cells).
  const entries: { text: string; sets: SetLine[] }[] = [];
  const edits = (): SetLine[] => entries.flatMap((e, i) => e.sets.map((x) => Object.assign(x, { line: i + 1 })));
  let base = of.text, wrote: string | undefined;
  // The scene read again: a save goes over that from now on. Read back after this panel's own
  // save, it holds the changes from the start, so they are no longer made at their ticks.
  of.onReload?.((text) => {
    if (text === wrote) { entries.length = 0; show(); }
    base = text;
    wrote = undefined;
  });
  of.onStep((w) => {
    const errs = applySets(w, edits(), 'change');
    if (errs.length) note.textContent = errs.join('\n');
  });
  const show = (): void => {
    list.replaceChildren(...entries.map(({ text: l }, i) => {
      const drop = make('button', { type: 'button', title: 'Undo this change' }, 'x');
      drop.style.cssText = 'padding:0 6px;margin-right:6px';
      drop.onclick = () => {
        entries.splice(i, 1);
        again();
        show();
      };
      return make('div', {}, drop, l);
    }));
    save.disabled = !entries.length;
  };
  // Back to the start and forward again: the scene's run with the changes as they now are.
  const again = (): void => {
    const t = of.world().tick;
    of.seek(-1);
    of.seek(t);
  };
  // Lines without their tick, made now at this tick as one change. Made at once, so the view shows
  // them; a fault leaves the world as it was and is said.
  const record = (what: string[]): boolean => {
    const w = of.world(), line = what.map((l) => `${w.tick} ${l}`).join('; '), p = parseSets(line, 'change');
    if (p.diags.length) return void (note.textContent = p.diags.map(fmt).join('\n')), false;
    for (const x of p.sets) x.line = entries.length + 1;
    const errs = applySets(w, p.sets, 'change');
    if (errs.length) {
      note.textContent = errs.join('\n');
      if (p.sets.length > 1) again();
      return false;
    }
    entries.push({ text: line, sets: p.sets });
    note.textContent = '';
    show();
    shown.tick = -1;
    draw();
    return true;
  };
  // A name not yet taken, now or by a change at another tick.
  const fresh = (base: string): string => {
    const stem = base.replace(/\d+$/, '') || 'thing', taken = new Set([...of.world().ids.keys(), ...entries.flatMap((e) => e.sets.map((x) => x.name))]);
    let k = 2;
    while (taken.has(`${stem}${k}`)) k++;
    return `${stem}${k}`;
  };
  // A new entity: a copy beside the one it copies, or one with only a place and a box in the middle of the 2D view.
  const made = (from?: string): void => {
    const w = of.world(), src = from ? w.ids.get(from) : undefined;
    if (from !== undefined && src === undefined) return void (note.textContent = 'choose an entity first');
    const name = fresh(from ?? 'thing'), p = src === undefined ? undefined : w.get(src, 'pos'), b = src === undefined ? undefined : w.get(src, 'box');
    let place: string[] = [];
    if (p) place = [`${name} pos x=${fmtFx((p.x as number) + ((b?.w as number) ?? ONE))}`];
    else if (src === undefined) {
      const c = of.canvas, m = !c.hidden && of.spot?.(c.clientWidth / 2, c.clientHeight / 2);
      place = [`${name} pos ${m ? `${snap(m[0])} ${snap(m[1])}` : '0 0'}`, `${name} box 1 1`];
    }
    if (record([`${name} +entity${from ? ` ${from}` : ''}`, ...place])) { chosen = name; draw(); }
  };
  const snap = (v: number): string => fmtFx(Math.round(v * 16) * (ONE / 16));
  // What is typed here is text, not keys of the game (every key is the game's).
  change.onkeyup = (e) => e.stopPropagation();
  change.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    const w = of.world(), what = change.value.trim();
    if (!what) return;
    if (w.ids.get(chosen) === undefined) return void (note.textContent = 'choose an entity first');
    if (record([`${chosen} ${what}`])) change.value = '';
  };
  // The page writes the new text itself, from the text it read: the server only checks that the
  // file has not changed since, and writes it (src/serve.ts).
  save.onclick = async () => {
    const w = writeSets(base, edits(), of.scene, 'change');
    if (w.diags.length) return void (note.textContent = w.diags.map(fmt).join('\n'));
    const r = await fetch('save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: of.scene, base, text: w.text }) });
    const said = await r.text();
    if (r.ok) base = wrote = w.text;
    note.textContent = r.ok ? `${said} lines=${w.lines} (the game runs again on the saved scene)` : said;
  };

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const by = ({ ',': -1, '.': 1, '<': -10, '>': 10 } as Record<string, number>)[e.key];
    if (by) go(by);
  });

  // The entity looked into, by name, so that it is still found after a rewind.
  let chosen = '';
  // Its lines at the last tick shown, to mark what the step changed.
  let shown = { tick: -1, name: '', lines: [] as string[], changed: new Set<string>() };
  let listed = '';
  pick.onchange = () => { chosen = pick.value; pick.blur(); draw(); };
  // A click in the 2D view takes the topmost entity there, in the 3D view the nearest; clicking again goes to the one below or behind.
  const take = (ids: number[]): void => {
    const hit = ids.map((id) => of.world().names[id]).filter((n): n is string => n != null);
    if (!hit.length) return;
    chosen = hit[(hit.indexOf(chosen) + 1) % hit.length];
    draw();
  };
  const under = (e: PointerEvent, id: number): boolean => {
    const [x, y, wd, h] = of.rect(id);
    return e.offsetX >= x && e.offsetX < x + wd && e.offsetY >= y && e.offsetY < y + h;
  };
  // What a press in the 2D view is doing until it is let go: moving an entity (the point of it
  // held, where it was, the tick) or painting cells (the lines so far). Until then the world shows
  // it unrecorded; let go, it is made at that tick as one change.
  let held: { name: string; grab: number[]; x: number; y: number; at: string[]; tick: number; moved: boolean; hits: number[] } | undefined;
  let stroke: { cells: string[]; tick: number } | undefined;
  const cellAt = (e: PointerEvent): string | undefined => {
    const w = of.world(), m = of.spot?.(e.offsetX, e.offsetY);
    if (!m) return;
    for (const id of w.query('tiles', 'pos').reverse()) {
      const t = w.get(id, 'tiles')!, p = w.get(id, 'pos')!, size = (t.size as number) / ONE;
      if (t.plane !== 'xy') continue;
      const col = Math.floor((m[0] - (p.x as number) / ONE) / size), row = Math.floor((m[1] - (p.y as number) / ONE) / size);
      const rows = (t.rows as string).split('\n');
      if (row >= 0 && col >= 0 && col < (rows[row]?.length ?? 0)) return rows[row][col] === brush.value ? '' : `${w.names[id]} tile ${col},${row}=${brush.value}`;
    }
  };
  const dab = (e: PointerEvent): void => {
    const cell = cellAt(e), w = of.world();
    if (!cell || !stroke || stroke.cells.includes(cell)) return;
    const p = parseSets(`${w.tick} ${cell}`, 'change');
    if (!p.diags.length && !applySets(w, p.sets, 'change').length) stroke.cells.push(cell);
  };
  const grabbed = (e: PointerEvent): void => {
    try { of.canvas.setPointerCapture(e.pointerId); } catch { /* a pointer the page made up */ }
  };
  of.canvas.addEventListener('pointerdown', (e) => {
    const w = of.world();
    if (e.button) return;
    if (brush.value.trim() && of.spot) {
      stroke = { cells: [], tick: w.tick };
      grabbed(e);
      return dab(e);
    }
    const hits = w.query('box').filter((id) => (w.has(id, 'pos') || w.has(id, 'pin')) && under(e, id)).reverse();
    // A press on the one chosen may be the start of a drag: only a click (let go where it was) goes to the one under it.
    const on = hits.some((id) => w.names[id] === chosen);
    if (!on) take(hits);
    const id = w.ids.get(chosen), p = id === undefined ? undefined : w.get(id, 'pos');
    if (!of.spot || id === undefined || !p || w.has(id, 'pin') || !w.has(id, 'box') || !under(e, id)) return;
    const m = of.spot(e.offsetX, e.offsetY);
    held = { name: chosen, grab: [m[0] - (p.x as number) / ONE, m[1] - (p.y as number) / ONE], x: e.offsetX, y: e.offsetY, at: [], tick: w.tick, moved: false, hits: on ? hits : [] };
    grabbed(e);
  });
  of.canvas.addEventListener('pointermove', (e) => {
    if (stroke) return dab(e);
    if (!held || !of.spot) return;
    if (!held.moved && Math.hypot(e.offsetX - held.x, e.offsetY - held.y) < 4) return;
    held.moved = true;
    const w = of.world(), id = w.ids.get(held.name), p = id === undefined ? undefined : w.get(id, 'pos');
    if (!p) return;
    const m = of.spot(e.offsetX, e.offsetY);
    held.at = [snap(m[0] - held.grab[0]), snap(m[1] - held.grab[1])];
    p.x = Math.round(+held.at[0] * ONE);
    p.y = Math.round(+held.at[1] * ONE);
    w.version++;
  });
  const letGo = (): void => {
    const was = held ?? stroke, tick = of.world().tick, touched = held?.moved || !!stroke?.cells.length;
    const lines = stroke ? stroke.cells : held?.at.length ? [`${held.name} pos x=${held.at[0]} y=${held.at[1]}`] : [];
    if (held && !held.moved) take(held.hits);
    held = stroke = undefined;
    // What the world showed meanwhile was not recorded: when a tick went by, or the change could
    // not be made, the run is made again from what is.
    if (was && touched && ((lines.length && !record(lines)) || was.tick !== tick)) again();
  };
  of.canvas.addEventListener('pointerup', letGo);
  of.canvas.addEventListener('pointercancel', letGo);
  of.canvas3?.addEventListener('pointerdown', (e) => take(of.pick?.(e.offsetX, e.offsetY) ?? []));

  const draw = (): void => {
    const w = of.world();
    const names = w.names.filter((n) => n != null) as string[];
    if (listed !== names.join()) {
      listed = names.join();
      pick.replaceChildren(new Option('(click the view, or choose)', ''), ...names.map((n) => new Option(n)));
    }
    if (pick.value !== chosen && document.activeElement !== pick) pick.value = chosen;
    const id = w.ids.get(chosen);
    if (id === undefined) {
      body.textContent = chosen ? `${chosen} is not in the world at tick ${w.tick}` : '';
      return;
    }
    const lines = entityText(w, id);
    if (shown.tick !== w.tick || shown.name !== chosen) {
      const before = new Set(shown.name === chosen ? shown.lines : lines);
      shown = { tick: w.tick, name: chosen, lines, changed: new Set(lines.filter((l) => !before.has(l))) };
    }
    body.replaceChildren(...lines.map((l) => make('div', { className: shown.changed.has(l) ? 'pass' : '' }, l)));
    if (!of.canvas.hidden && w.has(id, 'box') && (w.has(id, 'pos') || w.has(id, 'pin'))) {
      const g = of.canvas.getContext('2d')!, [x, y, wd, h] = of.rect(id);
      g.strokeStyle = '#6cc48a';
      g.lineWidth = 2;
      g.strokeRect(x - 1, y - 1, wd + 2, h + 2);
    }
  };
  // The list of entities is there from the start, not from the first frame drawn.
  draw();
  return draw;
}
