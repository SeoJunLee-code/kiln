export default (k) => {
  const ONE = k.ONE;
  const m = (v) => Math.round((v * 1000) / ONE);
  const fxm = (v) => Math.round((v * ONE) / 1000);

  k.component('car', 'car state', [
    { name: 'ang', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 0 },
    { name: 'px', type: 'int', def: 0 },
    { name: 'pz', type: 'int', def: 0 },
    { name: 'ex', type: 'int', def: 0 },
    { name: 'ez', type: 'int', def: 0 },
    { name: 'primed', type: 'int', def: 0 },
    { name: 'gate', type: 'int', def: 0 },
    { name: 'lap', type: 'int', def: 0 },
    { name: 'pit', type: 'int', def: 0 },
    { name: 'cool', type: 'int', def: 0 },
    { name: 'done', type: 'int', def: 0 },
    { name: 'place', type: 'int', def: 0 },
    { name: 'ai', type: 'int', def: 0 },
    { name: 'wp', type: 'int', def: 0 },
    { name: 'l1', type: 'int', def: 0 },
    { name: 'l2', type: 'int', def: 0 },
    { name: 'l3', type: 'int', def: 0 },
  ]);
  k.component('race', 'race state', [
    { name: 't', type: 'int', def: 0 },
    { name: 'fin', type: 'int', def: 0 },
    { name: 'en', type: 'int', def: 1 },
  ]);

  // sine and cosine of every tenth of a degree, scale 1e7, by integer rotation
  const S7 = 10000000;
  const COS = [];
  const SIN = [];
  {
    let x = 10n ** 15n;
    let y = 0n;
    const C = 999998476913288n;
    const S = 1745328365898n;
    const U = 10n ** 15n;
    const D = 10n ** 8n;
    for (let i = 0; i < 3600; i++) {
      COS.push(Number(x / D));
      SIN.push(Number(y / D));
      const nx = (x * C - y * S) / U;
      const ny = (x * S + y * C) / U;
      x = nx;
      y = ny;
    }
  }
  const ix = (a) => Math.floor((((a % 36000) + 36000) % 36000) / 10);
  const norm = (a) => ((a % 36000) + 36000) % 36000;

  const TOP = 18000;
  const OFF = 8000;
  const REV = 6000;
  const HALF = 800;
  const AITOP = 15000;
  const ROAD = [
    [10, 38, 34, 44], [34, 38, 38, 44], [42, 38, 60, 44], [54, 24, 60, 44],
    [38, 24, 60, 30], [38, 8, 44, 30], [10, 8, 44, 14], [10, 8, 16, 44],
  ];
  const inR = (r, x, z) => x >= r[0] * 1000 && x < r[2] * 1000 && z >= r[1] * 1000 && z < r[3] * 1000;
  const onRoad = (x, z) => ROAD.some((r) => inR(r, x, z));
  // gates in order; the last one is the start line
  const GATES = [
    [52, 32, 62, 36], [36, 16, 46, 22], [24, 6, 28, 16], [8, 26, 18, 30], [20, 36, 22, 46],
  ];
  const WP = [[57, 41, 9500], [57, 27, 9500], [41, 27, 9500], [41, 11, 9500], [13, 11, 9500], [13, 41, 9500]];
  // the open ground inside the walls
  const CORR = [[8, 36, 62, 46], [52, 22, 62, 46], [36, 22, 62, 32], [36, 6, 46, 32], [8, 6, 46, 16], [8, 6, 18, 46]];
  const LANE = [39500, 42500];

  const tenths = (ticks) => Math.floor((ticks * 10) / 60);
  const fmt = (t10) => Math.floor(t10 / 10) + '.' + (t10 % 10);
  const ord = (n) => (n === 1 ? '1st' : '2nd');

  const setText = (w, name, text) => {
    const id = w.ids.get(name);
    const l = w.get(id, 'label');
    if (l.text !== text) l.text = text;
  };

  k.system((w) => {
    const r = w.get(w.ids.get('race'), 'race');
    r.t += 1;
    const go = r.t >= 180;
    const rt = r.t - 180;
    const pid = w.ids.get('player');
    const aid = w.ids.get('rival');
    const P = w.get(pid, 'car');
    const A = w.get(aid, 'car');

    for (const id of [pid, aid]) {
      const c = w.get(id, 'car');
      const p = w.get(id, 'pos');
      const v = w.get(id, 'vel');
      const x = m(p.x);
      const y = m(p.y);
      const z = m(p.z);
      const cx = x + HALF;
      const cz = z + HALF;

      // the gap: back onto the road before the ramp after about a second
      if (y > 0) {
        c.pit += 1;
        c.primed = 0;
        if (c.pit >= 60) {
          p.x = fxm(26000 - HALF);
          p.y = fxm(-800);
          p.z = fxm(LANE[id === pid ? 0 : 1] - HALF);
          v.x = 0;
          v.y = 0;
          v.z = 0;
          c.ang = 0;
          c.spd = 0;
          c.pit = 0;
          c.wp = 0;
        }
        continue;
      }
      c.pit = 0;

      // a wall stopped part of the last step: slow down and turn aside
      if (c.primed) {
        const dx = x - c.px;
        const dz = z - c.pz;
        const bx = Math.abs(c.ex) >= 40 && Math.abs(dx) * 10 < Math.abs(c.ex) * 4;
        const bz = Math.abs(c.ez) >= 40 && Math.abs(dz) * 10 < Math.abs(c.ez) * 4;
        const sx = c.ex >= 0 ? 1 : -1;
        const sz = c.ez >= 0 ? 1 : -1;
        const px = cx + (bx ? sx * 1200 : 0);
        const pz = cz + (bz ? sz * 1200 : 0);
        if ((bx || bz) && CORR.some((q) => inR(q, px, pz))) {
          // a cone, not a wall: it costs a little speed
          c.spd = Math.trunc((c.spd * 97) / 100);
        } else if (bx || bz) {
          const back = c.spd < 0 ? 18000 : 0;
          const m0 = norm(c.ang + back);
          const tgt = bx && bz ? m0 + 18000 : bx ? 18000 - m0 : -m0;
          const d = ((((tgt - m0) % 36000) + 36000 + 18000) % 36000) - 18000;
          const m1 = m0 + Math.trunc((d * 6) / 10);
          c.ang = norm(m1 - back);
          const f = bx && bz ? S7 : bx ? Math.abs(COS[ix(m0)]) : Math.abs(SIN[ix(m0)]);
          c.spd = Math.trunc((c.spd * (S7 - Math.trunc((f * 7) / 10))) / S7);
          w.emit('hit');
        }
      }

      const air = y < -850;
      let thr = 0;
      let steer = 0;
      let target = AITOP;
      const human = id === pid && !c.ai;
      if (human) {
        if (c.done === 0) {
          if (w.on('up')) thr = 1;
          else if (w.on('down')) thr = -1;
          if (w.on('left')) steer -= 1000;
          if (w.on('right')) steer += 1000;
        }
      } else {
        const wp = WP[c.wp % 6];
        const ddx = wp[0] * 1000 - cx;
        const ddz = wp[1] * 1000 - cz;
        const ax = Math.abs(ddx);
        const az = Math.abs(ddz);
        const dist = Math.max(ax, az) + Math.trunc(Math.min(ax, az) / 2) + 1;
        if (dist < 4500) c.wp = (c.wp + 1) % 6;
        const ca = COS[ix(c.ang)];
        const sa = SIN[ix(c.ang)];
        const cross = ca * ddz - sa * ddx;
        const dot = ca * ddx + sa * ddz;
        if (dot < 0) steer = cross >= 0 ? 1000 : -1000;
        else steer = Math.max(-1000, Math.min(1000, Math.trunc((Math.trunc(cross / S7) * 6000) / dist)));
        if (dist < 12000) target = wp[2];
        if (c.spd < target) thr = 1;
        else if (c.spd > target + 500) thr = -1;
      }

      let spd = c.spd;
      if (!go) {
        spd = 0;
      } else if (!air) {
        const cap = onRoad(cx, cz) ? (human ? TOP : AITOP) : OFF;
        if (thr > 0) {
          if (spd < 0) spd += 500;
          else if (spd < cap) spd = Math.min(cap, spd + (human ? 233 : 170));
        } else if (thr < 0) {
          if (spd > 0) spd -= 500;
          else spd = Math.max(-REV, spd - 150);
        } else if (spd > 0) spd = Math.max(0, spd - 83);
        else if (spd < 0) spd = Math.min(0, spd + 83);
        if (spd > cap) spd = Math.max(cap, spd - 400);
        const as = Math.abs(spd);
        if (as >= 300 && steer !== 0) {
          const rate = Math.trunc((170 * Math.min(as, 3000)) / 3000);
          const sg = spd < 0 ? -1 : 1;
          c.ang = norm(c.ang + Math.trunc((sg * steer * rate) / 1000));
        }
      }
      c.spd = spd;

      const cs = COS[ix(c.ang)];
      const sn = SIN[ix(c.ang)];
      if (!air) {
        const vx = Math.round((spd * cs) / S7);
        const vz = Math.round((spd * sn) / S7);
        v.x = fxm(vx);
        v.z = fxm(vz);
        c.px = x;
        c.pz = z;
        c.ex = Math.trunc(vx / 60);
        c.ez = Math.trunc(vz / 60);
        c.primed = go ? 1 : 0;
      } else {
        c.primed = 0;
      }

      // the ramp throws a car up, more the faster it goes
      if (c.cool > 0) c.cool -= 1;
      else if (!air && spd > 2000 && cs > 3000000 && cx >= 36000 && cx < 38000 && cz >= 38000 && cz <= 44000) {
        v.y = fxm(-Math.trunc((spd * 42) / 100));
        c.cool = 30;
      }

      // gates: every part of the loop in order, then the line
      if (go && c.done === 0 && inR(GATES[c.gate], cx, cz)) {
        if (c.gate < 4) c.gate += 1;
        else {
          c.gate = 0;
          c.lap += 1;
          if (c.lap === 1) c.l1 = rt;
          else if (c.lap === 2) c.l2 = rt;
          else {
            c.l3 = rt;
            c.done = rt + 1;
            c.place = id === pid ? (A.done > 0 ? 2 : 1) : 0;
          }
        }
      }

      w.get(id, 'rot').angle = fxm(((9000 - c.ang) * 10) / 100);
      if (id === pid) {
        const e = w.get(id, 'eye');
        e.x = fxm(-Math.round((cs * 7) / (S7 / 1000)));
        e.y = fxm(-3200);
        e.z = fxm(-Math.round((sn * 7) / (S7 / 1000)));
      }
    }

    // the two cars cannot pass through each other: push them apart
    {
      const pp = w.get(pid, 'pos');
      const ap = w.get(aid, 'pos');
      if (m(pp.y) <= 0 && m(ap.y) <= 0) {
        const dx = m(ap.x) - m(pp.x);
        const dz = m(ap.z) - m(pp.z);
        const ox = 1700 - Math.abs(dx);
        const oz = 1700 - Math.abs(dz);
        if (ox > 0 && oz > 0) {
          if (ox < oz) {
            const s = dx >= 0 ? 1 : -1;
            const h = Math.ceil(ox / 2);
            pp.x = fxm(m(pp.x) - s * h);
            ap.x = fxm(m(ap.x) + s * h);
          } else {
            const s = dz >= 0 ? 1 : -1;
            const h = Math.ceil(oz / 2);
            pp.z = fxm(m(pp.z) - s * h);
            ap.z = fxm(m(ap.z) + s * h);
          }
          P.primed = 0;
          A.primed = 0;
        }
      }
    }

    // place: laps, then gates, then distance to the next gate
    const dist = (c, id) => {
      const p = w.get(id, 'pos');
      const g = GATES[c.gate];
      const gx = ((g[0] + g[2]) * 500) - (m(p.x) + HALF);
      const gz = ((g[1] + g[3]) * 500) - (m(p.z) + HALF);
      return Math.abs(gx) + Math.abs(gz);
    };
    let place = 1;
    if (P.done > 0) place = P.place;
    else if (A.done > 0) place = 2;
    else {
      const kp = P.lap * 10 + P.gate;
      const ka = A.lap * 10 + A.gate;
      if (ka > kp || (ka === kp && dist(A, aid) < dist(P, pid))) place = 2;
    }

    // screen
    const ph = r.t < 60 ? '3' : r.t < 120 ? '2' : r.t < 180 ? '1' : r.t < 240 ? 'Go' : ' ';
    setText(w, 'banner', ph);
    const shown = P.done > 0 ? P.done - 1 : Math.max(0, rt);
    setText(w, 'hud_time', fmt(tenths(shown)));
    setText(w, 'hud_lap', 'Lap ' + Math.min(3, P.lap + 1) + '/3');
    setText(w, 'hud_place', ord(place));
    setText(w, 'hud_speed', Math.round((Math.abs(P.spd) * 5) / 1000) + ' km/h');

    if (P.done > 0) {
      if (r.fin === 0) {
        r.fin = 1;
        const t1 = tenths(P.l1);
        const t2 = tenths(P.l2);
        const t3 = tenths(P.l3);
        setText(w, 'f1', 'Finished');
        setText(w, 'f2', ord(P.place));
        setText(w, 'f3', 'Total ' + fmt(t3));
        setText(w, 'f4', 'Lap 1  ' + fmt(t1));
        setText(w, 'f5', 'Lap 2  ' + fmt(t2 - t1));
        setText(w, 'f6', 'Lap 3  ' + fmt(t3 - t2));
        setText(w, 'f7', 'Press Enter');
        const pn = w.ids.get('panel');
        w.add(pn, 'box', { w: fxm(11000), h: fxm(8000), d: fxm(1000) });
        w.add(pn, 'sprite', { glyph: '', color: '#101820', image: '', mesh: '' });
      }
      const en = w.on('enter');
      if (en && !r.en && rt - P.done > 30) w.emit('toTitle');
      r.en = en ? 1 : 0;
    }
  });
};
