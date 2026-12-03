export default (k) => {
  const F = ['mode','tick','scroll','py','vy','coins','best','newbest','pe','pp','g0','g1','g2','g3','g4','g5'];
  k.component('game', 'run state', F.map((n) => ({ name: n, type: 'int', def: 0 })));
  const SP = 18000, X0 = 30000, N = 6, PX = 3000, PS = 800, FLOOR = 11000, CEIL = 1000;
  const COLORS = ['#2a3b6e', '#2e6e4a', '#6e3a2e', '#5a2e6e'];
  const f = (m) => Math.floor((m * k.ONE) / 1000);
  const hash = (n) => ((n * 7919 + 13) * (n * 104729 + 7)) % 1013;
  const kindOf = (n) => (n < 3 ? [0, 3, 1][n] : hash(n) % 4);

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const enter = w.on('enter') ? 1 : 0;
    const pressE = enter && !g.pe; g.pe = enter;
    const pb = w.on('b') ? 1 : 0;
    const pressP = pb && !g.pp; g.pp = pb;
    const set = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    const place = (name, x, y, bw, bh) => {
      const id = w.ids.get(name);
      const p = w.get(id, 'pos'); p.x = f(x); p.y = f(y);
      const b = w.get(id, 'box'); b.w = f(bw); b.h = f(bh);
      return id;
    };
    const hit = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

    if (g.mode !== 1 && pressE && g.mode !== 3) {
      g.mode = 1; g.tick = 0; g.scroll = 0; g.py = FLOOR - PS; g.vy = 0; g.coins = 0; g.newbest = 0;
      for (let j = 0; j < N; j++) g['g' + j] = 0;
    } else if (g.mode === 1 && pressP) {
      g.mode = 3;
    } else if (g.mode === 3 && pressP) {
      g.mode = 1;
    }

    let over = false;
    if (g.mode === 1) {
      const held = w.on('a') || w.on('up');
      g.vy += held ? -14 : 7;
      if (g.vy > 220) g.vy = 220;
      if (g.vy < -220) g.vy = -220;
      g.py += g.vy;
      if (g.py < CEIL) { g.py = CEIL; g.vy = 0; }
      if (g.py > FLOOR - PS) { g.py = FLOOR - PS; g.vy = 0; }
      const sp = Math.min(280, 130 + Math.floor(Math.floor(g.scroll / 1000) / 6));
      g.scroll += sp; g.tick += 1;
    }
    const m = Math.floor(g.scroll / 1000);

    // layout of the pooled obstacles and coins; collisions only while running
    const k0 = Math.max(0, Math.floor((g.scroll - 10000 - X0 + SP - 1) / SP));
    for (let j = 0; j < N; j++) {
      const n = k0 + ((((j - k0) % N) + N) % N);
      const h = hash(n);
      const kind = kindOf(n);
      const sx = X0 + n * SP - g.scroll;
      let y, bw, bh, col;
      if (kind === 0) { bw = 1500; bh = 3000 + (Math.floor(h / 4) % 3) * 1000; y = FLOOR - bh; col = '#e0a030'; }
      else if (kind === 1) { bw = 1500; bh = 3000 + (Math.floor(h / 4) % 3) * 1000; y = CEIL; col = '#e0a030'; }
      else if (kind === 2) { bw = 1500; bh = 2500; y = 4500 + (h % 2) * 500; col = '#d0d0d0'; }
      else {
        bw = 1000; bh = 3000; col = '#ff4060';
        const u = (g.tick * 100 + ((n * 3100) % 14000)) % 14000;
        y = CEIL + (u < 7000 ? u : 14000 - u);
      }
      place('ob' + j, sx, y, bw, bh);
      w.get(w.ids.get('ob' + j), 'sprite').color = col;
      if (g.mode === 1 && hit(PX + 80, g.py + 80, PS - 160, PS - 160, sx, y, bw, bh)) over = true;

      const cx = sx + 7000, cy = 2000 + ((h * 37) % 7000);
      const taken = g['g' + j] === n + 1;
      place('co' + j, cx, taken ? -20000 : cy, 600, 600);
      if (g.mode === 1 && !taken && hit(PX + 80, g.py + 80, PS - 160, PS - 160, cx, cy, 600, 600)) {
        g['g' + j] = n + 1; g.coins += 1;
        w.emit('coin');
      }
    }
    if (over) {
      g.mode = 2;
      if (m > g.best) { g.best = m; g.newbest = 1; }
    }

    place('player', PX, g.py, PS, PS);
    const bgc = COLORS[Math.floor(m / 500) % COLORS.length];
    w.get(w.ids.get('bg'), 'sprite').color = bgc;

    set('hud', g.mode === 0 ? '_' : 'Distance_' + m + '_m');
    set('hudc', g.mode === 0 ? '_' : 'Coins_' + g.coins);
    let l1 = '_', l2 = '_', l3 = '_', l4 = '_', l5 = '_', l6 = '_';
    if (g.mode === 0) { l1 = 'THRUST_RUNNER'; l2 = 'Best_' + g.best + '_m'; l6 = 'Press_Enter'; }
    else if (g.mode === 3) { l1 = 'Paused'; }
    else if (g.mode === 2) {
      l1 = 'Run_over'; l2 = 'Distance_' + m + '_m'; l3 = 'Coins_' + g.coins; l4 = 'Best_' + g.best + '_m';
      l5 = g.newbest ? 'New_best' : '_'; l6 = 'Press_Enter';
    }
    set('m1', l1); set('m2', l2); set('m3', l3); set('m4', l4); set('m5', l5); set('m6', l6);
  });
};
