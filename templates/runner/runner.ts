// Sky Dash: the rules a scene's components cannot say. Hold Space (or Up) to fly up, let go to
// fall; the world scrolls faster and faster; bars end the run, coins count.
// State lives in the `run` component on the entity `game`, kept across scenes (keep run).
export default (k) => {
  k.component('run', 'one run of the game', ['speed', 'dist', 'best', 'last', 'fresh'].map((name) => ({ name, type: 'int', def: 0 })));
  const fx = k.fx, ONE = k.ONE;
  const START = fx(6), TOP = fx(14), FASTER = fx(0.2); // speed in units a second; FASTER: added each second
  const THRUST = fx(75), MAXV = fx(12);                 // upward push a second while held; fastest up or down
  const ROOF = fx(1), FLOOR = fx(11);                   // the open band between ceiling and floor
  const overlap = (a, ab, b, bb) => a.x < b.x + bb.w && b.x < a.x + ab.w && a.y < b.y + bb.h && b.y < a.y + ab.h;

  // A bar from the floor, from the ceiling, or floating; always a gap of 3 or more to fly through.
  const place = (w, id, x) => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box'), kind = w.rand() % 3, h = fx(3 + (w.rand() % 4));
    p.x = x;
    b.h = kind === 2 ? fx(2) : h;
    p.y = kind === 0 ? FLOOR - h : kind === 1 ? ROOF : fx(4 + (w.rand() % 3));
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'run'), hero = w.ids.get('hero');
    if (hero === undefined) { // the title and the end panel only show the kept values
      const nb = w.ids.get('newbest');
      if (nb !== undefined) w.get(nb, 'label').text = g.fresh ? 'New_best!' : '';
      return;
    }
    const hp = w.get(hero, 'pos'), hb = w.get(hero, 'box'), hv = w.get(hero, 'vel');
    if (w.tick === 0) { g.speed = START; g.dist = 0; g.fresh = 0; w.get(w.ids.get('coins'), 'tally').n = 0; }
    g.speed = Math.min(TOP, g.speed + Math.trunc(FASTER / w.hz));
    hv.x = g.speed;
    if (w.on('space') || w.on('up')) hv.y = Math.max(-MAXV, hv.y - Math.trunc(THRUST / w.hz));
    hv.y = Math.min(MAXV, hv.y);
    g.dist = Math.trunc((hp.x - fx(4)) / ONE);
    // The camera keeps the hero near the left edge.
    w.get(w.ids.get('cam'), 'pos').x = hp.x + fx(8);

    // Bars that scrolled off on the left come back ahead, after the one furthest on.
    const bars = w.match('#bar');
    let ahead = 0;
    for (const id of bars) ahead = Math.max(ahead, w.get(id, 'pos').x);
    for (const id of bars) {
      if (w.get(id, 'pos').x < hp.x - fx(14)) { ahead += fx(8 + (w.rand() % 5)); place(w, id, ahead); }
      if (overlap(hp, hb, w.get(id, 'pos'), w.get(id, 'box'))) w.emit('crash', hero, id);
    }
    // Coins: taken on touch, put back ahead in the middle of a gap.
    for (const id of w.match('#coin')) {
      const p = w.get(id, 'pos');
      const took = overlap(hp, hb, p, w.get(id, 'box'));
      if (took) w.emit('coin', hero, id);
      if (took || p.x < hp.x - fx(14)) { p.x = ahead + fx(4); p.y = fx(2 + (w.rand() % 8)); }
    }
  });

  // The tick after a crash (this system runs once the tick is counted): the best distance so far and whether this run beat it.
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'run');
    if (!w.events.some((e) => e.name === 'crash' && e.tick === w.tick - 1)) return;
    g.last = g.dist;
    g.fresh = g.dist > g.best ? 1 : 0;
    if (g.fresh) g.best = g.dist;
  }, 'post');
};
