export default (k) => {
  const ONE = k.ONE;
  const fx = (n) => k.fx(n);
  const S = [0,17,35,52,70,87,105,122,139,156,174,191,208,225,242,259,276,292,309,326,342,358,375,391,407,423,438,454,469,485,500,515,530,545,559,574,588,602,616,629,643,656,669,682,695,707,719,731,743,755,766,777,788,799,809,819,829,839,848,857,866,875,883,891,899,906,914,921,927,934,940,946,951,956,961,966,970,974,978,982,985,988,990,993,995,996,998,999,999,1000,1000];
  const sin = (a0) => {
    const a = ((a0 % 360) + 360) % 360;
    if (a <= 90) return S[a];
    if (a <= 180) return S[180 - a];
    if (a <= 270) return -S[a - 180];
    return -S[360 - a];
  };
  const cos = (a) => sin(a + 90);
  k.component('car', 'car state', [
    { name: 'hd', type: 'int', def: 0 }, { name: 'wp', type: 'int', def: 0 }, { name: 'lap', type: 'int', def: 0 },
    { name: 'cp', type: 'int', def: 0 }, { name: 'fall', type: 'int', def: 0 }, { name: 'done', type: 'int', def: 0 },
    { name: 'ai', type: 'int', def: 0 }, { name: 'l0', type: 'int', def: 0 }, { name: 'l1', type: 'int', def: 0 },
    { name: 'l2', type: 'int', def: 0 }, { name: 'ls', type: 'int', def: 0 },
    { name: 'sp', type: 'fx', def: 0 }, { name: 'px', type: 'fx', def: 0 }, { name: 'pz', type: 'fx', def: 0 },
    { name: 'vx', type: 'fx', def: 0 }, { name: 'vz', type: 'fx', def: 0 },
  ]);
  k.component('race', 'race state', [
    { name: 'phase', type: 'int', def: 0 }, { name: 't', type: 'int', def: 0 }, { name: 'rt0', type: 'int', def: 0 },
    { name: 'ep', type: 'int', def: 0 }, { name: 'place', type: 'int', def: 0 }, { name: 'tot', type: 'int', def: 0 },
    { name: 'ft', type: 'int', def: 0 },
  ]);

  const ROAD = [[2, 24, 41, 29], [36, 10, 41, 29], [20, 10, 41, 15], [20, 2, 25, 15], [2, 2, 25, 7], [2, 2, 7, 29]];
  const GATES = [[10, 23, 11, 30], [35, 18, 42, 19], [28, 9, 29, 16], [19, 3, 26, 4], [10, 1, 11, 8], [1, 15, 8, 16], [3, 23, 4, 30]];
  const PTS = [[38.5, 26.5], [38.5, 12.5], [22.5, 12.5], [22.5, 4.5], [4.5, 4.5], [4.5, 26.5]];
  const inR = (r, cx, cz) => cx >= r[0] && cx <= r[2] && cz >= r[1] && cz <= r[3];
  const onRoad = (cx, cz) => ROAD.some((r) => inR(r, cx, cz));
  const cell = (v) => Math.floor(v / ONE);
  const fmt = (ticks, hz) => { const t = Math.floor(ticks * 10 / hz); return Math.floor(t / 10) + '.' + (t % 10); };

  const respawn = (w, id, c) => {
    const p = w.get(id, 'pos'), v = w.get(id, 'vel');
    p.x = fx(19.5); p.z = fx(c.ai ? 28 : 25); p.y = fx(-0.6);
    v.x = 0; v.y = 0; v.z = 0;
    c.hd = 90; c.sp = 0; c.fall = 0; c.wp = 0; c.vx = 0; c.vz = 0; c.px = p.x; c.pz = p.z;
  };

  // one step of a car; mode 0 = player (keys), 1 = computer
  const step = (w, id, g, racet, active) => {
    const c = w.get(id, 'car'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), b = w.get(id, 'body'), bx = w.get(id, 'box');
    const hz = w.hz;
    const cxf = p.x + Math.trunc(bx.w / 2), czf = p.z + Math.trunc(bx.d / 2);
    const cx = cell(cxf), cz = cell(czf);
    if (c.fall > 0) {
      c.fall++; v.x = 0; v.z = 0;
      if (c.fall > 60) respawn(w, id, c);
      return;
    }
    if (p.y > fx(2)) { c.fall = 1; v.x = 0; v.z = 0; c.sp = 0; return; }
    // gates
    if (active && !c.done) {
      const gi = c.cp % 7;
      if (inR(GATES[gi], cx, cz)) {
        if (gi === 0) {
          const i = c.lap;
          const lt = racet - c.ls;
          if (i === 0) c.l0 = lt; else if (i === 1) c.l1 = lt; else c.l2 = lt;
          c.ls = racet; c.lap++; c.cp = 1;
          if (c.lap >= 3) c.done = 1;
        } else c.cp++;
      }
    }
    // waypoint
    const tgt = PTS[c.wp];
    let tox = fx(tgt[0]) - cxf, toz = fx(tgt[1]) - czf;
    const reach = fx(3.5);
    if (tox * tox + toz * toz < reach * reach) { c.wp = (c.wp + 1) % 6; const t2 = PTS[c.wp]; tox = fx(t2[0]) - cxf; toz = fx(t2[1]) - czf; }
    const dx = sin(c.hd), dz = cos(c.hd);
    const cross = dz * tox - dx * toz;
    const m = Math.max(Math.abs(tox), Math.abs(toz));
    let thr = 0, steer = 0, cap = fx(20);
    if (c.ai) {
      if (c.done || !active) { thr = 0; cap = 0; }
      else {
        if (Math.abs(cross) > 50 * m) steer = cross > 0 ? 1 : -1;
        const dot = dx * tox + dz * toz;
        cap = (Math.abs(cross) > 450 * m || dot < 0) ? fx(9) : fx(15);
        thr = c.sp < cap ? 1 : (c.sp > cap + fx(3) ? -1 : 0);
      }
    } else if (active && !c.done) {
      thr = w.on('up') ? 1 : (w.on('down') ? -1 : 0);
      steer = w.on('left') ? 1 : (w.on('right') ? -1 : 0);
    }
    if (!active) { v.x = 0; v.z = 0; c.sp = 0; return; }
    let sp = c.sp;
    const air = !b.grounded;
    // wall / obstacle hit: slow down and turn aside
    if (!air && Math.abs(sp) > fx(1.5)) {
      const ddx = p.x - c.px, ddz = p.z - c.pz;
      const dot = ddx * c.vx + ddz * c.vz;
      const ex = (c.vx * c.vx + c.vz * c.vz) / hz;
      if (dot * 10 < ex * 4) {
        sp = Math.trunc(sp / 2);
        let s = cross > 0 ? 1 : -1;
        if (sp < 0) s = -s;
        c.hd += s * 6;
      }
    }
    if (!air) {
      const lim = onRoad(cx, cz) ? cap : Math.min(cap, fx(9));
      const a = Math.trunc(fx(14) / hz), br = Math.trunc(fx(24) / hz), fr = Math.trunc(fx(8) / hz);
      if (thr > 0) sp += sp < 0 ? br : a;
      else if (thr < 0) sp -= sp > 0 ? br : Math.trunc(fx(8) / hz);
      else sp = sp > 0 ? Math.max(0, sp - fr) : Math.min(0, sp + fr);
      if (sp < -fx(6)) sp = -fx(6);
      if (sp > lim) sp = Math.max(lim, sp - Math.trunc(fx(30) / hz));
      if (Math.abs(sp) > fx(0.5)) c.hd += steer * (Math.abs(sp) < fx(10) ? 3 : 2);
      c.hd = ((c.hd % 360) + 360) % 360;
      // ramp
      if (cx === 26 && cz >= 24 && cz <= 29 && sp > 0 && c.hd > 45 && c.hd < 135) v.y = fx(-10);
    }
    v.x = Math.trunc(sp * sin(c.hd) / 1000);
    v.z = Math.trunc(sp * cos(c.hd) / 1000);
    c.sp = sp; c.vx = v.x; c.vz = v.z; c.px = p.x; c.pz = p.z;
  };

  k.component('cone', 'loose cone', [{ name: 'hit', type: 'int', def: 0 }]);
  k.system((w) => {
    const cars = [w.ids.get('player'), w.ids.get('rival')];
    for (const id of w.query('cone', 'pos', 'vel')) {
      const p = w.get(id, 'pos'), v = w.get(id, 'vel'), b = w.get(id, 'body'), r = w.get(id, 'rot');
      for (const cid of cars) {
        const q = w.get(cid, 'pos'), c = w.get(cid, 'car');
        const ddx = (q.x + fx(0.5)) - (p.x + fx(0.3)), ddz = (q.z + fx(0.5)) - (p.z + fx(0.3));
        if (Math.abs(ddx) < fx(0.85) && Math.abs(ddz) < fx(0.85) && Math.abs(c.sp) > fx(1) && b.grounded) {
          v.x = Math.trunc(c.vx * 12 / 10) - Math.trunc(ddx / 2);
          v.z = Math.trunc(c.vz * 12 / 10) - Math.trunc(ddz / 2);
          v.y = fx(-4);
          r.spin = 540;
        }
      }
      if (p.y > fx(6)) { v.x = 0; v.y = 0; v.z = 0; p.y = fx(6); r.spin = 0; }
      if (b.grounded) {
        v.x = Math.trunc(v.x * 95 / 100); v.z = Math.trunc(v.z * 95 / 100);
        if (Math.abs(v.x) + Math.abs(v.z) < fx(0.3)) { v.x = 0; v.z = 0; r.spin = 0; }
      }
    }
  });
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'race');
    const pid = w.ids.get('player'), rid = w.ids.get('rival');
    const pc = w.get(pid, 'car'), rc = w.get(rid, 'car');
    const hz = w.hz;
    g.t++;
    const t = g.t;
    const en = w.on('enter') ? 1 : 0;
    const press = en && !g.ep;
    g.ep = en;
    if (t === 1) { pc.hd = 90; pc.cp = 1; rc.hd = 90; rc.cp = 1; rc.ai = 1; }
    if (g.phase === 0 && t > 180) { g.phase = 1; g.rt0 = t; }
    const racet = g.phase === 0 ? 0 : (g.phase === 2 ? g.tot : t - g.rt0);
    const active = g.phase >= 1;
    step(w, pid, g, racet, active);
    step(w, rid, g, racet, active);
    {
      const a = w.get(pid, 'pos'), r = w.get(rid, 'pos');
      const ox = ONE - Math.abs(a.x - r.x), oz = ONE - Math.abs(a.z - r.z);
      if (ox > 0 && oz > 0 && Math.abs(a.y - r.y) < fx(0.5)) {
        if (ox < oz) { const s = a.x < r.x ? 1 : -1; a.x -= s * Math.trunc(ox / 2); r.x += s * Math.trunc(ox / 2); }
        else { const s = a.z < r.z ? 1 : -1; a.z -= s * Math.trunc(oz / 2); r.z += s * Math.trunc(oz / 2); }
        pc.sp = Math.trunc(pc.sp * 95 / 100); rc.sp = Math.trunc(rc.sp * 95 / 100);
      }
    }
    if (g.phase === 1 && pc.done) {
      g.phase = 2; g.tot = racet; g.ft = t; g.place = rc.done ? 2 : 1;
    }
    // place
    const gc = (r) => [r[0] + r[2] + 1, r[1] + r[3] + 1];
    const dist = (id, c) => {
      const p = w.get(id, 'pos');
      const cx2 = cell(p.x) * 2 + 1, cz2 = cell(p.z) * 2 + 1;
      const q = gc(GATES[c.cp % 7]);
      return Math.abs(cx2 - q[0]) + Math.abs(cz2 - q[1]);
    };
    if (g.phase === 1) {
      const pp = pc.lap * 7 + pc.cp, ap = rc.lap * 7 + rc.cp;
      g.place = (pp > ap || (pp === ap && dist(pid, pc) <= dist(rid, rc))) ? 1 : 2;
    }
    const ord = g.place === 1 ? '1st' : '2nd';
    // HUD
    const set = (n, s) => { w.get(w.ids.get(n), 'label').text = s; };
    set('hudlap', 'Lap ' + Math.min(pc.lap + 1, 3) + '/3');
    set('hudtime', fmt(racet, hz));
    set('hudplace', ord);
    set('hudspeed', Math.floor(Math.abs(pc.sp) * 5 / ONE) + ' km/h');
    let m = ' ';
    if (g.phase === 0) m = t <= 60 ? '3' : (t <= 120 ? '2' : '1');
    else if (g.phase === 1 && racet < 60) m = 'Go';
    set('msg', m);
    const fin = g.phase === 2;
    set('pn0', fin ? 'Finished' : ' ');
    set('pn1', fin ? 'Place ' + ord : ' ');
    set('pn2', fin ? 'Total ' + fmt(g.tot, hz) : ' ');
    set('pn3', fin ? 'Lap 1 ' + fmt(pc.l0, hz) : ' ');
    set('pn4', fin ? 'Lap 2 ' + fmt(pc.l1, hz) : ' ');
    set('pn5', fin ? 'Lap 3 ' + fmt(pc.l2, hz) : ' ');
    set('pn6', fin ? 'Press Enter' : ' ');
    if (fin && press && t > g.ft + 30) w.emit('back');
    // noses and camera
    const nose = (cid, nid) => {
      const p = w.get(cid, 'pos'), c = w.get(cid, 'car'), q = w.get(nid, 'pos');
      q.x = p.x + fx(0.5) + Math.trunc(sin(c.hd) * fx(0.7) / 1000) - fx(0.2);
      q.z = p.z + fx(0.5) + Math.trunc(cos(c.hd) * fx(0.7) / 1000) - fx(0.2);
      q.y = p.y - fx(0.3);
    };
    nose(pid, w.ids.get('nosep'));
    nose(rid, w.ids.get('noser'));
    w.get(pid, 'eye').turn = fx((pc.hd + 180) % 360);
  });
};
