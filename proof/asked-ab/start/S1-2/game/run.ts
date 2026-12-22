export default (k) => {
  k.component('game', 'state', ['mode', 'wasEnter', 'wasP', 'ticks', 'dist', 'best', 'coins', 'vy', 'init', 'newBest'].map((name) => ({ name, type: 'int', def: 0 })));
  k.component('obs', 'bar/sweeper', [{ name: 'slot', type: 'int', def: -1 }]);
  k.component('coinp', 'coin', [{ name: 'slot', type: 'int', def: -1 }]);
  const COLORS = ['#1b2a4a', '#3a1b4a', '#1b4a3a', '#4a3a1b'];
  const hash = (i, m) => ((((i * 7919 + 13 * m) * 104729) % 100003) + 100003) % 100003;
  const HERO_X = k.fx(3), HW = k.fx(0.8), CEIL = k.fx(1), FLOOR = k.fx(11) - k.fx(0.8);
  const place = (w, id, kindCoin, dist, ticks) => {
    const c = w.get(id, kindCoin ? 'coinp' : 'obs');
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    const i = c.slot;
    if (kindCoin) {
      p.x = k.fx(18 + i * 8) - dist;
      p.y = k.fx(2 + (hash(i, 5) % 8));
      return;
    }
    const kind = hash(i, 1) % 4, h2 = hash(i, 2) % 3;
    p.x = k.fx(14 + i * 8) - dist;
    b.w = k.fx(1);
    if (kind === 0) { b.h = k.fx(3 + h2); p.y = k.fx(11) - b.h; }
    else if (kind === 1) { b.h = k.fx(3 + h2); p.y = CEIL; }
    else if (kind === 2) { b.h = k.fx(2); p.y = k.fx(4 + h2); }
    else {
      b.h = k.fx(2);
      const u = (ticks * 3 + i * 37) % 240, tri = u < 120 ? u : 240 - u;
      p.y = CEIL + k.div(k.fx(tri * 7), k.fx(120));
    }
  };
  const hit = (ap, ab, bp, bb) => ap.x < bp.x + bb.w && bp.x < ap.x + ab.w && ap.y < bp.y + bb.h && bp.y < ap.y + ab.h;
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const enter = w.on('enter') ? 1 : 0, pk = w.on('p') ? 1 : 0;
    const enterP = enter && !g.wasEnter, pP = pk && !g.wasP;
    g.wasEnter = enter; g.wasP = pk;
    const hid = w.ids.get('hero'), hp = w.get(hid, 'pos'), hb = w.get(hid, 'box');
    const L = ['l1', 'l2', 'l3', 'l4'].map((n) => w.get(w.ids.get(n), 'label'));
    const hud = w.get(w.ids.get('hud'), 'label'), hud2 = w.get(w.ids.get('hud2'), 'label');
    const bg = w.get(w.ids.get('bg'), 'sprite');
    const reset = () => {
      g.mode = 1; g.ticks = 0; g.dist = 0; g.coins = 0; g.vy = 0; g.newBest = 0;
      hp.y = k.fx(5);
      let j = 0;
      for (const id of w.query('obs')) w.get(id, 'obs').slot = j++;
      j = 0;
      for (const id of w.query('coinp')) w.get(id, 'coinp').slot = j++;
    };
    if (!g.init) {
      g.init = 1;
      reset(); g.mode = 0;
    }
    if (enterP && g.mode !== 1) reset();
    else if (pP && g.mode === 1) g.mode = 3;
    else if (pP && g.mode === 3) g.mode = 1;
    if (g.mode === 1) {
      g.ticks += 1;
      const sp = Math.min(k.fx(14), k.fx(6) + k.div(k.fx(g.ticks), k.fx(300)));
      g.dist += k.div(sp, k.fx(60));
      if (w.on('space')) g.vy -= k.div(k.fx(32), k.fx(60)); else g.vy += k.div(k.fx(22), k.fx(60));
      hp.y += k.div(g.vy, k.fx(60));
      if (hp.y < CEIL) { hp.y = CEIL; g.vy = 0; }
      if (hp.y > FLOOR) { hp.y = FLOOR; g.vy = 0; }
      let dead = false;
      for (const id of w.query('obs')) {
        const c = w.get(id, 'obs');
        place(w, id, false, g.dist, g.ticks);
        if (w.get(id, 'pos').x < k.fx(-2)) { c.slot += 4; place(w, id, false, g.dist, g.ticks); }
        if (hit(hp, hb, w.get(id, 'pos'), w.get(id, 'box'))) dead = true;
      }
      for (const id of w.query('coinp')) {
        const c = w.get(id, 'coinp');
        place(w, id, true, g.dist, g.ticks);
        if (w.get(id, 'pos').x < k.fx(-2)) { c.slot += 4; place(w, id, true, g.dist, g.ticks); }
        if (hit(hp, hb, w.get(id, 'pos'), w.get(id, 'box'))) { g.coins += 1; c.slot += 4; place(w, id, true, g.dist, g.ticks); }
      }
      if (dead) {
        g.mode = 2;
        const m = Math.trunc(g.dist / k.ONE);
        if (m > g.best) { g.best = m; g.newBest = 1; }
      }
    }
    const m = Math.trunc(g.dist / k.ONE);
    bg.color = COLORS[Math.trunc(m / 500) % COLORS.length];
    hud.text = g.mode === 0 ? ' ' : 'Distance: ' + m + ' m';
    hud2.text = g.mode === 0 ? ' ' : 'Coins: ' + g.coins;
    const T = (a, b, c, d) => { L[0].text = a; L[1].text = b; L[2].text = c; L[3].text = d; };
    if (g.mode === 0) T('THRUST RUNNER', 'Best: ' + g.best + ' m', 'Press Enter', ' ');
    else if (g.mode === 2) T('Run over', 'Distance: ' + m + ' m', 'Coins: ' + g.coins + '  Best: ' + g.best + ' m', g.newBest ? 'New best' : ' ');
    else if (g.mode === 3) T('Paused', ' ', ' ', ' ');
    else T(' ', ' ', ' ', ' ');
  });
};
