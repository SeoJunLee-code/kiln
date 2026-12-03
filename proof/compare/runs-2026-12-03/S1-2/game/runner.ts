// Thrust runner: all rules in one script. Fixed-point only, no randomness (level comes from a hash of the segment number).
export default (k: any): void => {
  const ONE: number = k.ONE;
  const fxi = (n: number): number => k.fx(n);
  k.component('game', 'run state', [
    { name: 'st', type: 'int', def: 0 },      // 0 title 1 run 2 over 3 paused
    { name: 'dist', type: 'fx', def: 0 },
    { name: 'speed', type: 'fx', def: 0 },
    { name: 'vy', type: 'fx', def: 0 },
    { name: 'coins', type: 'int', def: 0 },
    { name: 'best', type: 'int', def: 0 },
    { name: 'isnew', type: 'int', def: 0 },
    { name: 't', type: 'int', def: 0 },
    { name: 'seg', type: 'int', def: 0 },
    { name: 'uid', type: 'int', def: 0 },
    { name: 'pe', type: 'int', def: 0 },
    { name: 'pp', type: 'int', def: 0 },
  ]);
  k.component('obj', 'obstacle or coin', [
    { name: 'kind', type: 'int', def: 0 },   // 0 bar 1 sweeper 2 coin
    { name: 'wx', type: 'fx', def: 0 },
    { name: 'ph', type: 'int', def: 0 },
  ]);

  const START = 7, MAXS = 16, SEGW = 18, CEIL = 2, FLOOR = 16, PX = 4;
  const palette = ['#1b2a49', '#3b1f4a', '#14473f', '#5a3a14'];

  const hash = (s: number): number => {
    let h = Math.imul(s + 1, 0x9e3779b1) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return h;
  };

  const setText = (w: any, name: string, text: string): void => {
    const id = w.ids.get(name);
    if (id === undefined) return;
    w.get(id, 'label').text = text;
  };

  const make = (w: any, g: any, kind: number, x: number, y: number, bw: number, bh: number, color: string, ph: number): void => {
    g.uid++;
    const id = w.spawn('ob' + g.uid);
    w.add(id, 'pos', { x: 0, y: fxi(y), z: 0 });
    w.add(id, 'box', { w: fxi(bw), h: fxi(bh), d: ONE });
    w.add(id, 'sprite', { glyph: kind === 2 ? 'o' : '#', color, image: '', mesh: '' });
    w.add(id, 'obj', { kind, wx: x, ph });
  };

  const genSeg = (w: any, g: any): void => {
    const s = g.seg++;
    const wx = fxi(36 + s * SEGW);
    const h = hash(s);
    const kind = s === 0 ? 4 : h % 6;
    const v = (h >>> 8) % 3, u = (h >>> 8) % 4, c = (h >>> 8) % 9;
    if (kind === 0 || kind === 5) {
      const bh = 3 + v;
      make(w, g, 0, wx, FLOOR - bh, 2, bh, 'crimson', 0);
      if (kind === 5) for (let i = 0; i < 3; i++) make(w, g, 2, wx + fxi(i * 1.5 - 0.5 + 0.1), FLOOR - bh - 2.5, 0.8, 0.8, 'gold', 0);
    } else if (kind === 1) {
      make(w, g, 0, wx, CEIL, 2, 3 + v, 'crimson', 0);
    } else if (kind === 2) {
      make(w, g, 0, wx, 6 + u, 2, 3, 'crimson', 0);
    } else if (kind === 3) {
      make(w, g, 1, wx, CEIL, 2, 3, 'orange', h % 150);
    } else {
      for (let i = 0; i < 4; i++) make(w, g, 2, wx + fxi(i * 1.5), 4 + c, 0.8, 0.8, 'gold', 0);
    }
  };

  const startRun = (w: any, g: any): void => {
    for (const id of w.query('obj')) w.despawn(id);
    g.st = 1; g.dist = 0; g.speed = fxi(START); g.vy = 0; g.coins = 0; g.isnew = 0; g.t = 0; g.seg = 0;
    const p = w.ids.get('player');
    const pp = w.get(p, 'pos');
    pp.x = fxi(PX); pp.y = fxi(FLOOR - 1);
  };

  const hit = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean =>
    ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

  k.system((w: any) => {
    const gid = w.ids.get('game');
    if (gid === undefined) return;
    const g = w.get(gid, 'game');
    const enter = w.on('enter') ? 1 : 0, pk = w.on('b') ? 1 : 0;
    const enterEdge = enter && !g.pe, pEdge = pk && !g.pp;
    g.pe = enter; g.pp = pk;

    if ((g.st === 0 || g.st === 2) && enterEdge) startRun(w, g);
    else if (g.st === 1 && pEdge) g.st = 3;
    else if (g.st === 3 && pEdge) g.st = 1;

    if (g.st === 1) {
      g.t++;
      const sp = Math.min(fxi(MAXS), fxi(START) + Math.trunc(g.dist / 100));
      g.speed = sp;
      g.dist += Math.trunc(sp / 60);
      // player
      const pid = w.ids.get('player');
      const pos = w.get(pid, 'pos');
      if (w.on('a')) g.vy -= Math.trunc(fxi(42) / 60); else g.vy += Math.trunc(fxi(30) / 60);
      const lim = fxi(13);
      if (g.vy > lim) g.vy = lim;
      if (g.vy < -lim) g.vy = -lim;
      pos.y += Math.trunc(g.vy / 60);
      if (pos.y <= fxi(CEIL)) { pos.y = fxi(CEIL); if (g.vy < 0) g.vy = 0; }
      if (pos.y >= fxi(FLOOR - 1)) { pos.y = fxi(FLOOR - 1); if (g.vy > 0) g.vy = 0; }
      // level
      while (36 + g.seg * SEGW < Math.trunc(g.dist / ONE) + 44) genSeg(w, g);
      let dead = false;
      const pbox = w.get(pid, 'box');
      for (const id of w.query('obj', 'pos', 'box')) {
        const o = w.get(id, 'obj'), op = w.get(id, 'pos'), ob = w.get(id, 'box');
        op.x = o.wx - g.dist;
        if (o.kind === 1) {
          const P = 150, ph = (g.t + o.ph) % P, tri = ph < P / 2 ? ph : P - ph;
          op.y = fxi(CEIL) + Math.trunc((fxi(FLOOR - CEIL - 3) * tri) / (P / 2));
        }
        if (op.x < fxi(-6)) { w.despawn(id); continue; }
        if (hit(pos.x, pos.y, pbox.w, pbox.h, op.x, op.y, ob.w, ob.h)) {
          if (o.kind === 2) { g.coins++; w.despawn(id); } else dead = true;
        }
      }
      if (dead) {
        g.st = 2;
        const m = Math.trunc(g.dist / ONE);
        if (m > g.best) { g.best = m; g.isnew = 1; }
      }
    }

    // background colour every 500 m
    const bg = w.ids.get('bg');
    w.get(bg, 'sprite').color = palette[Math.trunc(g.dist / ONE / 500) % palette.length];

    // texts
    const m = Math.trunc(g.dist / ONE);
    const run = g.st !== 0;
    setText(w, 'hud_dist', run ? 'Distance:_' + m + '_m' : '');
    setText(w, 'hud_coins', run ? 'Coins:_' + g.coins : '');
    setText(w, 'title', g.st === 0 ? 'THRUST_RUNNER' : '');
    setText(w, 'title_best', g.st === 0 ? 'Best:_' + g.best + '_m' : '');
    setText(w, 'title_enter', g.st === 0 ? 'Press_Enter' : '');
    setText(w, 'p_over', g.st === 2 ? 'Run_over' : '');
    setText(w, 'p_dist', g.st === 2 ? 'Distance:_' + m + '_m' : '');
    setText(w, 'p_coins', g.st === 2 ? 'Coins:_' + g.coins : '');
    setText(w, 'p_best', g.st === 2 ? 'Best:_' + g.best + '_m' : '');
    setText(w, 'p_new', g.st === 2 && g.isnew ? 'New_best' : '');
    setText(w, 'p_enter', g.st === 2 ? 'Press_Enter' : '');
    setText(w, 'paused', g.st === 3 ? 'Paused' : '');
  });
};
