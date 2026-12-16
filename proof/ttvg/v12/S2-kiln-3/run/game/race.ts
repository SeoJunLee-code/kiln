export default (k) => {
  const F = k.fx, ONE = k.ONE;
  const ints = (names) => names.map((name) => ({ name, type: 'int', def: 0 }));
  const fxs = (names) => names.map((name) => ({ name, type: 'fx', def: 0 }));
  k.component('game', 'race state', ints(['init', 'mode', 't0', 'go', 'place']));
  k.component('racer', 'car state', [
    ...ints(['ai', 'hd', 'air', 'fall', 'cp', 'lap', 'done', 'fin', 'lstart', 'lt0', 'lt1', 'lt2']),
    ...fxs(['sp', 'h', 'vh', 's']),
  ]);
  k.component('cone', 'loose cone', fxs(['vx', 'vz']));

  // sin / cos by rotation, integers only (scale 1e7), one degree a step
  const S = 10000000;
  const sinT = [0], cosT = [S];
  for (let i = 0; i < 360; i++) {
    const s = sinT[i], c = cosT[i];
    sinT.push(Math.trunc((s * 9998477 + c * 174524) / S));
    cosT.push(Math.trunc((c * 9998477 - s * 174524) / S));
  }
  // heading is in 1/16 degree; 0 faces +z, 90 faces +x
  const sc = (H) => {
    H = ((H % 5760) + 5760) % 5760;
    const i = Math.trunc(H / 16), f = H % 16;
    return [
      Math.trunc(((sinT[i] * (16 - f) + sinT[i + 1] * f) / 16) * ONE / S),
      Math.trunc(((cosT[i] * (16 - f) + cosT[i + 1] * f) / 16) * ONE / S),
    ];
  };
  const abs = (v) => (v < 0 ? -v : v);
  const sgn = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

  const SEG = [[10, 10, 80, 10], [80, 10, 80, 60], [80, 60, 50, 60], [50, 60, 50, 32], [50, 32, 10, 32], [10, 32, 10, 10]];
  const LEN = SEG.map(([a, b, c, d]) => abs(c - a) + abs(d - b));
  const CUM = [];
  let tot = 0;
  for (const l of LEN) { CUM.push(tot); tot += l; }
  const TOTAL = tot; // 240
  const SF = SEG.map((s) => s.map((v) => F(v)));
  const WALL = F(6.5), ROAD = F(4);

  // distance (square metric) from the centre line, and progress along it
  const dist = (x, z) => {
    let bd = -1, bs = 0;
    for (let i = 0; i < SF.length; i++) {
      const [x0, z0, x1, z1] = SF[i];
      const hor = z0 === z1;
      const a = hor ? x : z, a0 = hor ? x0 : z0, a1 = hor ? x1 : z1;
      const perp = hor ? abs(z - z0) : abs(x - x0);
      const len = abs(a1 - a0);
      const t = (a - a0) * sgn(a1 - a0);
      const ex = t < 0 ? -t : t > len ? t - len : 0;
      const d = ex > perp ? ex : perp;
      if (bd < 0 || d < bd) { bd = d; bs = F(CUM[i]) + (t < 0 ? 0 : t > len ? len : t); }
    }
    return [bd, bs];
  };
  const pointAt = (s) => {
    let su = Math.trunc(s / ONE) % TOTAL;
    if (su < 0) su += TOTAL;
    let i = 0;
    while (i < 5 && su >= CUM[i + 1]) i++;
    const [x0, z0, x1, z1] = SEG[i];
    const dx = sgn(x1 - x0), dz = sgn(z1 - z0);
    const t = s - F(Math.trunc(s / ONE / TOTAL) * TOTAL) - F(CUM[i]);
    const tt = ((t % F(TOTAL)) + F(TOTAL)) % F(TOTAL) - 0;
    const off = tt - 0;
    return [F(x0) + dx * off, F(z0) + dz * off];
  };

  const ACC = Math.trunc(F(18) / 60), BR = Math.trunc(F(36) / 60), RACC = Math.trunc(F(12) / 60);
  const DRAG = Math.trunc(F(10) / 60), ROUGHDEC = Math.trunc(F(40) / 60);
  const GRAV = Math.trunc(F(30) / 60);
  const TOP = F(32), RTOP = F(10), ROUGH_TOP = F(14), ROUGH_RTOP = F(6);
  const SLOPE = F(0.2);
  const gx = (n) => F(n);

  const groundH = (x, z) => {
    if (z > F(20) || x < F(46) || x > F(60)) return 0;
    if (x < F(52)) return Math.trunc(k.mul(x - F(46), SLOPE));
    return null;
  };

  const fmt = (ticks) => {
    const t = Math.trunc((ticks * 10) / 60);
    return Math.trunc(t / 10) + '.' + (t % 10);
  };

  const GATES = [60, 110, 170, 215];

  const car = (w, id, g, thr, steer) => {
    const r = w.get(id, 'racer'), p = w.get(id, 'pos'), b = w.get(id, 'box'), ro = w.get(id, 'rot');
    const hw = Math.trunc(b.w / 2), hz = Math.trunc(b.d / 2);
    let cx = p.x + hw, cz = p.z + hz;
    const show = () => {
      p.x = cx - hw; p.z = cz - hz; p.y = -r.h - b.h - F(0.1);
      ro.angle = Math.trunc(F(r.hd) / 16);
    };
    if (r.fall > 0) {
      r.fall++;
      r.vh -= GRAV; r.h += Math.trunc(r.vh / 60);
      r.sp = Math.trunc(r.sp * 0.9);
      if (r.fall >= 60) {
        cx = F(40); cz = F(10); r.hd = 90 * 16; r.sp = 0; r.h = 0; r.vh = 0; r.air = 0; r.fall = 0;
      }
      show();
      return;
    }
    const air = r.air === 1;
    const dd = dist(cx, cz)[0];
    const rough = !air && dd > ROAD;
    let sp = r.sp;
    if (!air) {
      if (thr > 0) sp += sp < 0 ? BR : ACC;
      else if (thr < 0) sp -= sp > 0 ? BR : RACC;
      else sp = abs(sp) <= DRAG ? 0 : sp - sgn(sp) * DRAG;
      const top = rough ? ROUGH_TOP : TOP, rtop = rough ? ROUGH_RTOP : RTOP;
      if (sp > top) sp = Math.max(top, sp - ROUGHDEC);
      if (sp < -rtop) sp = -rtop;
    }
    // steering only while moving and on the ground
    if (!air && steer !== 0) {
      const spu = Math.trunc(abs(sp) * 100 / ONE);
      const sc1 = Math.min(100, Math.trunc(spu / 6));
      const amt = Math.trunc((29 * sc1 * (100 - Math.trunc(35 * spu / 3200))) / 10000);
      r.hd += Math.trunc(steer * amt / 100) * (sp >= 0 ? 1 : -1);
    }
    r.hd = ((r.hd % 5760) + 5760) % 5760;
    let [sn, cs] = sc(r.hd);
    cx += Math.trunc(k.mul(sp, sn) / 60);
    cz += Math.trunc(k.mul(sp, cs) / 60);
    // walls
    const RAD = F(1.3);
    const d0 = dist(cx, cz)[0];
    if (d0 + RAD > WALL) {
      const e = F(0.2);
      const gxv = dist(cx + e, cz)[0] - dist(cx - e, cz)[0];
      const gzv = dist(cx, cz + e)[0] - dist(cx, cz - e)[0];
      let nx = 0, nz = 0;
      if (abs(gxv) >= abs(gzv)) nx = sgn(gxv); else nz = sgn(gzv);
      const ex = d0 + RAD - WALL;
      cx -= nx * ex; cz -= nz * ex;
      const vd = (k.mul(sn, F(nx)) + k.mul(cs, F(nz))) * sgn(sp);
      if (vd > F(0.1)) {
        sp = Math.trunc(sp * 0.85);
        // turn aside: pick the way that lowers the push into the wall
        const [s1, c1] = sc(r.hd + 96), [s2, c2] = sc(r.hd - 96);
        const v1 = k.mul(s1, F(nx)) + k.mul(c1, F(nz)), v2 = k.mul(s2, F(nx)) + k.mul(c2, F(nz));
        r.hd += (v1 * sgn(sp) < v2 * sgn(sp) ? 64 : -64);
        r.hd = ((r.hd % 5760) + 5760) % 5760;
      }
    }
    r.sp = sp;
    // height: ramp, gap, gravity
    const gnd = groundH(cx, cz);
    if (r.air === 0) {
      if (gnd === null) {
        r.air = 1;
        r.vh = r.h > 0 ? k.mul(SLOPE, k.mul(sp, sn)) : 0;
      } else r.h = gnd;
    }
    if (r.air === 1) {
      r.vh -= GRAV;
      r.h += Math.trunc(r.vh / 60);
      if (gnd !== null && r.h <= gnd) { r.h = gnd; r.vh = 0; r.air = 0; }
      else if (gnd === null && r.h < -F(0.2)) { r.fall = 1; }
    }
    // progress and laps
    const [dq, s] = dist(cx, cz);
    r.s = s;
    const su = Math.trunc(s / ONE);
    if (r.cp < 4 && su >= GATES[r.cp] && su < GATES[r.cp] + 45) r.cp++;
    else if (r.cp === 4 && su >= 12 && su < 60) {
      const now = w.tick - g.go;
      r['lt' + r.lap] = now - r.lstart;
      r.lstart = now;
      r.lap++; r.cp = 0;
      if (r.lap >= 3) { r.done = 1; r.fin = now; }
    }
    show();
  };

  const prog = (r) => r.lap * F(TOTAL) + r.s + (r.cp >= 4 && r.s < F(120) ? F(TOTAL) : 0);

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const pid = w.ids.get('car'), rid = w.ids.get('rival');
    const pr = w.get(pid, 'racer'), rr = w.get(rid, 'racer');
    const lab = (n, t) => { w.get(w.ids.get(n), 'label').text = t; };
    if (!g.init) {
      g.init = 1; g.t0 = w.tick;
      pr.hd = 90 * 16; rr.hd = 90 * 16;
      pr.s = F(8); rr.s = F(8);
    }
    if (g.mode === 0) {
      const n = w.tick - g.t0;
      if (n >= 180) { g.mode = 1; g.go = w.tick; }
      else lab('hmsg', n < 60 ? '3' : n < 120 ? '2' : '1');
    }
    if (g.mode === 0) { return; }
    const now = w.tick - g.go;
    lab('hmsg', now < 60 ? 'Go' : '_');

    // player
    const left = w.on('left'), right = w.on('right');
    const thr = pr.done ? 0 : w.on('up') ? 1 : w.on('down') ? -1 : 0;
    const st = pr.done ? 0 : (left ? 100 : 0) - (right ? 100 : 0);


    // rival: pure pursuit on the centre line
    const drive = (rid, rr) => {
      const p = w.get(rid, 'pos'), b = w.get(rid, 'box');
      const cx = p.x + Math.trunc(b.w / 2), cz = p.z + Math.trunc(b.d / 2);
      const look = F(14);
      const [tx, tz] = pointAt(rr.s + look);
      const dx = tx - cx, dz = tz - cz;
      const [sn, cs] = sc(rr.hd);
      const len = Math.max(abs(dx), abs(dz)) + Math.trunc(Math.min(abs(dx), abs(dz)) / 2) + 1;
      const dot = Math.trunc((k.mul(dx, cs) - k.mul(dz, sn)) * 100 / len);
      const st2 = Math.max(-100, Math.min(100, dot * 3));
      const ea = abs(dot);
      let vt = F(23);
      if (ea > 30) vt = F(10); else if (ea > 12) vt = F(16);
      let t2 = rr.sp < vt - F(1) ? 1 : rr.sp > vt + F(2) ? -1 : 0;
      if (rr.done) { t2 = rr.sp > 0 ? -1 : 0; }
      return [t2, rr.done ? 0 : st2];
    };
    car(w, pid, g, thr, st);
    { const [t2, s2] = drive(rid, rr); car(w, rid, g, t2, s2); }

    // cars push each other apart
    {
      const a = w.get(pid, 'pos'), c = w.get(rid, 'pos'), b = w.get(pid, 'box');
      const dx = a.x - c.x, dz = a.z - c.z;
      const len = Math.max(abs(dx), abs(dz)) + Math.trunc(Math.min(abs(dx), abs(dz)) * 0.4) + 1;
      const need = F(3.0);
      if (len < need && abs(pr.h - rr.h) < F(0.8)) {
        const o = Math.trunc((need - len) / 2);
        const ux = Math.trunc(dx * ONE / len), uz = Math.trunc(dz * ONE / len);
        const mx = k.mul(ux, o), mz = k.mul(uz, o);
        a.x += mx; a.z += mz; c.x -= mx; c.z -= mz;
        pr.sp = Math.trunc(pr.sp * 0.97); rr.sp = Math.trunc(rr.sp * 0.97);
      }
    }

    // cones
    {
      const pp = w.get(pid, 'pos'), pb = w.get(pid, 'box');
      const cars = [[pid, pr], [rid, rr]];
      for (const id of w.query('cone', 'pos')) {
        const c = w.get(id, 'cone'), p = w.get(id, 'pos'), ro = w.get(id, 'rot');
        const hx = F(0.4);
        for (const [cid, r] of cars) {
          if (r.h > F(0.6)) continue;
          const q = w.get(cid, 'pos'), qb = w.get(cid, 'box');
          const dx = p.x + hx - (q.x + Math.trunc(qb.w / 2)), dz = p.z + hx - (q.z + Math.trunc(qb.d / 2));
          const len = Math.max(abs(dx), abs(dz)) + Math.trunc(Math.min(abs(dx), abs(dz)) * 0.4) + 1;
          if (len < F(1.9)) {
            const [sn, cs] = sc(r.hd);
            const sp = abs(r.sp);
            const kick = Math.trunc(sp * 1.2) + F(4);
            c.vx = k.mul(sn, kick) * sgn(r.sp || 1) + Math.trunc(dx * 3 / len * ONE / ONE);
            c.vz = k.mul(cs, kick) * sgn(r.sp || 1) + Math.trunc(dz * 3 / len * ONE / ONE);
            r.sp = Math.trunc(r.sp * 0.93);
            ro.spin = F(540);
          }
        }
        if (c.vx !== 0 || c.vz !== 0) {
          const ox = p.x, oz = p.z;
          p.x += Math.trunc(c.vx / 60); p.z += Math.trunc(c.vz / 60);
          const dq = dist(p.x + hx, p.z + hx)[0];
          if (dq + F(0.45) > WALL) { p.x = ox; p.z = oz; c.vx = 0; c.vz = 0; }
          c.vx = k.mul(c.vx, F(0.96)); c.vz = k.mul(c.vz, F(0.96));
          if (abs(c.vx) + abs(c.vz) < F(0.4)) { c.vx = 0; c.vz = 0; }
        }
        if (c.vx === 0 && c.vz === 0) { ro.spin = 0; }
      }
    }

    // end of race for the player
    if (pr.done && g.mode === 1) {
      g.mode = 2;
      w.emit('finished');
      g.place = rr.done && rr.fin < pr.fin ? 2 : 1;
      lab('p1', 'Finished');
      lab('p2', g.place === 1 ? '1st' : '2nd');
      lab('p3', 'Total_' + fmt(pr.fin) + '_s');
      lab('p4', 'Lap_1_' + fmt(pr.lt0) + '_s');
      lab('p5', 'Lap_2_' + fmt(pr.lt1) + '_s');
      lab('p6', 'Lap_3_' + fmt(pr.lt2) + '_s');
      const bid = w.ids.get('back');
      lab('back', 'Enter_to_continue');
      w.add(bid, 'button', { event: 'back', action: 'load:title.kiln', key: 'enter' });
      w.add(bid, 'box', { w: F(8), h: F(1.2), d: F(1) });
      w.add(bid, 'sprite', { glyph: '', color: 'teal', image: '', mesh: '' });
    }

    // screen
    if (g.mode === 1) {
      lab('htime', fmt(now));
      const first = rr.done ? false : prog(pr) >= prog(rr);
      lab('hplace', first ? '1st' : '2nd');
    } else if (g.mode === 2) {
      lab('htime', fmt(pr.fin));
      lab('hplace', g.place === 1 ? '1st' : '2nd');
    }
    lab('hlap', 'Lap_' + Math.min(3, pr.lap + 1) + '/3');
    lab('hspeed', Math.trunc(abs(pr.sp) * 36 / (ONE * 10)) + '_km/h');
    const e = w.get(pid, 'eye');
    e.turn = Math.trunc(F(pr.hd) / 16);
  });
};
