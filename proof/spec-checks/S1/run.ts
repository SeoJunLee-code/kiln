export default (k) => {
  const ints = ['mode','paused','pEnter','pP','dist','speed','vy','acc','seed','coins','best','newbest','time'];
  k.component('game', 'run state', ints.map((name) => ({ name, type: 'int', def: 0 })));
  k.component('ob', 'obstacle', [{ name: 'act', type: 'int', def: 0 }, { name: 'dir', type: 'int', def: 0 }]);
  const PAL = ['midnightblue', 'darkgreen', 'indigo', 'maroon'];
  const nextRand = (g) => { g.seed = (g.seed * 75 + 74) % 65537; return g.seed; };
  const park = (w, id) => { w.get(id, 'pos').x = k.fx(-20); w.get(id, 'ob').act = 0; w.get(id, 'ob').dir = 0; };
  const free = (w, tag) => { for (const id of w.match(tag)) if (!w.get(id, 'ob').act) return id; return -1; };
  const hit = (a, ab, b, bb) => a.x < b.x + bb.w && b.x < a.x + ab.w && a.y < b.y + bb.h && b.y < a.y + ab.h;
  const H = k.fx(9);
  const txt = (w, name, t) => { w.get(w.ids.get(name), 'label').text = t; };
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const hero = w.ids.get('hero');
    const hp = w.get(hero, 'pos'), hb = w.get(hero, 'box');
    const enter = w.on('enter') ? 1 : 0, pk = w.on('p') ? 1 : 0;
    const enterDown = enter && !g.pEnter, pDown = pk && !g.pP;
    g.pEnter = enter; g.pP = pk;
    if (enterDown && g.mode !== 1) {
      g.mode = 1; g.paused = 0; g.dist = 0; g.coins = 0; g.speed = k.fx(6); g.vy = 0; g.acc = k.fx(7);
      g.seed = 12345; g.newbest = 0; g.time = 0;
      hp.y = k.fx(4);
      for (const id of w.query('ob')) park(w, id);
    } else if (pDown && g.mode === 1) g.paused = g.paused ? 0 : 1;

    if (g.mode === 1 && !g.paused) {
      g.time++;
      // speed: +0.1 u/s per second up to 14
      if (g.speed < k.fx(14) && g.time % w.hz === 0) g.speed += k.fx(0.5);
      const step = Math.trunc(g.speed / w.hz);
      g.dist += step * 8;
      // hero
      if (w.on('space')) g.vy -= Math.trunc(k.fx(14) / w.hz); else g.vy += Math.trunc(k.fx(14) / w.hz);
      if (g.vy > k.fx(10)) g.vy = k.fx(10);
      if (g.vy < k.fx(-10)) g.vy = k.fx(-10);
      hp.y += Math.trunc(g.vy / w.hz);
      if (hp.y < 0) { hp.y = 0; g.vy = 0; }
      if (hp.y > H - hb.h) { hp.y = H - hb.h; g.vy = 0; }
      // spawn a column
      g.acc += step;
      if (g.acc >= k.fx(7)) {
        g.acc -= k.fx(7);
        const r = nextRand(g);
        const sw = r % 5 >= 3;
        const id = free(w, sw ? '#sweeper' : '#bar');
        if (id >= 0) {
          const p = w.get(id, 'pos'), b = w.get(id, 'box'), o = w.get(id, 'ob');
          const r2 = nextRand(g);
          p.x = k.fx(17); o.act = 1;
          if (sw) { p.y = k.fx(1) + (r2 % 40) * Math.trunc(k.fx(0.1)); o.dir = r2 % 2 ? 1 : -1; }
          else {
            const kind = r2 % 3;
            if (kind === 0) { b.h = k.fx(1.5) + (r2 % 35) * Math.trunc(k.fx(0.1)); p.y = H - b.h; }
            else if (kind === 1) { b.h = k.fx(1.5) + (r2 % 35) * Math.trunc(k.fx(0.1)); p.y = 0; }
            else { b.h = k.fx(1.5); p.y = k.fx(2.5) + (r2 % 26) * Math.trunc(k.fx(0.1)); }
          }
        }
        const cid = free(w, '#coin');
        if (cid >= 0) {
          const r3 = nextRand(g);
          const cp = w.get(cid, 'pos');
          cp.x = k.fx(20.5); cp.y = k.fx(1) + (r3 % 70) * Math.trunc(k.fx(0.1)); w.get(cid, 'ob').act = 1;
        }
      }
      // move & collide
      for (const id of w.query('ob')) {
        const o = w.get(id, 'ob');
        if (!o.act) continue;
        const p = w.get(id, 'pos'), b = w.get(id, 'box');
        p.x -= step;
        if (p.x < k.fx(-2)) { park(w, id); continue; }
        const isSweeper = w.match('#sweeper').includes(id);
        if (isSweeper) {
          p.y += o.dir * Math.trunc(k.fx(3) / w.hz);
          if (p.y < 0) { p.y = 0; o.dir = 1; }
          if (p.y > H - b.h) { p.y = H - b.h; o.dir = -1; }
        }
        if (hit(hp, hb, p, b)) {
          if (w.match('#coin').includes(id)) { g.coins++; park(w, id); }
          else g.mode = 2;
        }
      }
      if (g.mode === 2) {
        const m = Math.trunc(g.dist / k.ONE);
        if (m > g.best) { g.best = m; g.newbest = 1; }
      }
    }

    const m = Math.trunc(g.dist / k.ONE);
    w.get(w.ids.get('bg'), 'sprite').color = PAL[Math.trunc(m / 500) % PAL.length];
    const L = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
    let t = ['', '', '', '', '', ''];
    if (g.mode === 0) t = ['Thrust_Runner', 'Best_' + g.best, '', 'Press_Enter', '', ''];
    else if (g.mode === 2) t = ['Run_over', 'Distance_' + m, 'Coins_' + g.coins, 'Best_' + g.best, g.newbest ? 'New_best' : '', 'Press_Enter'];
    else if (g.paused) t = ['Paused', '', '', '', '', ''];
    L.forEach((n, i) => txt(w, n, t[i]));
    txt(w, 'hud_dist', g.mode === 0 ? '' : 'Distance_' + m + '_m');
    txt(w, 'hud_coins', g.mode === 0 ? '' : 'Coins_' + g.coins);
  });
};
