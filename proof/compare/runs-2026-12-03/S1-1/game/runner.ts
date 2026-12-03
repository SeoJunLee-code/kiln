export default (k) => {
  k.component('g', 'run state', [
    { name: 'mode', type: 'int', def: 0 },
    { name: 'dist', type: 'int', def: 0 },
    { name: 'rt', type: 'int', def: 0 },
    { name: 'py', type: 'int', def: 15000 },
    { name: 'vy', type: 'int', def: 0 },
    { name: 'coins', type: 'int', def: 0 },
    { name: 'best', type: 'int', def: 0 },
    { name: 'nb', type: 'int', def: 0 },
    { name: 'ep', type: 'int', def: 0 },
    { name: 'pp', type: 'int', def: 0 },
  ]);
  k.component('seg', 'obstacle or coin', [
    { name: 'k', type: 'int', def: 0 },
    { name: 'kind', type: 'int', def: 0 },
    { name: 'wx', type: 'int', def: 0 },
    { name: 'wy', type: 'int', def: 0 },
    { name: 'got', type: 'int', def: 0 },
  ]);
  const toFx = (m) => k.div(k.fx(m), k.fx(1000));
  const BG = ['#1b2a49', '#4a1c4a', '#124a3c', '#5a3a12'];
  const GRAV = 25000, THRUST = 55000, VMAX = 14000, H = 16000, PS = 1000, PX = 4000;
  const hash = (n) => ((n + 1) * 2654435761) % 4294967296;
  const setPos = (w, id, x, y) => { const p = w.get(id, 'pos'); p.x = toFx(x); p.y = toFx(y); };
  const setBox = (w, id, bw, bh) => { const b = w.get(id, 'box'); b.w = toFx(bw); b.h = toFx(bh); };
  const setText = (w, id, t) => { w.get(id, 'label').text = t; };
  const setColor = (w, id, c) => { w.get(id, 'sprite').color = c; };

  // set up segment slot i for segment number sk (wall entity and coin entity)
  const initSeg = (w, i, sk) => {
    const wall = w.ids.get('wall' + i), coin = w.ids.get('coin' + i);
    const h = hash(sk);
    const kind = sk < 4 ? sk % 4 : (h >>> 16) % 4;
    const wx = 24000 + 16000 * sk;
    const hh = 4000 + ((h >>> 8) % 5) * 1000;
    const s = w.get(wall, 'seg');
    s.k = sk; s.kind = kind; s.wx = wx; s.got = 0;
    if (kind === 0) { s.wy = H - hh; setBox(w, wall, 2000, hh); setColor(w, wall, '#d9534f'); }
    else if (kind === 1) { s.wy = 0; setBox(w, wall, 2000, hh); setColor(w, wall, '#d9534f'); }
    else if (kind === 2) { s.wy = 5000 + ((h >>> 12) % 3) * 1000; setBox(w, wall, 2000, 3000); setColor(w, wall, '#f0ad4e'); }
    else { s.wy = 0; setBox(w, wall, 1000, 3000); setColor(w, wall, '#e83e8c'); }
    const c = w.get(coin, 'seg');
    c.k = sk; c.kind = 4; c.wx = wx + 8000; c.wy = 2000 + ((h >>> 4) % 11) * 1000; c.got = 0;
  };
  const hideAll = (w) => {
    for (let i = 0; i < 4; i++) {
      setPos(w, w.ids.get('wall' + i), -10000, -10000);
      setPos(w, w.ids.get('coin' + i), -10000, -10000);
    }
  };
  const overlap = (ax, ay, aw, ah, bx, by, bw, bh) =>
    ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'g');
    const T = (n) => w.ids.get(n);
    const enter = w.on('enter') ? 1 : 0;
    const pk = (w.on('p') || w.on('b')) ? 1 : 0;
    const enterEdge = enter && !g.ep, pEdge = pk && !g.pp;
    g.ep = enter; g.pp = pk;

    if (g.mode === 0 || g.mode === 2) {
      if (enterEdge) {
        g.mode = 1; g.dist = 0; g.rt = 0; g.py = H - PS; g.vy = 0; g.coins = 0; g.nb = 0;
        for (let i = 0; i < 4; i++) initSeg(w, i, i);
      }
    } else if (g.mode === 3) {
      if (pEdge) g.mode = 1;
    } else if (g.mode === 1) {
      if (pEdge) g.mode = 3;
      else {
        const distU = Math.trunc(g.dist / 60000);
        const speed = 6000 + Math.min(8000, distU * 10);
        g.dist += speed; g.rt += 1;
        const off = Math.trunc(g.dist / 60);
        // player
        const held = w.on('a');
        g.vy += Math.trunc((held ? -THRUST : GRAV) / 60);
        if (g.vy > VMAX) g.vy = VMAX;
        if (g.vy < -VMAX) g.vy = -VMAX;
        g.py += Math.trunc(g.vy / 60);
        if (g.py < 0) { g.py = 0; g.vy = 0; }
        if (g.py > H - PS) { g.py = H - PS; g.vy = 0; }
        // obstacles
        let dead = false;
        for (let i = 0; i < 4; i++) {
          const wall = T('wall' + i), coin = T('coin' + i);
          const s = w.get(wall, 'seg'), c = w.get(coin, 'seg');
          const bx = s.wx - off;
          let by = s.wy;
          if (s.kind === 3) {
            const p = (g.rt * 100 + s.k * 5000) % 26000;
            by = p < 13000 ? p : 26000 - p;
          }
          const bw = Math.trunc(w.get(wall, 'box').w / (k.ONE / 1000) );
          const bh = Math.trunc(w.get(wall, 'box').h / (k.ONE / 1000) );
          setPos(w, wall, bx, by);
          if (overlap(PX + 100, g.py + 100, PS - 200, PS - 200, bx, by, bw, bh)) dead = true;
          const cx = c.wx - off;
          if (!c.got && overlap(PX, g.py, PS, PS, cx + 100, c.wy + 100, 800, 800)) { c.got = 1; g.coins += 1; w.emit('coin'); }
          setPos(w, coin, cx, c.got ? -10000 : c.wy);
          if (cx < -2000) { initSeg(w, i, s.k + 4); }
        }
        if (dead) {
          g.mode = 2;
          const m = Math.trunc(g.dist / 60000);
          if (m > g.best) { g.best = m; g.nb = 1; }
          w.emit('over');
        }
      }
    }
    if (g.mode === 0) hideAll(w);

    // view
    const m = Math.trunc(g.dist / 60000);
    setPos(w, T('hero'), PX, g.py);
    setColor(w, T('bg'), BG[Math.trunc(m / 500) % 4]);
    setText(w, T('hud_d'), g.mode === 0 ? '_' : 'Distance:_' + m + '_m');
    setText(w, T('hud_c'), g.mode === 0 ? '_' : 'Coins:_' + g.coins);
    let a = '_', b = '_', c = '_', d = '_';
    if (g.mode === 0) { a = 'THRUST_RUNNER'; b = 'Best:_' + g.best + '_m'; c = 'Press_Enter'; }
    else if (g.mode === 2) {
      a = 'Run_over'; b = 'Distance:_' + m + '_m'; c = 'Coins:_' + g.coins; d = 'Best:_' + g.best + '_m' + (g.nb ? '___New_best' : '');
    } else if (g.mode === 3) a = 'Paused';
    setText(w, T('t1'), a); setText(w, T('t2'), b); setText(w, T('t3'), c); setText(w, T('t4'), d);
    if (g.mode === 2) setText(w, T('t5'), 'Press_Enter'); else setText(w, T('t5'), '_');
  });
};
