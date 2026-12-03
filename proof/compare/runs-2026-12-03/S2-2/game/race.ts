// Lap race: driving, lap logic, the computer car, camera and screen text.
// Everything is fixed-point (16.16); no floats at run time.
export default (k) => {
  const ONE = 65536;
  const fx = k.fx, mul = k.mul, div = k.div;
  const abs = (v) => (v < 0 ? -v : v);
  const sgn = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

  // ---- the track (same plan as race.kiln: '#' wall) ----
  const CELL = 3;
  const W = [];
  W.push('#'.repeat(31));
  for (let i = 0; i < 4; i++) W.push('#' + '.'.repeat(14) + '######' + '.'.repeat(9) + '#');
  W.push('#....######....######....#....#');
  for (let i = 0; i < 4; i++) W.push('#....######..............#....#');
  for (let i = 0; i < 6; i++) W.push('#....' + '#'.repeat(21) + '....#');
  for (let i = 0; i < 4; i++) W.push('#' + '.'.repeat(29) + '#');
  W.push('#'.repeat(31));
  const wall = (c, r) => (r < 0 || r >= W.length || c < 0 || c >= 31 ? true : W[r][c] === '#');
  const rough = (c, r) => {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (wall(c + dc, r + dr)) return true;
    return false;
  };

  // blocks of 5x5 cells in the order of the loop; block 0 is entered at the line
  const PATH = [[1, 0], [2, 0], [2, 1], [3, 1], [4, 1], [4, 0], [5, 0], [5, 1], [5, 2], [5, 3], [4, 3], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1], [0, 0]];
  const N = PATH.length;
  const PIDX = [];
  for (let r = 0; r < 4; r++) { PIDX.push([-1, -1, -1, -1, -1, -1]); }
  PATH.forEach((p, i) => { PIDX[p[1]][p[0]] = i; });
  const centre = (i) => [fx((5 * PATH[i][0] + 3) * CELL), fx((5 * PATH[i][1] + 3) * CELL)];
  const dirOf = (a, b) => [sgn(PATH[b][0] - PATH[a][0]), sgn(PATH[b][1] - PATH[a][1])];
  // turnAt[i]: the loop changes direction at block i
  const turnAt = PATH.map((_, i) => {
    const a = dirOf((i + N - 1) % N, i), b = dirOf(i, (i + 1) % N);
    return a[0] !== b[0] || a[1] !== b[1];
  });

  // ---- numbers ----
  const TOP = fx(18), ACC = fx(10), BRK = fx(26), REV = fx(6), COAST = fx(6);
  const ROUGHTOP = fx(8), ROUGHDEC = fx(24);
  const TURN = fx(2.3 / 60); // radians per tick at full steer
  const AITOP = fx(14.5);
  const GO = 180;
  const HALF = fx(0.7); // half of the car box
  const SIZE = fx(1.4);

  k.component('car', 'a racing car', [
    { name: 'kind', type: 'int', def: 0 }, // 1 player, 2 computer, 3 player driven by the computer (test)
    { name: 'speed', type: 'fx', def: 0 },
    { name: 'hx', type: 'fx', def: 0 },
    { name: 'hz', type: 'fx', def: 0 },
    { name: 'sx', type: 'fx', def: 0 },
    { name: 'sz', type: 'fx', def: 0 },
    { name: 'prog', type: 'int', def: 0 },
    { name: 'lt', type: 'int', def: 0 },
    { name: 'l1', type: 'int', def: 0 },
    { name: 'l2', type: 'int', def: 0 },
    { name: 'l3', type: 'int', def: 0 },
    { name: 'fin', type: 'int', def: 0 },
    { name: 'place', type: 'int', def: 0 },
    { name: 'wp', type: 'int', def: 0 },
    { name: 'fall', type: 'int', def: 0 },
    { name: 'ramp', type: 'int', def: 0 },
    { name: 'cool', type: 'int', def: 0 },
    { name: 'cx', type: 'fx', def: 0 },
    { name: 'cz', type: 'fx', def: 0 },
    { name: 'px', type: 'fx', def: 0 },
    { name: 'pz', type: 'fx', def: 0 },
  ]);
  k.component('race', 'race state', [
    { name: 't0', type: 'int', def: -1 },
    { name: 'sent', type: 'int', def: 0 },
    { name: 'back', type: 'int', def: 0 },
  ]);

  // heading angle in degrees (0: +z, 90: +x) from the heading vector
  const angOf = (hx, hz) => {
    const ax = abs(hx), az = abs(hz);
    const lo = ax < az ? ax : az, hi = ax < az ? az : ax;
    const t = hi === 0 ? 0 : div(lo, hi);
    const base = mul(fx(45), t) + mul(fx(15.6), mul(t, ONE - t));
    const phi = ax >= az ? fx(90) - base : base;
    if (hx >= 0 && hz >= 0) return phi;
    if (hx >= 0) return fx(180) - phi;
    if (hz < 0) return fx(180) + phi;
    return fx(360) - phi;
  };
  const norm = (o, a, b) => {
    const m = mul(o[a], o[a]) + mul(o[b], o[b]);
    if (m === 0) return;
    for (let i = 0; i < 5; i++) {
      const q = mul(o[a], o[a]) + mul(o[b], o[b]);
      const s = (fx(3) - q) >> 1;
      o[a] = mul(o[a], s);
      o[b] = mul(o[b], s);
    }
  };
  const tstr = (t) => `${Math.trunc(t / 10)}.${t % 10}`;
  const ord = (n) => (n === 1 ? '1st' : '2nd');

  const setText = (w, name, text) => {
    const id = w.ids.get(name);
    if (id === undefined) return;
    const l = w.get(id, 'label');
    if (l && l.text !== text) l.text = text;
  };

  k.system((w) => {
    const hudId = w.ids.get('hud');
    if (hudId === undefined) return;
    const R = w.get(hudId, 'race');
    if (R.t0 < 0) R.t0 = w.tick;
    const rt = w.tick - R.t0;
    const started = rt >= GO;
    const racing = started;
    if (rt === GO) w.emit('go');
    const tenths = started ? Math.trunc((rt - GO) / 6) : 0;

    const cars = w.query('car', 'pos', 'vel');
    const pl = w.ids.get('player'), ai = w.ids.get('rival');

    for (const id of cars) {
      const c = w.get(id, 'car'), pos = w.get(id, 'pos'), vel = w.get(id, 'vel');
      const body = w.get(id, 'body');
      const grounded = body.grounded === 1;
      const ctr = [pos.x + HALF, pos.z + HALF];
      const col = Math.floor(ctr[0] / (CELL * ONE)), row = Math.floor(ctr[1] / (CELL * ONE));
      if (c.cool > 0) c.cool--;

      // wall / cone hit: the engine stopped part of the move
      if (racing && c.cool === 0) {
        const ax = abs(pos.x - c.px), az = abs(pos.z - c.pz);
        const ex = abs(c.cx), ez = abs(c.cz);
        const minE = fx(0.02);
        const bx = ex > minE && ax < (ex >> 2);
        const bz = ez > minE && az < (ez >> 2);
        if (bx || bz) {
          // turn the blocked part of the heading round, so the car is deflected
          // a wall beside the car (not a cone or a car) turns it away
          const reach = fx(1.0);
          const wx = bx && wall(Math.floor((ctr[0] + sgn(c.cx) * reach) / (CELL * ONE)), row);
          const wz = bz && wall(col, Math.floor((ctr[1] + sgn(c.cz) * reach) / (CELL * ONE)));
          if (wx || wz) {
            if (wx) c.hx = -(c.hx >> 1);
            if (wz) c.hz = -(c.hz >> 1);
            if (c.speed < 0) { c.hx = -c.hx; c.hz = -c.hz; }
            norm(c, 'hx', 'hz');
            c.speed = mul(c.speed, fx(0.45));
          } else {
            c.speed = mul(c.speed, fx(0.7));
          }
          c.cool = 12;
        }
      }

      // inputs
      let up = false, down = false, left = false, right = false;
      let vt = TOP;
      if (c.kind === 1) {
        up = w.on('up'); down = w.on('down'); left = w.on('left'); right = w.on('right');
      } else if (c.kind === 2 || c.kind === 3) {
        // follow the loop: aim at the middle of the next block
        let tgt = centre(c.wp % N);
        let dx = tgt[0] - ctr[0], dz = tgt[1] - ctr[1];
        let dist = abs(dx) + abs(dz);
        if (dist < fx(7)) { c.wp++; tgt = centre(c.wp % N); dx = tgt[0] - ctr[0]; dz = tgt[1] - ctr[1]; dist = abs(dx) + abs(dz); }
        const rightness = mul(dz, c.hx) - mul(dx, c.hz);
        const s = dist === 0 ? 0 : div(rightness, dist);
        if (s > fx(0.04)) right = true; else if (s < -fx(0.04)) left = true;
        vt = c.kind === 3 ? fx(17) : AITOP;
        const sharp = abs(s);
        if (sharp > fx(0.3)) vt = fx(8);
        if (turnAt[c.wp % N] && dist < fx(18)) vt = fx(8.5);
        if (c.speed > vt) down = true; else up = true;
        if (c.fin > 0) { up = false; down = c.speed > 0; left = false; right = false; }
      }
      if (c.kind === 1 && c.fin > 0) { up = false; down = false; left = false; right = false; }

      const isRough = grounded ? rough(col, row) : false;
      if (!racing) {
        c.speed = 0;
      } else if (grounded) {
        if (c.kind === 2 || c.kind === 3) {
          if (up) c.speed += Math.trunc(ACC / 60);
          else if (down) c.speed -= Math.trunc(BRK * 0.8 / 60);
        } else if (up) c.speed += Math.trunc(ACC / 60);
        else if (down) {
          if (c.speed > fx(0.3)) c.speed -= Math.trunc(BRK / 60);
          else c.speed -= Math.trunc(ACC * 0.6 / 60);
        } else {
          const d = Math.trunc(COAST / 60);
          if (c.speed > d) c.speed -= d; else if (c.speed < -d) c.speed += d; else c.speed = 0;
        }
        if (c.fin > 0 && c.kind !== 2 && c.kind !== 3) {
          const d = Math.trunc(fx(12) / 60);
          if (c.speed > d) c.speed -= d; else c.speed = 0;
        }
        const cap = isRough ? ROUGHTOP : TOP;
        if (c.speed > cap) c.speed -= Math.trunc(ROUGHDEC / 60);
        if (c.speed > cap && !isRough) c.speed = cap;
        if (c.speed < -REV) c.speed = -REV;
        // steering: only while moving
        const steer = (right ? 1 : 0) - (left ? 1 : 0);
        const sp = abs(c.speed);
        if (steer !== 0 && sp > fx(0.2)) {
          const f = sp >= fx(4) ? ONE : div(sp, fx(4));
          const a = mul(TURN, f) * steer * (c.speed < 0 ? -1 : 1);
          const cs = ONE - (mul(a, a) >> 1);
          const nx = mul(c.hx, cs) - mul(c.hz, a);
          const nz = mul(c.hx, a) + mul(c.hz, cs);
          c.hx = nx; c.hz = nz;
          norm(c, 'hx', 'hz');
        }
      }
      if (racing) {
        vel.x = mul(c.hx, c.speed);
        vel.z = mul(c.hz, c.speed);
      } else { vel.x = 0; vel.z = 0; }
      c.cx = Math.trunc(vel.x / 60);
      c.cz = Math.trunc(vel.z / 60);

      // the ramp: leaves the ground at speed, going west along the bottom straight
      if (c.ramp > 0) c.ramp--;
      if (racing && grounded && c.ramp === 0 && c.speed > fx(3) && vel.x < 0 &&
          ctr[0] > fx(42) && ctr[0] < fx(43.8) && ctr[1] > fx(51) && ctr[1] < fx(57)) {
        vel.y = -mul(c.speed, fx(0.5));
        c.ramp = 30;
      }

      // the gap
      if (pos.y > fx(0.4)) {
        c.fall++;
        if (c.fall >= 50) {
          pos.x = fx(60) - HALF; pos.z = fx(54) - HALF; pos.y = -fx(0.7);
          vel.x = 0; vel.y = 0; vel.z = 0;
          c.speed = 0; c.hx = -ONE; c.hz = 0; c.fall = 0; c.cx = 0; c.cz = 0;
          c.sx = c.hx; c.sz = c.hz;
        }
      } else c.fall = 0;

      // laps
      if (racing && c.fin === 0) {
        const bc = Math.floor(col / 5), br = Math.floor(row / 5);
        const idx = bc >= 0 && bc < 6 && br >= 0 && br < 4 ? PIDX[br][bc] : -1;
        if (idx >= 0 && idx === c.prog % N) {
          c.prog++;
          if (idx === 0 && c.prog > 1) {
            const lap = (c.prog - 1) / N;
            const span = tenths - c.lt;
            if (lap === 1) c.l1 = span; else if (lap === 2) c.l2 = span; else c.l3 = span;
            c.lt = tenths;
            w.emit('lap' + lap);
            if (lap === 3) {
              c.fin = rt;
              const other = c.kind === 2 ? pl : ai;
              const oc = other === undefined ? null : w.get(other, 'car');
              c.place = oc && oc.fin > 0 && oc.fin <= rt ? 2 : 1;
              w.emit(c.kind === 2 ? 'rivalfinish' : 'finish');
            }
          }
        }
      }
    }

    // two cars do not pass through each other
    if (pl !== undefined && ai !== undefined) {
      const pa = w.get(pl, 'pos'), pb = w.get(ai, 'pos');
      const ca = w.get(pl, 'car'), cb = w.get(ai, 'car');
      const dx = pa.x - pb.x, dz = pa.z - pb.z;
      const ox = SIZE - abs(dx), oz = SIZE - abs(dz);
      if (ox > 0 && oz > 0 && abs(pa.y - pb.y) < fx(0.5)) {
        if (ox < oz) {
          const h = (ox >> 1) + 1;
          const s = dx >= 0 ? 1 : -1;
          pa.x += s * h; pb.x -= s * h;
        } else {
          const h = (oz >> 1) + 1;
          const s = dz >= 0 ? 1 : -1;
          pa.z += s * h; pb.z -= s * h;
        }
        ca.speed = mul(ca.speed, fx(0.97));
        cb.speed = mul(cb.speed, fx(0.97));
      }
    }

    // remember where each car is, then draw
    for (const id of cars) {
      const c = w.get(id, 'car'), pos = w.get(id, 'pos');
      c.px = pos.x; c.pz = pos.z;
      const name = c.kind === 2 ? 'r' : 'p';
      const body = w.ids.get(name + '_body'), nose = w.ids.get(name + '_nose');
      const ang = angOf(c.hx, c.hz);
      if (body !== undefined) {
        const bp = w.get(body, 'pos');
        bp.x = pos.x + HALF - fx(0.5); bp.z = pos.z + HALF - fx(1.1); bp.y = pos.y;
        w.get(body, 'rot').angle = ang;
      }
      if (nose !== undefined) {
        const np = w.get(nose, 'pos');
        np.x = pos.x + HALF + mul(c.hx, fx(1.05)) - fx(0.35);
        np.z = pos.z + HALF + mul(c.hz, fx(1.05)) - fx(0.25);
        np.y = pos.y + fx(0.08);
        w.get(nose, 'rot').angle = ang;
      }
      if (name === 'p') {
        // camera: behind and above, turning smoothly with the car
        c.sx += (c.hx - c.sx) >> 2;
        c.sz += (c.hz - c.sz) >> 2;
        let sx = c.sx, sz = c.sz;
        const m = mul(sx, sx) + mul(sz, sz);
        if (m < fx(0.05)) { sx = c.hx; sz = c.hz; }
        const o = { sx, sz };
        norm(o, 'sx', 'sz');
        const eye = w.get(id, 'eye');
        eye.x = -mul(o.sx, fx(8.5));
        eye.z = -mul(o.sz, fx(8.5));
        eye.y = -fx(4.2);
      }
    }

    // screen text
    if (pl === undefined) return;
    const p = w.get(pl, 'car');
    const r = ai === undefined ? null : w.get(ai, 'car');
    const lapNo = p.fin > 0 ? 3 : 1 + Math.trunc(Math.max(0, p.prog - 1) / N);
    const score = (c, id) => {
      if (c.fin > 0) return 1e9 - c.fin;
      const pos = w.get(id, 'pos');
      const t = centre(c.prog % N);
      const d = abs(t[0] - pos.x - HALF) + abs(t[1] - pos.z - HALF);
      return c.prog * 100000 - Math.trunc(d / ONE);
    };
    let place = p.place;
    if (p.fin === 0) place = r && score(r, ai) > score(p, pl) ? 2 : 1;
    setText(w, 'h_lap', `Lap ${lapNo}/3`);
    setText(w, 'h_time', `Time ${tstr(p.fin > 0 ? p.l1 + p.l2 + p.l3 : tenths)}`);
    setText(w, 'h_place', ord(place));
    setText(w, 'h_speed', `Speed ${Math.trunc((abs(p.speed) * 3) / ONE)}`);
    const cd = rt < 60 ? '3' : rt < 120 ? '2' : rt < 180 ? '1' : rt < 240 ? 'Go' : '';
    setText(w, 'h_count', cd);
    if (p.fin > 0) {
      setText(w, 'f_title', 'Finished');
      setText(w, 'f_place', `Place ${ord(p.place)}`);
      setText(w, 'f_total', `Total ${tstr(p.l1 + p.l2 + p.l3)}`);
      setText(w, 'f_l1', `Lap 1 ${tstr(p.l1)}`);
      setText(w, 'f_l2', `Lap 2 ${tstr(p.l2)}`);
      setText(w, 'f_l3', `Lap 3 ${tstr(p.l3)}`);
      setText(w, 'f_hint', 'Press Enter');
      const pn = w.ids.get('f_panel');
      if (pn !== undefined) w.get(pn, 'sprite').color = '#101820';
      if (rt - p.fin > 30 && w.on('enter') && R.back === 0) { R.back = 1; w.emit('back'); }
    }
  });
};
