// What components cannot say in Dodge the Creeps: after the two-second "Get Ready", a creep every
// half second at a random point of the screen's edge, heading inwards within 45 degrees of
// straight in at 3.75 to 6.25 units a second, playing one of three two-frame animations (`fly`,
// `swim`, `walk`) picked at random; a creep that has left the screen is removed; a point for each second survived; the player is held inside the screen.
// All in fixed-point with the seeded w.rand, so a run is the same every time.
export default (k: any): void => {
  const ONE: number = k.ONE;
  const W = 12, H = 18;            // the screen, in units (480 x 720 pixels at 40 a unit)
  const READY = 120;               // ticks before the first creep and the first point
  const EVERY = 30;                // ticks between creeps
  // A creep's box (a circle inside it). Godot's creep is a capsule laid on its side; `round` on a box
  // longer than wide would be one, turned by `rot`, but it makes `solve` 2.5 times slower (README).
  const LONG = k.fx(1.4), WIDE = k.fx(1.4);
  // cos and sin, times 10000, of -45 to 45 degrees in steps of 5: the turn off straight in.
  const TURN: number[][] = [
    [7071, -7071], [7660, -6428], [8192, -5736], [8660, -5000], [9063, -4226], [9397, -3420], [9659, -2588],
    [9848, -1736], [9962, -872], [10000, 0], [9962, 872], [9848, 1736], [9659, 2588], [9397, 3420],
    [9063, 4226], [8660, 5000], [8192, 5736], [7660, 6428], [7071, 7071],
  ];
  // The animations (a sheet of two frames each), and the colour of each in the ASCII view.
  const LOOKS = [['fly', 'tomato'], ['swim', 'mediumseagreen'], ['walk', 'mediumpurple']];

  k.component('spawner', 'makes the creeps; n counts them, for their names', [{ name: 'n', type: 'int', def: 0 }]);
  k.component('creep', 'a creep: removed once it has left the screen', [{ name: 'look', type: 'int', def: 0 }]);

  const spawnCreep = (w: any, s: any): void => {
    s.n++;
    // A point on the edge, going round clockwise from the top-left corner: top, right, bottom, left.
    const t = w.rand() % ((2 * W + 2 * H) * ONE);
    let cx: number, cy: number, base: number;
    if (t < W * ONE) { cx = t; cy = 0; base = 90; }
    else if (t < (W + H) * ONE) { cx = W * ONE; cy = t - W * ONE; base = 180; }
    else if (t < (2 * W + H) * ONE) { cx = (2 * W + H) * ONE - t; cy = H * ONE; base = 270; }
    else { cx = 0; cy = (2 * W + 2 * H) * ONE - t; base = 0; }
    const step = w.rand() % TURN.length;
    const [c, sn] = TURN[step];
    // Straight in is `base` degrees (0 right, 90 down); turned by (step - 9) * 5 degrees.
    let dx: number, dy: number;
    if (base === 0) { dx = c; dy = sn; }
    else if (base === 90) { dx = -sn; dy = c; }
    else if (base === 180) { dx = -c; dy = -sn; }
    else { dx = sn; dy = -c; }
    const speed = k.fx(3.75) + (w.rand() % (k.fx(2.5) + 1));
    const look = w.rand() % LOOKS.length;
    const id = w.spawn('creep' + s.n);
    w.add(id, 'pos', { x: cx - LONG / 2, y: cy - WIDE / 2, z: 0 });
    const vx = Math.trunc((speed * dx) / 10000);
    w.add(id, 'vel', { x: vx, y: Math.trunc((speed * dy) / 10000), z: 0 });
    w.add(id, 'box', { w: LONG, h: WIDE, d: ONE });
    w.add(id, 'round', {});
    w.add(id, 'tag', { name: 'creep' });
    w.add(id, 'creep', { look });
    // Turned to its heading. The engine mirrors the sheet of one that goes left, and the picture is
    // the same above and below its middle, so mirrored it is the picture turned half round: such a
    // creep is turned half round less.
    w.add(id, 'rot', { angle: k.fx(base + (step - 9) * 5 + (vx < 0 ? 180 : 0)), spin: 0, axis: 'z' });
    w.add(id, 'sprite', { glyph: 'x', color: LOOKS[look][1], image: LOOKS[look][0] + '.svg', mesh: '' });
    w.add(id, 'anim', { frames: 2, fps: 4, idle: 0, face: 1, cols: 0, clips: '', play: '', from: 0 });
  };

  k.system((w: any) => {
    const sid = w.ids.get('spawner');
    if (sid === undefined) return;
    const since = w.tick - READY;
    if (since >= 0 && since % EVERY === 0) spawnCreep(w, w.get(sid, 'spawner'));
    if (since > 0 && since % w.hz === 0) w.emit('point');
    // Freed when it has left the screen (its whole box outside, plus a margin).
    for (const id of w.query('creep', 'pos')) {
      const p = w.get(id, 'pos');
      if (p.x < -2 * ONE || p.x > (W + 1) * ONE || p.y < -2 * ONE || p.y > (H + 1) * ONE) w.despawn(id);
    }
  });

  // Held inside the screen, after this tick's move. The player's clips
  // (run, up, down: the state picks them) run off the clock, not from when each began: how it looks
  // then follows from how it moves, and `solve` does not count as new a state that differs only in
  // when a clip began (with that, 20-tick holds no longer reach the goal in 80,000 states).
  k.system((w: any) => {
    const pa = w.ids.get('player');
    if (pa !== undefined && w.has(pa, 'anim')) w.get(pa, 'anim').from = 0;
    const id = w.ids.get('player');
    if (id === undefined) return;
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    p.x = Math.max(0, Math.min(W * ONE - b.w, p.x));
    p.y = Math.max(0, Math.min(H * ONE - b.h, p.y));
  }, 'post');
};
