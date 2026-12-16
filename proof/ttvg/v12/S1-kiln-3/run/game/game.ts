export default (k) => {
  const ints = (names) => names.map((name) => ({ name, type: 'int', def: 0 }));
  k.component('game', 'run state', ints(['mode', 'paused', 'enterWas', 'pWas', 'dist', 'coins', 'best', 'newBest', 'seed', 'nextX', 'vy']));
  k.component('item', 'obstacle or coin', [{ name: 'kind', type: 'int', def: 0 }, { name: 'dir', type: 'int', def: 0 }]);
  const COLORS = ['#1b2a41', '#24452f', '#46284a', '#4a3a1c'];
  const FLOOR = 9;

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const enter = w.on('enter') ? 1 : 0;
    const pr = w.on('p') ? 1 : 0;
    const enterPress = enter && !g.enterWas;
    const pPress = pr && !g.pWas;
    g.enterWas = enter;
    g.pWas = pr;

    const hid = w.ids.get('hero');
    const hp = w.get(hid, 'pos'), hb = w.get(hid, 'box');
    const next = () => { g.seed = (g.seed * 75 + 74) % 65537; return g.seed; };

    if (enterPress && g.mode !== 1) {
      g.mode = 1; g.paused = 0; g.dist = 0; g.coins = 0; g.newBest = 0;
      g.seed = 1234; g.nextX = k.fx(16); g.vy = 0;
      hp.y = k.fx(4);
      for (const id of w.query('item')) w.get(id, 'pos').x = k.fx(-10);
    } else if (pPress && g.mode === 1) {
      g.paused = g.paused ? 0 : 1;
    }

    const running = g.mode === 1 && !g.paused;
    let speed = 0;
    if (running) {
      const metres = Math.trunc(g.dist / k.ONE);
      const extra = Math.min(Math.trunc(g.dist / 40), k.fx(8));
      speed = Math.trunc((k.fx(6) + extra) / 60);
      g.dist += speed;
      g.nextX -= speed;
      if (g.nextX < k.fx(16)) g.nextX = k.fx(16);

      // hero
      if (w.on('space') || w.on('a')) g.vy -= k.fx(0.0125); else g.vy += k.fx(0.007);
      if (g.vy > k.fx(0.16)) g.vy = k.fx(0.16);
      if (g.vy < k.fx(-0.16)) g.vy = k.fx(-0.16);
      hp.y += g.vy;
      if (hp.y < 0) { hp.y = 0; g.vy = 0; }
      if (hp.y > k.fx(FLOOR) - hb.h) { hp.y = k.fx(FLOOR) - hb.h; g.vy = 0; }

      for (const id of w.query('item')) {
        const t = w.get(id, 'item'), p = w.get(id, 'pos'), b = w.get(id, 'box');
        p.x -= speed;
        if (t.kind === 1) {
          p.y += t.dir * k.fx(0.05);
          if (p.y < 0) { p.y = 0; t.dir = 1; }
          if (p.y > k.fx(FLOOR) - b.h) { p.y = k.fx(FLOOR) - b.h; t.dir = -1; }
        }
        if (p.x < k.fx(-3)) {
          // recycle
          p.x = g.nextX;
          g.nextX += k.fx(16) + (next() % 4000) * Math.trunc(k.ONE / 1000);
          const r = next();
          if (t.kind === 0) {
            const v = r % 3;
            if (v === 0) { b.h = k.fx(2) + (next() % 2000) * Math.trunc(k.ONE / 1000); p.y = k.fx(FLOOR) - b.h; }
            else if (v === 1) { b.h = k.fx(2) + (next() % 2000) * Math.trunc(k.ONE / 1000); p.y = 0; }
            else { b.h = k.fx(1.5); p.y = k.fx(2) + (next() % 3500) * Math.trunc(k.ONE / 1000); }
          } else if (t.kind === 1) {
            p.y = (r % 6) * k.ONE;
            t.dir = next() % 2 ? 1 : -1;
          } else {
            p.y = k.fx(1) + (r % 6500) * Math.trunc(k.ONE / 1000);
          }
        }
        // collision
        if (p.x < hp.x + hb.w && hp.x < p.x + b.w && p.y < hp.y + hb.h && hp.y < p.y + b.h) {
          if (t.kind === 2) { g.coins += 1; p.x = k.fx(-10); }
          else g.mode = 2;
        }
      }
      if (g.mode === 2) {
        const m = Math.trunc(g.dist / k.ONE);
        if (m > g.best) { g.best = m; g.newBest = 1; }
      }
    }

    const m = Math.trunc(g.dist / k.ONE);
    const set = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    const playing = g.mode === 1;
    const over = g.mode === 2;
    const title = g.mode === 0;
    set('t1', title ? 'THRUST_RUNNER' : '_');
    set('t2', title ? 'Best_' + g.best + '_m' : '_');
    set('t3', title ? 'Press_Enter' : '_');
    set('d1', title ? '_' : 'Distance_' + m + '_m');
    set('d2', title ? '_' : 'Coins_' + g.coins);
    set('o1', over ? 'Run_over' : (playing && g.paused ? 'Paused' : '_'));
    set('o2', over ? 'Distance_' + m + '_m' : '_');
    set('o3', over ? 'Coins_' + g.coins : '_');
    set('o4', over ? 'Best_' + g.best + '_m' : '_');
    set('o5', over && g.newBest ? 'New_best' : '_');
    set('o6', over ? 'Press_Enter' : '_');
    w.get(w.ids.get('bg'), 'sprite').color = COLORS[Math.trunc(m / 500) % COLORS.length];
  });
};
