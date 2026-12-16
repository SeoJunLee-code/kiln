// What the person who supervises an agent needs on the page `kiln play` serves: step through
// the run one tick at a time, back as well as forward, look into any entity, change one of its
// values at this tick and go on (src/set.ts), and write the changes into the scene file.
// A built game never fetches this file and does not carry it.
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
  const section = make('div', { id: 'inspect' },
    make('h2', {}, 'Step through'),
    make('div', { className: 'row' }, step('-10', -10), step('-1', -1), step('+1', 1), step('+10', 10), at),
    make('pre', { className: 'open' }, ', .  one tick    < >  ten ticks'),
    make('h2', {}, 'Look into'), pick, body,
    make('h2', {}, 'Change at this tick'), change, list, make('div', { className: 'row' }, save), note);
  document.querySelector('aside h2:nth-of-type(2)')!.before(section);

  // The changes made so far, with their ticks. A rewind runs again from the start and makes each
  // one again at its tick, so what is shown is always a run of the scene plus these lines.
  const edits: SetLine[] = [], lines: string[] = [];
  let base = of.text, wrote: string | undefined;
  // The scene read again: a save goes over that from now on. Read back after this panel's own
  // save, it holds the changes from the start, so they are no longer made at their ticks.
  of.onReload?.((text) => {
    if (text === wrote) { edits.length = 0; lines.length = 0; show(); }
    base = text;
    wrote = undefined;
  });
  of.onStep((w) => {
    const errs = applySets(w, edits, 'change');
    if (errs.length) note.textContent = errs.join('\n');
  });
  const show = (): void => {
    list.replaceChildren(...lines.map((l, i) => {
      const drop = make('button', { type: 'button', title: 'Undo this change' }, 'x');
      drop.style.cssText = 'padding:0 6px;margin-right:6px';
      drop.onclick = () => {
        edits.splice(i, 1);
        lines.splice(i, 1);
        edits.forEach((e, n) => { e.line = n + 1; });
        // Back to the start and forward again, now without it.
        const t = of.world().tick;
        of.seek(-1);
        of.seek(t);
        show();
      };
      return make('div', {}, drop, l);
    }));
    save.disabled = !lines.length;
  };
  // What is typed here is text, not keys of the game (every key is the game's).
  change.onkeyup = (e) => e.stopPropagation();
  change.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    const w = of.world(), what = change.value.trim();
    if (!what) return;
    if (w.ids.get(chosen) === undefined) return void (note.textContent = 'choose an entity first');
    const line = `${w.tick} ${chosen} ${what}`, p = parseSets(line, 'change');
    if (p.diags.length) return void (note.textContent = p.diags.map(fmt).join('\n'));
    p.sets[0].line = edits.length + 1;
    const errs = applySets(w, p.sets, 'change');
    if (errs.length) return void (note.textContent = errs.join('\n'));
    edits.push(p.sets[0]);
    lines.push(line);
    change.value = '';
    note.textContent = '';
    show();
    shown.tick = -1;
    draw();
  };
  // The page writes the new text itself, from the text it read: the server only checks that the
  // file has not changed since, and writes it (src/serve.ts).
  save.onclick = async () => {
    const w = writeSets(base, edits, of.scene, 'change');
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
  of.canvas.addEventListener('pointerdown', (e) => {
    const w = of.world();
    take(w.query('box').filter((id) => {
      if (!w.has(id, 'pos') && !w.has(id, 'pin')) return false;
      const [x, y, wd, h] = of.rect(id);
      return e.offsetX >= x && e.offsetX < x + wd && e.offsetY >= y && e.offsetY < y + h;
    }).reverse());
  });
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
