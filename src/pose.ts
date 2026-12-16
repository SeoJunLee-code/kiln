// Crossfades between animation clips: `clip NAME fade=S` blends from the clip it left into the
// one it plays over S seconds, as Godot's AnimationPlayer does with a blend time. A part: only a
// game that names `fade` loads it, and with it the clip's fields below.
//
// What a model shows is drawn from state alone (web/gltf.ts `posesOf`), so the clip that was
// left is state too: once a tick, after scripts and `face` have had their say, a clip whose name
// changed keeps the one it had (`was`) and that one's start (`wf`). `now` and `nf` are what it had
// at the end of the tick before. The fade runs from the new clip's `from`, which `face` sets to
// the tick of the change (a script that changes the name sets it too). A change in the middle of
// a fade starts again from the clip just left, not from the blend on screen.
import { kin } from './sim.ts';
import { registry } from './world.ts';
import type { Vals, World } from './world.ts';

registry.get('clip')!.fields.push(
  { name: 'fade', type: 'fx', def: 0 }, { name: 'was', type: 'str', def: '', hide: true }, { name: 'wf', type: 'int', def: 0, hide: true },
  { name: 'now', type: 'str', def: '', hide: true }, { name: 'nf', type: 'int', def: 0, hide: true },
);

function keep(w: World): void {
  for (const id of w.query('clip')) {
    const c: Vals = w.get(id, 'clip')!;
    if (!c.fade) continue;
    if (c.now && c.name !== c.now) { c.was = c.now; c.wf = c.nf; }
    if (c.now !== c.name) c.now = c.name;
    if (c.nf !== c.from) c.nf = c.from;
  }
}

kin.pose = keep;
