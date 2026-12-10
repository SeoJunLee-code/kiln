export default (k) => {
  const ONE = k.ONE;
  const F = (n) => k.fx(n);
  const abs = (n) => (n < 0 ? -n : n);
  const sgn = (n) => (n < 0 ? -1 : n > 0 ? 1 : 0);
  const GO = 180;
  const NG = 7;

  k.component('car', 'a car', [
    { name: 'head', type: 'int', def: 0 }, { name: 'air', type: 'int', def: 0 }, { name: 'cp', type: 'int', def: 0 },
    { name: 'lap', type: 'int', def: 0 }, { name: 'cool', type: 'int', def: 0 }, { name: 'fall', type: 'int', def: 0 },
    { name: 'wp', type: 'int', def: 0 }, { name: 'stuck', type: 'int', def: 0 }, { name: 'lastt', type: 'int', def: 0 },
    { name: 't1', type: 'int', def: 0 }, { name: 't2', type: 'int', def: 0 }, { name: 't3', type: 'int', def: 0 },
    { name: 'fin', type: 'int', def: 0 }, { name: 'auto', type: 'int', def: 0 },
    { name: 'spd', type: 'fx', def: 0 }, { name: 'alt', type: 'fx', def: 0 }, { name: 'vy', type: 'fx', def: 0 },
    { name: 'lv', type: 'fx', def: 0 }, { name: 'ppx', type: 'fx', def: 0 }, { name: 'ppz', type: 'fx', def: 0 },
    { name: 'ex', type: 'fx', def: 0 }, { name: 'ez', type: 'fx', def: 0 }, { name: 'lz', type: 'fx', def: 0 },
  ]);
  k.component('game', 'race state', [{ name: 'mode', type: 'int', def: 0 }]);
  k.component('cone', 'a loose cone', [
    { name: 'vx', type: 'fx', def: 0 },
    { name: 'vz', type: 'fx', def: 0 },
    { name: 'alt', type: 'fx', def: 0 },
    { name: 'vy', type: 'fx', def: 0 },
    { name: 'down', type: 'int', def: 0 },
  ]);

  // map: # wall, . road, , rough, G gap
  const W = '#'.repeat(35);
  const r2 = '##' + ','.repeat(15) + 'G'.repeat(5) + ','.repeat(11) + '##';
  const r3 = '##,' + '.'.repeat(14) + 'G'.repeat(5) + '.'.repeat(10) + ',##';
  const r8 = '##,.....' + ','.repeat(9) + 'G'.repeat(5) + ','.repeat(5) + '.....' + ',##';
  const R1 = '##,.....,' + '#'.repeat(17) + ',.....,##';
  const r14 = '##,.....,' + '#'.repeat(9) + ','.repeat(9) + '.....' + ',##';
  const R2 = '##,.....,' + '#'.repeat(9) + ',' + '.'.repeat(13) + ',##';
  const r20 = '##,.....,' + '#'.repeat(9) + ',.....' + ','.repeat(9) + '##';
  const R3 = '##,.....,' + '#'.repeat(9) + ',.....,' + '#'.repeat(10);
  const r26 = '##,.....' + ','.repeat(11) + '.....,' + '#'.repeat(10);
  const R4 = '##,' + '.'.repeat(21) + ',' + '#'.repeat(10);
  const r32 = '##' + ','.repeat(23) + '#'.repeat(10);
  const rows = [W, W, r2, r3, r3, r3, r3, r3, r8, R1, R1, R1, R1, R1, r14, R2, R2, R2, R2, R2, r20, R3, R3, R3, R3, R3, r26, R4, R4, R4, R4, R4, r32, W, W];
  const ch = (x, z) => {
    const cx = Math.floor(x / ONE), cz = Math.floor(z / ONE);
    if (cz < 0 || cz >= rows.length || cx < 0 || cx >= 35) return '#';
    return rows[cz][cx];
  };
  const ground = (x, z) => {
    const t = ch(x, z);
    if (t === 'G') return null;
    if (x >= F(13) && x < F(17) && z < F(9)) return k.mul(x - F(13), F(0.3));
    return 0;
  };

  const T = [0, 87, 174, 259, 342, 423, 500, 574, 643, 707, 766, 819, 866, 906, 940, 966, 985, 996, 1000];
  const s90 = (r) => {
    const i = Math.trunc(r / 500), f = r % 500;
    const a = T[i], b = T[Math.min(i + 1, 18)];
    return a + Math.trunc(((b - a) * f) / 500);
  };
  const sin = (hc) => {
    hc = ((hc % 36000) + 36000) % 36000;
    const q = Math.trunc(hc / 9000), r = hc % 9000;
    const v = q === 0 ? s90(r) : q === 1 ? s90(9000 - r) : q === 2 ? -s90(r) : -s90(9000 - r);
    return Math.trunc((v * ONE) / 1000);
  };
  const cos = (hc) => sin(hc + 9000);

  const GT = [[9, 10.4, 2, 9], [24, 26, 2, 9], [25, 33, 10, 12], [23, 25, 14, 21], [18, 25, 23, 25], [12, 14, 26, 33], [2, 9, 16, 18]]
    .map((g) => g.map((n) => F(n)));
  const WP = [[9, 6.4, 15], [14, 6.4, 15], [22, 6.2, 15], [25, 5, 10], [27.8, 6.2, 10], [29, 9, 11], [29, 13, 10], [27.8, 15.8, 10], [25, 17, 11],
    [22.2, 18.2, 10], [21, 21, 11], [21, 25, 10], [19.8, 27.8, 10], [17, 29, 11], [9, 29, 12], [6.2, 27.8, 10], [5, 25, 11], [5, 9, 12], [6.2, 6.2, 10]]
    .map((a) => a.map((n) => F(n)));

  const tenths = (ticks) => {
    const n = Math.trunc((Math.max(0, ticks) * 10) / 60);
    return Math.trunc(n / 10) + '.' + (n % 10);
  };

  const step = (w, id, inp) => {
    const c = w.get(id, 'car'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), b = w.get(id, 'box');
    const hz = w.hz;
    const per = (x) => Math.trunc(x / hz);
    const hw = Math.trunc(b.w / 2), hd = Math.trunc(b.d / 2);
    if (c.fall > 0) {
      c.fall--;
      v.x = 0; v.z = 0; c.spd = 0;
      c.vy -= per(w.gy);
      c.alt += per(c.vy);
      p.y = -(c.alt + b.h);
      if (c.fall === 0) {
        p.x = F(10.6) - hw; p.z = c.lz - hd;
        c.head = 0; c.spd = 0; c.alt = 0; c.vy = 0; c.lv = 0; c.air = 0; c.cool = 0;
        p.y = -b.h;
        c.ppx = p.x; c.ppz = p.z; c.ex = 0; c.ez = 0;
      }
      return;
    }
    const x = p.x + hw, z = p.z + hd;
    const t = ch(x, z);
    // wall hit
    if (c.cool > 0) c.cool--;
    if (c.cool === 0 && c.air === 0) {
      const ax = p.x - c.ppx, az = p.z - c.ppz;
      const bx = c.ex - ax, bz = c.ez - az;
      const es = abs(c.ex) + abs(c.ez);
      if (es > per(F(3)) && (abs(bx) + abs(bz)) * 10 > es * 3) {
        const cross = c.ex * bz - c.ez * bx;
        c.spd = k.mul(c.spd, F(0.45));
        c.head += cross > 0 ? -2500 : 2500;
        c.cool = 12;
      }
    }
    // speed
    if (c.air === 0) {
      const top = t === ',' ? F(8) : F(18);
      const rev = t === ',' ? F(3) : F(6);
      if (inp.up && !inp.down) {
        c.spd += per(c.spd < 0 ? F(30) : F(14));
      } else if (inp.down && !inp.up) {
        c.spd -= per(c.spd > 0 ? F(25) : F(8));
      } else {
        const f = per(F(6));
        if (c.spd > f) c.spd -= f; else if (c.spd < -f) c.spd += f; else c.spd = 0;
      }
      if (c.spd > top) c.spd = Math.max(top, c.spd - per(F(24)));
      if (c.spd < -rev) c.spd = Math.min(-rev, c.spd + per(F(24)));
      // steering
      const fac = Math.min(abs(c.spd), F(4));
      const dh = Math.trunc((per(13000) * fac) / F(4));
      const s = c.spd >= 0 ? 1 : -1;
      if (inp.left && !inp.right) c.head -= s * dh;
      else if (inp.right && !inp.left) c.head += s * dh;
    }
    c.head = ((c.head % 36000) + 36000) % 36000;
    v.x = k.mul(c.spd, cos(c.head));
    v.z = k.mul(c.spd, sin(c.head));
    v.y = 0;
    c.ex = per(v.x); c.ez = per(v.z);
    c.ppx = p.x; c.ppz = p.z;
    // vertical
    if (c.air === 0) {
      const gh = ground(x, z);
      if (gh === null) { c.air = 1; c.vy = c.lv; c.lv = 0; }
      else if (gh < c.alt - F(0.03)) { c.air = 1; c.vy = c.lv; c.lv = 0; }
      else {
        c.alt = gh;
        c.lv = x >= F(13) && x < F(17) && z < F(9) && v.x > 0 ? k.mul(v.x, F(0.3)) : 0;
      }
    }
    if (c.air === 1) {
      c.vy -= per(w.gy);
      c.alt += per(c.vy);
      const gh = ground(x, z);
      if (gh !== null && c.alt <= gh && c.vy <= 0) { c.alt = gh; c.vy = 0; c.air = 0; c.lv = 0; }
      else if (gh === null && c.alt < -F(0.4)) { c.fall = 60; v.x = 0; v.z = 0; c.spd = 0; }
    }
    p.y = -(c.alt + b.h);
  };

  const aiInput = (w, id) => {
    const c = w.get(id, 'car'), p = w.get(id, 'pos'), b = w.get(id, 'box');
    const x = p.x + Math.trunc(b.w / 2), z = p.z + Math.trunc(b.d / 2);
    let wp = WP[c.wp % WP.length];
    let dx = wp[0] - x, dz = wp[1] - z;
    if (abs(dx) + abs(dz) < F(3)) { c.wp = (c.wp + 1) % WP.length; wp = WP[c.wp]; dx = wp[0] - x; dz = wp[1] - z; }
    const fx = cos(c.head), fz = sin(c.head);
    const cross = k.mul(fx, dz) - k.mul(fz, dx);
    const dot = k.mul(fx, dx) + k.mul(fz, dz);
    const norm = Math.max(abs(dx), abs(dz)) + Math.trunc(Math.min(abs(dx), abs(dz)) / 2);
    const inp = { up: false, down: false, left: false, right: false };
    if (dot < 0) inp.right = true;
    else if (abs(cross) * 16 > norm) { if (cross > 0) inp.right = true; else inp.left = true; }
    let ts = wp[2];
    if (abs(cross) * 2 > norm || dot < 0) ts = Math.min(ts, F(6));
    if (c.spd < ts) inp.up = true; else if (c.spd > ts + F(1)) inp.down = true;
    return inp;
  };

  const gates = (w, id) => {
    const c = w.get(id, 'car'), p = w.get(id, 'pos'), b = w.get(id, 'box');
    if (c.lap >= 3) return;
    const x = p.x + Math.trunc(b.w / 2), z = p.z + Math.trunc(b.d / 2);
    const inG = (i) => x >= GT[i][0] && x < GT[i][1] && z >= GT[i][2] && z < GT[i][3];
    if (c.cp === 0) { if (inG(0)) c.cp = 1; }
    else if (c.cp < NG) { if (inG(c.cp)) c.cp++; }
    else if (inG(0)) {
      c.lap++;
      const d = w.tick - c.lastt;
      c.lastt = w.tick;
      if (c.lap === 1) c.t1 = d; else if (c.lap === 2) c.t2 = d; else c.t3 = d;
      c.cp = 1;
    }
  };

  const standing = (w, id) => {
    const c = w.get(id, 'car'), p = w.get(id, 'pos'), b = w.get(id, 'box');
    const gi = c.cp % NG;
    const gx = Math.trunc((GT[gi][0] + GT[gi][1]) / 2), gz = Math.trunc((GT[gi][2] + GT[gi][3]) / 2);
    const d = abs(p.x + Math.trunc(b.w / 2) - gx) + abs(p.z + Math.trunc(b.d / 2) - gz);
    return [c.lap * 8 + c.cp, d];
  };

  const label = (w, name, text) => { w.get(w.ids.get(name), 'label').text = text; };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const pid = w.ids.get('player'), aid = w.ids.get('rival');
    const pc = w.get(pid, 'car'), ac = w.get(aid, 'car');
    if (w.tick === 0) {
      pc.lz = F(4.5); ac.lz = F(6.5);
      for (const n of ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']) label(w, n, ' ');
    }
    if (g.mode === 0 && w.tick >= GO) { g.mode = 1; pc.lastt = GO; ac.lastt = GO; }
    const none = { up: false, down: false, left: false, right: false };
    let inp = none;
    if (g.mode === 1) inp = { up: !!w.on('up'), down: !!w.on('down'), left: !!w.on('left'), right: !!w.on('right') };
    if (g.mode === 1 && pc.auto) inp = aiInput(w, pid);
    step(w, pid, inp);
    step(w, aid, g.mode >= 1 ? aiInput(w, aid) : none);
    if (g.mode >= 1) { gates(w, pid); gates(w, aid); }
    if (ac.lap >= 3 && ac.fin === 0) ac.fin = w.tick;
    if (pc.lap >= 3 && pc.fin === 0) {
      pc.fin = w.tick; g.mode = 2;
      w.add(w.ids.get('back'), 'button', { event: 'back', action: 'load:title.kiln', key: 'enter' });
    }
    // the two cars cannot pass through each other
    {
      const pp = w.get(pid, 'pos'), ap = w.get(aid, 'pos'), bw = w.get(pid, 'box').w;
      const dx = pp.x - ap.x, dz = pp.z - ap.z;
      const ox = bw - abs(dx), oz = bw - abs(dz);
      if (ox > 0 && oz > 0 && abs(pc.alt - ac.alt) < F(0.5)) {
        const mx = ox < oz ? Math.trunc(ox / 2) + 1 : 0, mz = ox < oz ? 0 : Math.trunc(oz / 2) + 1;
        const sx = dx >= 0 ? 1 : -1, sz = dz >= 0 ? 1 : -1;
        const free = (p, ddx, ddz) => {
          const h = Math.trunc(bw / 2);
          const x0 = p.x + ddx, z0 = p.z + ddz;
          return ch(x0, z0) !== '#' && ch(x0 + bw, z0) !== '#' && ch(x0, z0 + bw) !== '#' && ch(x0 + bw, z0 + bw) !== '#' && h > 0;
        };
        const pf = free(pp, sx * mx, sz * mz), af = free(ap, -sx * mx, -sz * mz);
        const f = pf && af ? 1 : 2;
        if (pf) { pp.x += sx * mx * f; pp.z += sz * mz * f; }
        if (af) { ap.x -= sx * mx * f; ap.z -= sz * mz * f; }
        pc.spd = k.mul(pc.spd, F(0.98)); ac.spd = k.mul(ac.spd, F(0.98));
      }
    }
    // camera follows heading
    w.get(pid, 'eye').turn = F((((270 - Math.trunc(pc.head / 100)) % 360) + 360) % 360);

    // cones
    for (const id of w.match('#cone')) {
      const cn = w.get(id, 'cone'), p = w.get(id, 'pos'), b = w.get(id, 'box');
      const cx = p.x + Math.trunc(b.w / 2), cz = p.z + Math.trunc(b.d / 2);
      for (const car of [pid, aid]) {
        const c = w.get(car, 'car'), cp = w.get(car, 'pos'), cb = w.get(car, 'box'), v = w.get(car, 'vel');
        const dx = cp.x + Math.trunc(cb.w / 2) - cx, dz = cp.z + Math.trunc(cb.d / 2) - cz;
        if (c.alt < F(0.6) && abs(dx) < F(0.7) && abs(dz) < F(0.7) && abs(c.spd) > F(1)) {
          cn.vx = k.mul(v.x, F(1.3)) - sgn(dx) * F(1);
          cn.vz = k.mul(v.z, F(1.3)) - sgn(dz) * F(1);
          c.spd = k.mul(c.spd, F(0.96));
          cn.vy = F(5); cn.alt = F(0.05); cn.down = 1;
        }
      }
      if (cn.vx !== 0 || cn.vz !== 0) {
        const nx = p.x + Math.trunc(cn.vx / w.hz);
        if (ch(nx + Math.trunc(b.w / 2) + sgn(cn.vx) * F(0.35), cz) === '#' || ch(nx + Math.trunc(b.w / 2) + sgn(cn.vx) * F(0.35), cz) === 'G') cn.vx = -Math.trunc(cn.vx / 3);
        else p.x = nx;
        const nz = p.z + Math.trunc(cn.vz / w.hz);
        if (ch(cx, nz + Math.trunc(b.d / 2) + sgn(cn.vz) * F(0.35)) === '#' || ch(cx, nz + Math.trunc(b.d / 2) + sgn(cn.vz) * F(0.35)) === 'G') cn.vz = -Math.trunc(cn.vz / 3);
        else p.z = nz;
        cn.vx = k.mul(cn.vx, F(0.975)); cn.vz = k.mul(cn.vz, F(0.975));
        if (abs(cn.vx) + abs(cn.vz) < F(0.3)) { cn.vx = 0; cn.vz = 0; }
      }
      // hop and tumble: the cone bounces, then lies on its side
      if (cn.alt > 0 || cn.vy > 0) {
        cn.vy -= Math.trunc(w.gy / w.hz);
        cn.alt += Math.trunc(cn.vy / w.hz);
        if (cn.alt <= 0) { cn.alt = 0; cn.vy = cn.vy < -F(1.5) ? -Math.trunc(cn.vy / 3) : 0; }
      }
      if (cn.down === 1) { b.w = F(0.8); b.h = F(0.5); b.d = F(0.6); }
      p.y = -(cn.alt + b.h);
    }

    // hud
    const raceT = (pc.fin > 0 ? pc.fin : w.tick) - GO;
    label(w, 'hudlap', 'Lap ' + Math.min(pc.lap + 1, 3) + '/3');
    label(w, 'hudtime', 'Time ' + (g.mode === 0 ? '0.0' : tenths(raceT)));
    let place;
    if (pc.fin > 0) place = ac.fin > 0 && ac.fin < pc.fin ? 2 : 1;
    else if (ac.fin > 0) place = 2;
    else {
      const a = standing(w, pid), b2 = standing(w, aid);
      place = a[0] > b2[0] || (a[0] === b2[0] && a[1] <= b2[1]) ? 1 : 2;
    }
    const pl = place === 1 ? '1st' : '2nd';
    label(w, 'hudplace', pl);
    label(w, 'hudspeed', 'Speed ' + Math.trunc((abs(pc.spd) * 10) / ONE));
    const cd = w.tick < 60 ? '3' : w.tick < 120 ? '2' : w.tick < 180 ? '1' : w.tick < 240 ? 'Go' : ' ';
    label(w, 'count', cd);
    if (pc.fin > 0) {
      const bg = w.get(w.ids.get('panelbg'), 'box');
      bg.w = F(9); bg.h = F(8);
      label(w, 'p0', 'Finished');
      label(w, 'p1', 'Place ' + pl);
      label(w, 'p2', 'Total ' + tenths(pc.fin - GO));
      label(w, 'p3', 'Lap 1 ' + tenths(pc.t1));
      label(w, 'p4', 'Lap 2 ' + tenths(pc.t2));
      label(w, 'p5', 'Lap 3 ' + tenths(pc.t3));
      label(w, 'p6', 'Press Enter');
    }
  });
};
