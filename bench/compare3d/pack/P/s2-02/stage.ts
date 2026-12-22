// The parts of the object move once the player is past the line, slowly at first
// and at the end; the view stays between the player and the object, and the player faces where it walks.
export default (k: any) => {
  k.component('stage', 'line: x the player passes to start the parts. ticks: how long they move. t: how long they have. mid: x of the object', [
    { name: 'line', type: 'fx', def: 0 }, { name: 'ticks', type: 'int', def: 1 }, { name: 't', type: 'int', def: 0 }, { name: 'mid', type: 'fx', def: 0 }]);
  k.component('moves', 'how far this goes in all: turn degrees about its rot, x y z units', ['turn', 'x', 'y', 'z'].map((name) => ({ name, type: 'fx', def: 0 })));
  k.system((w: any) => {
    const id = w.ids.get('player'), p = w.get(id, 'pos'), b = w.get(id, 'box'), v = w.get(id, 'vel'), r = w.get(id, 'rot');
    const s = w.get(w.ids.get('view'), 'stage');
    if (v.x || v.z) r.angle = (v.x > 0 ? 90 : v.x < 0 ? 270 : v.z > 0 ? 0 : 180) * k.ONE;
    w.get(w.ids.get('view'), 'pos').x = Math.floor((2 * p.x + b.w + 2 * s.mid) / 4);
    if (s.t >= s.ticks || (!s.t && p.x + b.w < s.line)) return;
    // Whole numbers below 2^53 all the way: the share of all that is done after t of n ticks.
    const n = s.ticks, done = (all: number, t: number) => Math.trunc((all * (t * t * (3 * n - 2 * t))) / (n * n * n));
    s.t += 1;
    for (const h of w.query('moves')) {
      const m = w.get(h, 'moves'), at = w.get(h, 'pos'), rot = w.get(h, 'rot');
      if (m.turn) rot.angle = done(m.turn, s.t);
      for (const a of ['x', 'y', 'z']) if (m[a]) at[a] += done(m[a], s.t) - done(m[a], s.t - 1);
    }
  });
};
