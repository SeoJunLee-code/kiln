export default (k) => {
  const F = (n) => k.fx(n);
  k.component('game', 'run state', ['mode', 'paused', 'wasP', 'wasE', 't', 'dist', 'coins', 'best', 'nb', 'seed', 'spawn', 'vy', 'metres'].map((name) => ({ name, type: 'int', def: 0 })));
  k.component('sw', 'sweeper dir', [{ name: 'dir', type: 'int', def: 1 }]);
  const COLORS = ['#1d2b53', '#4a1f4a', '#0f4c3a', '#5a2d0c'];
  const rnd = (g) => { g.seed = (Math.imul(g.seed, 1664525) + 1013904223) >>> 0; return g.seed >>> 8; };
  const hit = (p, b, q, c) => p.x < q.x + c.w && q.x < p.x + b.w && p.y < q.y + c.h && q.y < p.y + b.h;
  const setText = (w, name, t) => { w.get(w.ids.get(name), 'label').text = t; };
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const hid = w.ids.get('hero');
    const hp = w.get(hid, 'pos'), hb = w.get(hid, 'box');
    const pressP = w.on('p') && !g.wasP; g.wasP = w.on('p') ? 1 : 0;
    const pressE = w.on('enter') && !g.wasE; g.wasE = w.on('enter') ? 1 : 0;
    const pool = [...w.match('#bar'), ...w.match('#sweeper'), ...w.match('#coin')];
    if (pressE && g.mode !== 1) {
      g.mode = 1; g.paused = 0; g.t = 0; g.dist = 0; g.coins = 0; g.nb = 0; g.vy = 0; g.metres = 0;
      g.seed = 12345; g.spawn = F(24);
      hp.x = F(3); hp.y = F(4.6);
      for (const id of pool) w.get(id, 'pos').x = F(-20);
    } else if (g.mode === 1 && pressP) {
      g.paused = g.paused ? 0 : 1;
    }
    if (g.mode === 1 && !g.paused) {
      g.t += 1;
      const speed = F(5) + Math.min(F(5), Math.trunc((g.t * k.ONE) / 600));
      const dx = Math.trunc(speed / w.hz);
      g.dist += dx;
      g.metres = Math.trunc(g.dist / k.ONE);
      // hero
      const acc = w.on('space') ? -F(20) : F(12);
      g.vy += Math.trunc(acc / w.hz);
      if (g.vy > F(6)) g.vy = F(6);
      if (g.vy < -F(6)) g.vy = -F(6);
      hp.y += Math.trunc(g.vy / w.hz);
      if (hp.y < 0) { hp.y = 0; g.vy = 0; }
      if (hp.y > F(10) - hb.h) { hp.y = F(10) - hb.h; g.vy = 0; }
      // scroll
      for (const id of pool) { const p = w.get(id, 'pos'); if (p.x > F(-10)) p.x -= dx; else p.x = F(-20); }
      g.spawn -= dx;
      const free = (tag) => w.match(tag).find((id) => w.get(id, 'pos').x <= F(-10));
      while (g.spawn < F(24)) {
        const r = rnd(g);
        const kind = r % 4; // 0..2 bars, 3 sweeper
        let id;
        if (kind === 3) id = free('#sweeper'); else id = free('#bar');
        if (id !== undefined) {
          const p = w.get(id, 'pos'), b = w.get(id, 'box');
          p.x = g.spawn;
          const r2 = rnd(g);
          if (kind === 0) { b.w = F(1); b.h = F(1 + (r2 % 2)); p.y = F(10) - b.h; }
          else if (kind === 1) { b.w = F(1); b.h = F(1 + (r2 % 2)); p.y = 0; }
          else if (kind === 2) { b.w = F(1); b.h = F(1.5); p.y = F(2.5) + F(r2 % 4); }
          else { b.w = F(1); b.h = F(2); p.y = F(r2 % 8); w.get(id, 'sw').dir = (r2 & 1) ? 1 : -1; }
        }
        const cid = free('#coin');
        if (cid !== undefined) {
          const p = w.get(cid, 'pos');
          p.x = g.spawn + F(6); p.y = F(1) + F(rnd(g) % 7);
        }
        g.spawn += F(12);
      }
      // sweepers
      for (const id of w.match('#sweeper')) {
        const p = w.get(id, 'pos'), b = w.get(id, 'box'), s = w.get(id, 'sw');
        if (p.x > F(-10)) {
          p.y += s.dir * Math.trunc(F(2) / w.hz);
          if (p.y < 0) { p.y = 0; s.dir = 1; }
          if (p.y > F(10) - b.h) { p.y = F(10) - b.h; s.dir = -1; }
        }
      }
      // collisions
      for (const id of [...w.match('#bar'), ...w.match('#sweeper')]) {
        const p = w.get(id, 'pos');
        if (p.x > F(-10) && hit(hp, hb, p, w.get(id, 'box'))) g.mode = 2;
      }
      for (const id of w.match('#coin')) {
        const p = w.get(id, 'pos');
        if (p.x > F(-10) && hit(hp, hb, p, w.get(id, 'box'))) { p.x = F(-20); g.coins += 1; }
      }
      if (g.mode === 2) {
        if (g.metres > g.best) { g.best = g.metres; g.nb = 1; }
      }
    }
    // view
    const bg = w.get(w.ids.get('bg'), 'sprite');
    bg.color = COLORS[Math.trunc(g.metres / 500) % COLORS.length];
    let l = ['', '', '', '', '', ''];
    if (g.mode === 0) l = ['Thrust_Runner', 'Best_' + g.best + '_m', 'Press_Enter', '', '', ''];
    else if (g.mode === 2) l = ['Run_over', 'Distance_' + g.metres + '_m', 'Coins_' + g.coins, 'Best_' + g.best + '_m', g.nb ? 'New_best' : '', 'Press_Enter'];
    else if (g.paused) l = ['Paused', '', '', '', '', ''];
    for (let i = 0; i < 6; i++) setText(w, 'ui' + (i + 1), l[i]);
    setText(w, 'hudd', g.mode === 0 ? '' : 'Distance_' + g.metres + '_m');
    setText(w, 'hudc', g.mode === 0 ? '' : 'Coins_' + g.coins);
  });
};
