export default (k) => {
  k.component('game', 'run state', [{ name: 'mode', type: 'int', def: 0 }, { name: 'paused', type: 'int', def: 0 }, { name: 'wasa', type: 'int', def: 0 }, { name: 'wasb', type: 'int', def: 0 }, { name: 'dist', type: 'int', def: 0 }, { name: 'rt', type: 'int', def: 0 }, { name: 'coins', type: 'int', def: 0 }, { name: 'best', type: 'int', def: 0 }, { name: 'isbest', type: 'int', def: 0 }, { name: 'vy', type: 'int', def: 0 }, { name: 'coinmask', type: 'int', def: 0 }]);
  k.component('ob', 'slot', [{ name: 'n', type: 'int', def: 0 }, { name: 'kind', type: 'int', def: 4 }]);
  const ONE = k.ONE;
  const fx = (v) => Math.trunc(v * ONE);
  const T = 1, B = 13, SP = 16, SLOTS = 6, HX = 4;
  const COLORS = ['#1b2a41', '#2e4a2b', '#4a2b3e', '#4a3f1b'];
  const hash = (n) => (Math.imul(n + 7, 2654435761) >>> 0) >>> 5;

  // put column n into slot s (pos by dist)
  const place = (w, s, n, dist, rt) => {
    const h = hash(n);
    const ob = w.get(w.ids.get('ob' + s), 'ob');
    const co = w.ids.get('coin' + s);
    ob.n = n;
    ob.kind = n < 1 ? 4 : Math.trunc(h / 16) % 4;
  };
  const layout = (w, s, dist, rt) => {
    const id = w.ids.get('ob' + s);
    const ob = w.get(id, 'ob');
    const p = w.get(id, 'pos'), b = w.get(id, 'box'), sp = w.get(id, 'sprite');
    const n = ob.n, h = hash(n);
    const wx = fx(30 + n * SP) - dist;
    p.x = wx;
    b.w = fx(1.5);
    if (ob.kind === 0) { const hh = 3 + (h % 4); b.h = fx(hh); p.y = fx(B - hh); sp.color = '#d0453a'; }
    else if (ob.kind === 1) { const hh = 3 + (h % 4); b.h = fx(hh); p.y = fx(T); sp.color = '#d0453a'; }
    else if (ob.kind === 2) { b.h = fx(2); p.y = fx(T + 4 + (h % 3)); sp.color = '#e0a030'; }
    else if (ob.kind === 3) {
      b.h = fx(2); b.w = fx(1);
      const ph = (rt + n * 23) % 150; const tri = ph < 75 ? ph : 150 - ph;
      p.y = fx(T) + Math.trunc(fx(10) * tri / 75); sp.color = '#c040d0';
    } else { b.h = fx(1); p.y = fx(T); p.x = fx(100); }
  };
  const hit = (ap, ab, bp, bb) => ap.x < bp.x + bb.w && bp.x < ap.x + ab.w && ap.y < bp.y + bb.h && bp.y < ap.y + ab.h;

  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'game');
    const enter = w.on('enter') && !g.wasa; g.wasa = w.on('enter') ? 1 : 0;
    const pb = w.on('b') && !g.wasb; g.wasb = w.on('b') ? 1 : 0;
    const hid = w.ids.get('hero');
    const hp = w.get(hid, 'pos'), hb = w.get(hid, 'box');
    const set = (nm, t) => { w.get(w.ids.get(nm), 'label').text = t; };

    if (g.mode !== 1 && enter) {
      g.mode = 1; g.paused = 0; g.dist = 0; g.rt = 0; g.coins = 0; g.vy = 0; g.isbest = 0;
      hp.y = fx(6); hp.x = fx(HX);
      for (let s = 0; s < SLOTS; s++) { const ob = w.get(w.ids.get('ob' + s), 'ob'); ob.n = s; ob.kind = s < 1 ? 4 : Math.trunc(hash(s) / 16) % 4; }
      for (let s = 0; s < SLOTS; s++) { const cp = w.get(w.ids.get('coin' + s), 'pos'); cp.x = fx(100); }
      // coins: coin slot s tracks column of ob s; coin flag in cstate
      g.coinmask = 0;
    } else if (g.mode === 1 && pb) {
      g.paused = g.paused ? 0 : 1;
    }

    if (g.mode === 1 && !g.paused) {
      g.rt += 1;
      const spd = Math.min(20, 8 + Math.trunc(g.rt / 200));
      g.dist += Math.trunc(fx(spd) / 60);
      // vertical
      const up = w.on('a');
      const acc = up ? -Math.trunc(fx(45) / 3600) : Math.trunc(fx(30) / 3600);
      g.vy += acc;
      const mx = Math.trunc(fx(12) / 60);
      if (g.vy > mx) g.vy = mx; if (g.vy < -mx) g.vy = -mx;
      hp.y += g.vy;
      if (hp.y < fx(T)) { hp.y = fx(T); g.vy = 0; }
      if (hp.y > fx(B - 1)) { hp.y = fx(B - 1); g.vy = 0; }
    }

    if (g.mode === 1) {
      for (let s = 0; s < SLOTS; s++) {
        const id = w.ids.get('ob' + s);
        const ob = w.get(id, 'ob');
        if (fx(30 + ob.n * SP) - g.dist < fx(-3) ) { ob.n += SLOTS; ob.kind = Math.trunc(hash(ob.n) / 16) % 4; g.coinmask &= ~(1 << s); }
        layout(w, s, g.dist, g.rt);
        const p = w.get(id, 'pos'), b = w.get(id, 'box');
        if (hit(hp, hb, p, b) && ob.kind !== 4) g.mode = 2;
        // coin
        const cid = w.ids.get('coin' + s);
        const cp = w.get(cid, 'pos'), cb = w.get(cid, 'box');
        if (g.coinmask & (1 << s)) { cp.x = fx(100); }
        else {
          cp.x = fx(30 + ob.n * SP + 5) - g.dist;
          cp.y = fx(T + 1 + (hash(ob.n + 99) % 10));
          if (hit(hp, hb, cp, cb)) { g.coinmask |= (1 << s); g.coins += 1; cp.x = fx(100); }
        }
      }
      if (g.mode === 2) {
        const m = Math.trunc(g.dist / ONE);
        if (m > g.best) { g.best = m; g.isbest = 1; }
      }
    }

    const m = Math.trunc(g.dist / ONE);
    const bg = w.get(w.ids.get('bg'), 'sprite');
    bg.color = COLORS[Math.trunc(m / 500) % COLORS.length];

    if (g.mode === 0) {
      set('hud', ''); set('t1', 'THRUST_RUNNER'); set('t2', 'Best_' + g.best + '_m'); set('t3', 'Press_Enter'); set('t4', ''); set('t5', '');
    } else if (g.mode === 1) {
      set('hud', m + '_m___Coins_' + g.coins + (g.paused ? '___Paused' : ''));
      set('t1', ''); set('t2', g.paused ? '=_Paused_=' : ''); set('t3', g.paused ? 'Press_P' : ''); set('t4', ''); set('t5', '');
    } else {
      set('hud', m + '_m___Coins_' + g.coins);
      set('t1', 'Run_over'); set('t2', 'Distance_' + m + '_m'); set('t3', 'Coins_' + g.coins);
      set('t4', 'Best_' + g.best + '_m'); set('t5', (g.isbest ? 'New_best__' : '') + 'Press_Enter');
    }
  });
};
