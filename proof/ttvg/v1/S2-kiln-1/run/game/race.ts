export default (k) => {
  k.component('game', 'race state', ['mode', 'tm', 't', 'was', 'demo', 'init', 'place'].map((name) => ({ name, type: 'int', def: 0 })));
  k.component('racer', 'car state', [
    { name: 'x', type: 'int', def: 0 }, { name: 'z', type: 'int', def: 0 }, { name: 'h', type: 'int', def: 0 }, { name: 'vh', type: 'int', def: 0 },
    { name: 'sp', type: 'int', def: 0 }, { name: 'hd', type: 'int', def: 0 }, { name: 'fall', type: 'int', def: 0 }, { name: 'air', type: 'int', def: 0 },
    { name: 'p', type: 'int', def: 0 }, { name: 'sv', type: 'int', def: 0 }, { name: 'cp', type: 'int', def: 0 }, { name: 'laps', type: 'int', def: 0 },
    { name: 'lt1', type: 'int', def: 0 }, { name: 'lt2', type: 'int', def: 0 }, { name: 'lt3', type: 'int', def: 0 }, { name: 'lastT', type: 'int', def: 0 },
    { name: 'fin', type: 'int', def: 0 }, { name: 'rp', type: 'int', def: 0 }, { name: 'ai', type: 'int', def: 0 },
  ]);
  k.component('cone', 'loose cone', [
    { name: 'x', type: 'int', def: 0 }, { name: 'z', type: 'int', def: 0 }, { name: 'vx', type: 'int', def: 0 }, { name: 'vz', type: 'int', def: 0 },
    { name: 'ang', type: 'int', def: 0 }, { name: 'spin', type: 'int', def: 0 }, { name: 'hx', type: 'int', def: 0 }, { name: 'hz', type: 'int', def: 0 },
  ]);

  // ---------- track (cells; one cell = 1 unit; state below is milli-units) ----------
  const GW = 58, GH = 38;
  const SEGP = [[8, 7], [46, 7], [46, 17], [32, 17], [32, 29], [8, 29]];
  const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const SEG = [];
  let L = 0;
  for (let i = 0; i < 6; i++) {
    const a = SEGP[i], b = SEGP[(i + 1) % 6];
    const len = (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])) * 1000;
    SEG.push({ ax: a[0] * 1000 + 500, az: a[1] * 1000 + 500, dx: sgn(b[0] - a[0]), dz: sgn(b[1] - a[1]), len, cum: L });
    L += len;
  }
  const S0 = 3500; // the start line is 3.5 cells along the first stretch
  const near = (x, z, m) => {
    for (let i = 0; i < 6; i++) {
      const a = SEGP[i], b = SEGP[(i + 1) % 6];
      if (x >= Math.min(a[0], b[0]) - m && x <= Math.max(a[0], b[0]) + m && z >= Math.min(a[1], b[1]) - m && z <= Math.max(a[1], b[1]) + m) return true;
    }
    return false;
  };
  const MAP = [];
  for (let z = 0; z < GH; z++) {
    let row = '';
    for (let x = 0; x < GW; x++) {
      let ch = '.';
      if (near(x, z, 2)) ch = 'R';
      else if (near(x, z, 4)) ch = ',';
      else {
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (near(x + dx, z + dz, 4)) ch = '#';
      }
      if ((ch === 'R' || ch === ',') && z >= 3 && z <= 11) {
        if (x >= 24 && x <= 26) ch = 'P';
        else if (x >= 27 && x <= 30) ch = 'G';
      }
      row += ch;
    }
    MAP.push(row);
  }
  const terr = (x, z) => {
    const cx = Math.floor(x / 1000), cz = Math.floor(z / 1000);
    if (cx < 0 || cz < 0 || cx >= GW || cz >= GH) return '.';
    return MAP[cz][cx];
  };
  const solidCell = (cx, cz) => {
    if (cx < 0 || cz < 0 || cx >= GW || cz >= GH) return true;
    const c = MAP[cz][cx];
    return c === '#' || c === '.';
  };

  // ---------- integer maths ----------
  const sn = (a0) => {
    let a = ((a0 % 360000) + 360000) % 360000;
    let neg = 1;
    if (a > 180000) { a -= 180000; neg = -1; }
    const S = a * (180000 - a);
    return neg * Math.trunc((4000 * S) / (40500000000 - S));
  };
  const cs = (a) => sn(a + 90000);
  const isq = (n) => {
    if (n <= 0) return 0;
    let x = n, y = Math.trunc((x + 1) / 2);
    while (y < x) { x = y; y = Math.trunc((x + Math.trunc(n / x)) / 2); }
    return x;
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const F = (m) => Math.trunc((m * k.ONE) / 1000);
  const wrapL = (s) => ((s % L) + L) % L;

  const arc = (x, z) => {
    let best = 1e18, s = 0;
    for (const g of SEG) {
      const al = clamp((x - g.ax) * g.dx + (z - g.az) * g.dz, 0, g.len);
      const qx = g.ax + g.dx * al, qz = g.az + g.dz * al;
      const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
      if (d2 < best) { best = d2; s = g.cum + al; }
    }
    return wrapL(s - S0);
  };
  const pointAt = (sr) => {
    const s = wrapL(sr + S0);
    for (const g of SEG) if (s < g.cum + g.len) return [g.ax + g.dx * (s - g.cum), g.az + g.dz * (s - g.cum)];
    return [SEG[0].ax, SEG[0].az];
  };

  // ---------- helpers on entities ----------
  const put = (w, id, xm, hm, zm) => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    p.x = F(xm) - Math.trunc(b.w / 2);
    p.z = F(zm) - Math.trunc(b.d / 2);
    p.y = -F(hm) - b.h;
  };
  const mk = (w, name, x, y, z, bw, bh, bd, color) => {
    const id = w.spawn(name);
    w.add(id, 'pos', { x: F(x), y: F(y), z: F(z) });
    w.add(id, 'box', { w: F(bw), h: F(bh), d: F(bd) });
    w.add(id, 'sprite', { glyph: '', color, image: '', mesh: '' });
    return id;
  };
  const buildWorld = (w) => {
    let n = 0;
    const col = { '#': 'slategray', R: 'dimgray', ',': 'olivedrab', P: 'dimgray' };
    for (let z = 0; z < GH; z++) {
      let x = 0;
      while (x < GW) {
        const ch = MAP[z][x];
        if (col[ch]) {
          let x2 = x;
          while (x2 < GW && MAP[z][x2] === ch) x2++;
          if (ch === '#') mk(w, 'wall' + n, x * 1000, -1200, z * 1000, (x2 - x) * 1000, 1200, 1000, col[ch]);
          else mk(w, 'floor' + n, x * 1000, 0, z * 1000, (x2 - x) * 1000, 1000, 1000, col[ch]);
          n++;
          x = x2;
        } else x++;
      }
    }
    for (let i = 0; i < 3; i++) mk(w, 'step' + i, (24 + i) * 1000, -140 * (i + 1), 3000, 1000, 140 * (i + 1), 9000, 'orange');
    mk(w, 'startline', 11900, -50, 5000, 250, 50, 5000, 'white');
  };

  const startOf = (r, x, z) => {
    r.x = x; r.z = z; r.h = 0; r.vh = 0; r.sp = 0; r.hd = 270000; r.fall = 0; r.air = 0; r.rp = 0;
    const sr = arc(x, z);
    r.sv = sr; r.p = sr > L / 2 ? sr - L : sr; r.cp = 1; r.laps = 0; r.lt1 = 0; r.lt2 = 0; r.lt3 = 0; r.lastT = 0; r.fin = 0;
  };
  const resetCars = (w) => {
    startOf(w.get(w.ids.get('car'), 'racer'), 10500, 6500);
    startOf(w.get(w.ids.get('ai'), 'racer'), 8500, 8500);
  };
  const resetCones = (w) => {
    for (const id of w.query('cone', 'pos')) {
      const c = w.get(id, 'cone'), p = w.get(id, 'pos'), b = w.get(id, 'box');
      if (!c.hx) {
        c.hx = Math.trunc(((p.x + Math.trunc(b.w / 2)) * 1000) / k.ONE);
        c.hz = Math.trunc(((p.z + Math.trunc(b.d / 2)) * 1000) / k.ONE);
      }
      c.x = c.hx; c.z = c.hz; c.vx = 0; c.vz = 0; c.ang = 0; c.spin = 0;
      w.get(id, 'rot').angle = 0;
    }
  };

  // ---------- car physics ----------
  const drive = (r, steer, thr) => {
    const ty = terr(r.x, r.z);
    if (r.fall > 0) {
      r.fall--; r.vh -= 500; r.h += Math.trunc(r.vh / 60); r.sp = Math.trunc((r.sp * 90) / 100);
      r.x += Math.trunc((r.sp * -sn(r.hd)) / 60000); r.z += Math.trunc((r.sp * -cs(r.hd)) / 60000);
      if (r.fall === 0) {
        const oldSv = r.sv;
        r.x = 22500; r.z = r.ai ? 8500 : 6500; r.h = 0; r.vh = 0; r.sp = 0; r.hd = 270000; r.air = 0; r.rp = 0;
        const sr = arc(r.x, r.z);
        let d = sr - oldSv; if (d > L / 2) d -= L; if (d < -L / 2) d += L;
        r.p += d; r.sv = sr;
      }
      return;
    }
    if (!r.air) {
      const rough = ty === ',';
      const topF = rough ? 7000 : 16000, topR = rough ? -3000 : -6000;
      if (thr > 0) r.sp += r.sp < 0 ? 400 : 150;
      else if (thr < 0) r.sp -= r.sp > 0 ? 333 : 100;
      else if (r.sp > 0) r.sp = Math.max(0, r.sp - 100);
      else if (r.sp < 0) r.sp = Math.min(0, r.sp + 100);
      if (r.sp > topF) r.sp = Math.max(topF, r.sp - 250);
      if (r.sp < topR) r.sp = Math.min(topR, r.sp + 250);
    }
    const as = Math.abs(r.sp);
    if (as > 150) {
      const rate = 120000 - Math.trunc((30000 * Math.min(as, 16000)) / 16000);
      const scale = Math.min(as, 4000);
      const dh = Math.trunc((Math.trunc((steer * rate) / 1000) * scale) / 4000 / 60);
      r.hd = (((r.hd + (r.sp > 0 ? dh : -dh)) % 360000) + 360000) % 360000;
    }
    r.x += Math.trunc((r.sp * -sn(r.hd)) / 60000);
    r.z += Math.trunc((r.sp * -cs(r.hd)) / 60000);
    const ty2 = terr(r.x, r.z);
    if (r.air) {
      r.vh -= 500; r.h += Math.trunc(r.vh / 60);
      if (r.h <= 0 && r.vh < 0) {
        if (ty2 === 'G' || ty2 === '.') { r.fall = 60; r.air = 0; }
        else { r.h = 0; r.vh = 0; r.air = 0; }
      }
    } else {
      if (ty2 === 'P') { r.h = clamp(Math.trunc(((r.x - 24000) * 400) / 3000), 0, 400); r.rp = 1; }
      else {
        if (r.rp && r.x >= 27000 && r.sp > 0) { r.air = 1; r.vh = Math.trunc((r.sp * 45) / 100); }
        else r.h = 0;
        r.rp = 0;
      }
      if (ty2 === 'G' && !r.air) { r.fall = 60; r.vh = 0; }
    }
  };
  const R = 550;
  const walls = (r) => {
    if (r.h > 900 || r.fall > 0) return;
    const cx = Math.floor(r.x / 1000), cz = Math.floor(r.z / 1000);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!solidCell(cx + dx, cz + dz)) continue;
      const x0 = (cx + dx) * 1000, z0 = (cz + dz) * 1000;
      const qx = clamp(r.x, x0, x0 + 1000), qz = clamp(r.z, z0, z0 + 1000);
      let ex = r.x - qx, ez = r.z - qz;
      const d2 = ex * ex + ez * ez;
      if (d2 >= R * R) continue;
      let d = isq(d2);
      if (d === 0) { ex = 1; ez = 0; d = 1; }
      const nx = Math.trunc((ex * 1000) / d), nz = Math.trunc((ez * 1000) / d);
      r.x = qx + Math.trunc((nx * R) / 1000); r.z = qz + Math.trunc((nz * R) / 1000);
      const s = r.sp < 0 ? -1 : 1;
      const vn = Math.trunc((s * (-sn(r.hd) * nx + -cs(r.hd) * nz)) / 1000);
      if (vn < -150 && Math.abs(r.sp) > 300) {
        r.sp = Math.trunc((r.sp * (1000 + Math.trunc((vn * 45) / 100))) / 1000);
        const turn = Math.trunc(-vn * 10);
        const a = r.hd + turn, b = r.hd - turn;
        const va = Math.trunc((s * (-sn(a) * nx + -cs(a) * nz)) / 1000);
        const vb = Math.trunc((s * (-sn(b) * nx + -cs(b) * nz)) / 1000);
        r.hd = (((va >= vb ? a : b) % 360000) + 360000) % 360000;
      }
    }
  };
  const aiDrive = (r) => {
    const sr = arc(r.x, r.z);
    const la = 4500 + Math.trunc(Math.abs(r.sp) / 5);
    const t = pointAt(wrapL(sr + la));
    const dx = t[0] - r.x, dz = t[1] - r.z;
    const d = Math.max(1, isq(dx * dx + dz * dz));
    const dl = Math.trunc((dx * -cs(r.hd) + dz * sn(r.hd)) / d);
    const df = Math.trunc((dx * -sn(r.hd) + dz * -cs(r.hd)) / d);
    let st = clamp(dl * 3, -1000, 1000);
    if (df < 0) st = dl >= 0 ? 1000 : -1000;
    const tgt = Math.max(6000, 13000 - Math.abs(dl) * 14);
    const thr = r.sp < tgt ? 1 : r.sp > tgt + 1500 ? -1 : 0;
    return [st, thr];
  };
  const track = (r, g) => {
    const sr = arc(r.x, r.z);
    let d = sr - r.sv;
    if (d > L / 2) d -= L;
    if (d < -L / 2) d += L;
    r.p += d;
    for (let i = 0; i < 8; i++) {
      const G = (i * L) / 8;
      const pd = wrapL(r.sv - G), nd = wrapL(sr - G);
      if (pd > (3 * L) / 4 && nd < L / 4 && i === r.cp % 8) {
        if (r.cp === 8) {
          r.laps++;
          const lt = g.t - r.lastT;
          if (r.laps === 1) r.lt1 = lt; else if (r.laps === 2) r.lt2 = lt; else r.lt3 = lt;
          r.lastT = g.t; r.cp = 1;
          if (r.laps >= 3) r.fin = g.t;
        } else r.cp++;
      }
    }
    r.sv = sr;
  };
  const carcar = (a, b) => {
    if (a.fall > 0 || b.fall > 0 || a.h > 700 || b.h > 700) return;
    let dx = b.x - a.x, dz = b.z - a.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= 1200 * 1200) return;
    let d = isq(d2);
    if (d === 0) { dx = 1; dz = 0; d = 1; }
    const push = Math.trunc((1200 - d) / 2) + 1;
    const nx = Math.trunc((dx * 1000) / d), nz = Math.trunc((dz * 1000) / d);
    a.x -= Math.trunc((nx * push) / 1000); a.z -= Math.trunc((nz * push) / 1000);
    b.x += Math.trunc((nx * push) / 1000); b.z += Math.trunc((nz * push) / 1000);
    a.sp = Math.trunc((a.sp * 97) / 100); b.sp = Math.trunc((b.sp * 97) / 100);
  };
  const cones = (w, rs) => {
    for (const id of w.query('cone', 'pos')) {
      const c = w.get(id, 'cone');
      for (const r of rs) {
        if (r.h > 300 || r.fall > 0) continue;
        let dx = c.x - r.x, dz = c.z - r.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 800 * 800) continue;
        let d = isq(d2);
        if (d === 0) { dx = 1; dz = 0; d = 1; }
        const nx = Math.trunc((dx * 1000) / d), nz = Math.trunc((dz * 1000) / d);
        c.x = r.x + Math.trunc((nx * 800) / 1000); c.z = r.z + Math.trunc((nz * 800) / 1000);
        const vx = Math.trunc((r.sp * -sn(r.hd)) / 1000), vz = Math.trunc((r.sp * -cs(r.hd)) / 1000);
        c.vx = Math.trunc((vx * 11) / 10) + Math.trunc((nx * 2)); c.vz = Math.trunc((vz * 11) / 10) + Math.trunc(nz * 2);
        c.spin = 360 + Math.trunc(Math.abs(r.sp) / 20);
        if (Math.abs(r.sp) > 800) r.sp = Math.trunc((r.sp * 94) / 100);
      }
      if (c.vx !== 0 || c.vz !== 0) {
        const nx = c.x + Math.trunc(c.vx / 60), nz = c.z + Math.trunc(c.vz / 60);
        const t = terr(nx, nz);
        if (t === '#' || t === '.' || t === 'G') { c.vx = -Math.trunc(c.vx / 3); c.vz = -Math.trunc(c.vz / 3); }
        else { c.x = nx; c.z = nz; }
        c.vx = Math.trunc((c.vx * 96) / 100); c.vz = Math.trunc((c.vz * 96) / 100);
        if (Math.abs(c.vx) + Math.abs(c.vz) < 120) { c.vx = 0; c.vz = 0; c.spin = 0; }
      }
      if (c.spin > 0) { c.ang = (c.ang + Math.trunc(c.spin / 6)) % 360; c.spin = Math.trunc((c.spin * 95) / 100); if (c.spin < 20) c.spin = 0; }
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      p.x = F(c.x) - Math.trunc(b.w / 2); p.z = F(c.z) - Math.trunc(b.d / 2); p.y = -b.h;
      w.get(id, 'rot').angle = k.fx(c.ang);
    }
  };

  // ---------- text ----------
  const say = (w, name, text) => { w.get(w.ids.get(name), 'label').text = text; };
  const ft = (t) => { const d = Math.trunc((t * 10) / 60); return Math.trunc(d / 10) + '.' + (d % 10); };
  const ord = (n) => (n === 1 ? '1st' : '2nd');
  const showCar = (w, id, nose, r) => {
    put(w, id, r.x, r.h, r.z);
    w.get(id, 'rot').angle = F(r.hd);
    put(w, nose, r.x + Math.trunc((-sn(r.hd) * 800) / 1000), r.h + 180, r.z + Math.trunc((-cs(r.hd) * 800) / 1000));
  };

  k.system((w) => {
    const gid = w.ids.get('game'), g = w.get(gid, 'game');
    const cid = w.ids.get('car'), aid = w.ids.get('ai');
    const pl = w.get(cid, 'racer'), ai = w.get(aid, 'racer');
    if (!g.init) { g.init = 1; buildWorld(w); resetCars(w); resetCones(w); }
    const down = w.on('enter');
    const press = down && !g.was;
    g.was = down ? 1 : 0;

    if (g.mode === 0 && w.on('a')) g.demo = 1; // test hook: hold `a` on the title and the computer drives your car too
    if (g.mode === 0 && press) { resetCars(w); resetCones(w); g.mode = 1; g.tm = 0; g.t = 0; g.place = 0; }
    else if (g.mode === 1) {
      g.tm++;
      if (g.tm >= 240) { g.mode = 2; g.t = 0; }
    } else if (g.mode === 3 && press) { resetCars(w); g.mode = 0; }

    if (g.mode === 2 || g.mode === 3) {
      if (g.mode === 2) g.t++;
      let ps = 0, pt = 0;
      if (g.mode === 2 && !pl.fin) {
        if (g.demo) { const a = aiDrive(pl); ps = a[0]; pt = a[1]; }
        else {
          // the view turns the arrow keys with the camera (eye turn); turn them back
          const q = 0;
          const names = ['up', 'left', 'down', 'right'];
          const key = (i) => (w.on(names[(i + q) % 4]) ? 1 : 0);
          ps = (key(1) ? 1000 : 0) - (key(3) ? 1000 : 0); pt = key(0) - key(2);
        }
      }
      let as = 0, at = 0;
      if (!ai.fin) { const a = aiDrive(ai); as = a[0]; at = a[1]; }
      drive(pl, ps, pt);
      drive(ai, as, at);
      carcar(pl, ai);
      walls(pl); walls(ai);
      cones(w, [pl, ai]);
      track(pl, g); track(ai, g);
      if (g.mode === 2 && pl.fin) {
        g.mode = 3;
        g.place = ai.fin && ai.fin <= pl.fin ? 2 : 1;
      }
    }

    // ----- pictures -----
    showCar(w, cid, w.ids.get('pnose'), pl);
    showCar(w, aid, w.ids.get('anose'), ai);
    w.get(cid, 'eye').turn = F(pl.hd);
    const title = g.mode === 0;
    say(w, 'ttl', title ? 'Lap_Race' : '_');
    say(w, 'hint', title ? 'Press_Enter' : '_');
    let cd = '_';
    if (g.mode === 1) cd = g.tm < 60 ? '3' : g.tm < 120 ? '2' : g.tm < 180 ? '1' : 'Go';
    else if (g.mode === 2 && g.t < 60) cd = 'Go';
    say(w, 'count', cd);
    if (title) { for (const n of ['hlap', 'htime', 'hplace', 'hspeed']) say(w, n, '_'); }
    else {
      say(w, 'hlap', 'Lap_' + Math.min(pl.laps + 1, 3) + '/3');
      say(w, 'htime', 'Time_' + ft(g.t));
      const first = g.mode === 3 ? g.place === 1 : pl.p >= ai.p;
      say(w, 'hplace', first ? '1st' : '2nd');
      say(w, 'hspeed', 'Speed_' + Math.trunc(Math.abs(pl.sp) / 100));
    }
    const fin = g.mode === 3;
    w.get(w.ids.get('panel'), 'pin').dy = fin ? 0 : k.fx(60);
    say(w, 'fin1', fin ? 'Finished' : '_');
    say(w, 'fin2', fin ? 'Place_' + ord(g.place) : '_');
    say(w, 'fin3', fin ? 'Total_' + ft(pl.fin) : '_');
    say(w, 'fin4', fin ? 'Lap_1_' + ft(pl.lt1) : '_');
    say(w, 'fin5', fin ? 'Lap_2_' + ft(pl.lt2) : '_');
    say(w, 'fin6', fin ? 'Lap_3_' + ft(pl.lt3) : '_');
    say(w, 'fin7', fin ? 'Enter:_title' : '_');
  });
};
