// Crossfades between animation clips: `clip NAME fade=S` blends from the clip it left into the
// one it plays over S seconds, as Godot's AnimationPlayer does with a blend time. `clip NAME
// mix=B w=F` plays F of clip B over NAME, a 1D blend space (Godot's BlendSpace1D: walk and run
// by speed, a script setting w). `ik` turns a chain of bones so that its end reaches for an
// entity, as Godot's SkeletonIK3D does. A part: only a game that names `fade`, `mix` or `ik`
// loads it, and with it the clip's fields below. Blend and reach are drawn (web/gltf.ts); none
// of it touches the simulation.
//
// What a model shows is drawn from state alone (web/gltf.ts `posesOf`), so the clip that was
// left is state too: once a tick, after scripts and `face` have had their say, a clip whose name
// changed keeps the one it had (`was`) and that one's start (`wf`). `now` and `nf` are what it had
// at the end of the tick before. The fade runs from the new clip's `from`, which `face` sets to
// the tick of the change (a script that changes the name sets it too). A change in the middle of
// a fade starts again from the clip just left, not from the blend on screen.
import { kin } from './sim.ts';
import { defineComponent, registry } from './world.ts';
import type { Vals, World } from './world.ts';

const clip = registry.get('clip')!;
clip.fields.push(
  { name: 'fade', type: 'fx', def: 0 }, { name: 'was', type: 'str', def: '', hide: true }, { name: 'wf', type: 'int', def: 0, hide: true },
  { name: 'now', type: 'str', def: '', hide: true }, { name: 'nf', type: 'int', def: 0, hide: true },
  { name: 'mix', type: 'str', def: '' }, { name: 'w', type: 'fx', def: 0 },
);
defineComponent('ik', '3D: model node bone and len above it turn to reach entity to',
  [{ name: 'bone', type: 'str' }, { name: 'to', type: 'str' }, { name: 'len', type: 'int', def: 2 }], '3d', ['drawing', 'standard']);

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
