export default (k: any): void => {
  k.component('ob', 'pool item', [{ name: 'vy', type: 'fx', def: 0 }]);
  k.component('game', 'run state', ['mode', 'paused', 'wa', 'wb', 'we', 'dist', 'ticks', 'coins', 'best', 'isnew', 'n', 'nextAt', 'vy'].map((name) => ({ name, type: 'int', def: 0 })));

  const hash = (n: number): number => {
    let h = Math.imul(n + 1, 2654435761) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    h = Math.imul(h, 2246822519) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return h;
  };
  const COLORS = ['navy', 'darkgreen', 'indigo', 'maroon'];

  k.system((w: any) => {
    const ONE = k.ONE as number;
    const g = w.get(w.ids.get('game'), 'game');
    const hid = w.ids.get('hero');
    const hp = w.get(hid, 'pos'), hb = w.get(hid, 'box');
    const setText = (name: string, text: string) => { w.get(w.ids.get(name), 'label').text = text; };

    const pa = w.on('a') && !g.wa; g.wa = w.on('a') ? 1 : 0;
    const pb = w.on('b') && !g.wb; g.wb = w.on('b') ? 1 : 0;
    const pe = w.on('enter') && !g.we; g.we = w.on('enter') ? 1 : 0;
    void pa;

    const pool = [...w.match('#bar'), ...w.match('#sweep'), ...w.match('#coin')];

    if (pe && g.mode !== 1) {
      g.mode = 1; g.paused = 0; g.dist = 0; g.ticks = 0; g.coins = 0; g.n = 0; g.nextAt = 8 * ONE; g.vy = 0; g.isnew = 0;
      hp.y = 5 * ONE - hb.h / 2;
      for (const id of pool) { w.get(id, 'pos').x = -10 * ONE; w.get(id, 'ob').vy = 0; }
    }
    if (pb && g.mode === 1) g.paused = g.paused ? 0 : 1;

    if (g.mode === 1 && !g.paused) {
      g.ticks += 1;
      const speed = Math.round(ONE / 10) + Math.min(Math.round(ONE * 0.12), Math.trunc((g.ticks * ONE) / 50000));
      g.dist += speed;

      // player
      const up = Math.round(ONE * 0.0125), grav = Math.round(ONE * 0.008), maxv = Math.round(ONE * 0.12);
      g.vy += w.on('a') ? -up : grav;
      if (g.vy > maxv) g.vy = maxv;
      if (g.vy < -maxv) g.vy = -maxv;
      hp.y += g.vy;
      if (hp.y < 0) { hp.y = 0; g.vy = 0; }
      if (hp.y > 10 * ONE - hb.h) { hp.y = 10 * ONE - hb.h; g.vy = 0; }

      // spawn
      if (g.dist >= g.nextAt) {
        const h = hash(g.n);
        const free = (tag: string) => w.match(tag).find((id: number) => w.get(id, 'pos').x < -5 * ONE);
        const kind = h % 10;
        let id: number | undefined;
        if (kind < 6) {
          id = free('#bar');
          if (id !== undefined) {
            const b = w.get(id, 'box'), p = w.get(id, 'pos');
            const sel = (h >>> 8) % 3;
            if (sel === 0) { b.h = Math.round(ONE * (1.5 + ((h >>> 12) % 5) * 0.5)); p.y = 10 * ONE - b.h; }
            else if (sel === 1) { b.h = Math.round(ONE * (1.5 + ((h >>> 12) % 5) * 0.5)); p.y = 0; }
            else { b.h = Math.round(ONE * 1.5); p.y = Math.round(ONE * (2.5 + ((h >>> 12) % 6) * 0.5)); }
            p.x = 21 * ONE;
          }
        } else {
          id = free('#sweep');
          if (id !== undefined) {
            const p = w.get(id, 'pos');
            p.x = 21 * ONE; p.y = Math.round(ONE * (((h >>> 8) % 9)));
            w.get(id, 'ob').vy = ((h >>> 16) & 1) ? Math.round(ONE * 0.05) : -Math.round(ONE * 0.05);
          }
        }
        const cid = free('#coin');
        if (cid !== undefined) {
          const p = w.get(cid, 'pos');
          p.x = 27 * ONE; p.y = Math.round(ONE * (1 + ((h >>> 20) % 8)));
        }
        g.n += 1;
        g.nextAt += (12 + ((h >>> 4) % 5)) * ONE;
      }

      // scroll and collide
      for (const id of pool) {
        const p = w.get(id, 'pos'), b = w.get(id, 'box');
        if (p.x < -5 * ONE) continue;
        p.x -= speed;
        if (w.get(id, 'tag').name === 'sweep') {
          const o = w.get(id, 'ob');
          p.y += o.vy;
          if (p.y < 0) { p.y = 0; o.vy = -o.vy; }
          if (p.y > 10 * ONE - b.h) { p.y = 10 * ONE - b.h; o.vy = -o.vy; }
        }
        if (p.x < -3 * ONE) { p.x = -10 * ONE; continue; }
        const hit = p.x < hp.x + hb.w && hp.x < p.x + b.w && p.y < hp.y + hb.h && hp.y < p.y + b.h;
        if (hit) {
          if (w.get(id, 'tag').name === 'coin') { g.coins += 1; p.x = -10 * ONE; }
          else {
            g.mode = 2;
            const m = Math.trunc(g.dist / ONE);
            if (m > g.best) { g.best = m; g.isnew = 1; }
          }
        }
      }
    }

    const metres = Math.trunc(g.dist / ONE);
    w.get(w.ids.get('bg'), 'sprite').color = COLORS[Math.trunc(metres / 500) % COLORS.length];
    setText('hud_dist', g.mode === 0 ? '_' : 'Distance_' + metres + 'm');
    setText('hud_coins', g.mode === 0 ? '_' : 'Coins_' + g.coins);
    setText('hud_pause', g.mode === 1 && g.paused ? 'Paused' : '_');
    setText('t_name', g.mode === 0 ? 'Thrust_Runner' : '_');
    setText('t_best', g.mode === 0 ? 'Best_' + g.best + 'm' : '_');
    setText('t_hint', g.mode === 0 ? 'Press_Enter' : '_');
    setText('o_title', g.mode === 2 ? 'Run_over' : '_');
    setText('o_dist', g.mode === 2 ? 'Distance_' + metres + 'm' : '_');
    setText('o_coins', g.mode === 2 ? 'Coins_' + g.coins : '_');
    setText('o_best', g.mode === 2 ? 'Best_' + g.best + 'm' : '_');
    setText('o_new', g.mode === 2 && g.isnew ? 'New_best' : '_');
    setText('o_hint', g.mode === 2 ? 'Press_Enter' : '_');
  });
};
