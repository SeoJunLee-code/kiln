// The hero's look: the model turns to where it walks, and plays `run` while it walks, `jump`
// while it is in the air and `idle` while it stands. Only what is drawn changes (rot and
// clip); movement, collision and solve do not read either. Integer signs only, no angles
// computed in floating point, so every machine draws the same frame.
const TURN = [
  [-135, -90, -45], // walking left: away, sideways, towards the camera
  [180, 0, 0], //      straight away from the camera, (standing: kept), towards it
  [135, 90, 45], //    walking right
];

export default (k) => {
  k.component('face', 'turns rot (axis=y) to where vel goes and picks the clip: idle, run, or jump in the air', [
    { name: 'idle', type: 'str', def: 'idle' },
    { name: 'run', type: 'str', def: 'run' },
    { name: 'jump', type: 'str', def: 'jump' },
  ]);
  k.system((w) => {
    for (const id of w.query('face', 'vel')) {
      const f = w.get(id, 'face'), v = w.get(id, 'vel'), r = w.get(id, 'rot'), c = w.get(id, 'clip'), b = w.get(id, 'body');
      const sx = Math.sign(v.x), sz = Math.sign(v.z), moving = sx !== 0 || sz !== 0;
      if (r && moving) r.angle = k.fx(TURN[sx + 1][sz + 1]);
      if (!c) continue;
      const want = b && !b.grounded ? f.jump : moving ? f.run : f.idle;
      if (c.name !== want) {
        c.name = want;
        c.from = w.tick;
      }
    }
  }, 'post');
};
