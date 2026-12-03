export default (k) => {
  const ONE = k.ONE;
  const F = (v) => k.fx(v);
  const GO = 180;
  const SIN = [0,174,342,500,643,766,866,940,985,1000,985,940,866,766,643,500,342,174,0,-174,-342,-500,-643,-766,-866,-940,-985,-1000,-985,-940,-866,-766,-643,-500,-342,-174,0];
  const sin = (h) => { h = ((h % 3600) + 3600) % 3600; const i = Math.floor(h / 100); const f = h % 100; return SIN[i] + Math.trunc(((SIN[i + 1] - SIN[i]) * f) / 100); };
  const cos = (h) => sin(h + 900);
  // waypoints: x, z (units), max speed near it (units/s)
  const W = [[26,10,99],[56,10,99],[67,14,15],[72,22,99],[70,28,15],[58,30,99],[46,32,15],[44,40,99],[42,48,15],[28,50,99],[12,48,15],[10,34,99],[10,22,99],[12,12,15]];
  const N = W.length;
  const CORES = [[6,76,6,14],[6,14,6,54],[68,76,6,34],[40,76,26,34],[40,48,26,54],[6,48,46,54]];
  const FULL = [[4,78,4,16],[66,78,4,36],[38,78,24,36],[38,50,24,56],[4,50,44,56],[4,16,4,56]];
  const inR = (R, x, z) => { for (const r of R) { if (x >= F(r[0]) && x < F(r[1]) && z >= F(r[2]) && z < F(r[3])) return true; } return false; };
  const wallAt = (x, z) => !inR(FULL, x, z);
  const TOP = F(24), TOPAI = F(20.5), ROUGH = F(11), REV = F(7);
  const ACC = Math.trunc(F(14) / 60), BRK = Math.trunc(F(30) / 60), COAST = Math.trunc(F(8) / 60), DEC = Math.trunc(F(30) / 60);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const nrm = (h) => ((h % 3600) + 3600) % 3600;
  const angd = (a, b) => ((b - a + 5400) % 3600) - 1800;
  const fmt = (t) => { const d = Math.floor(t / 6); return Math.floor(d / 10) + '.' + (d % 10); };
  const ord = (n) => (n === 1 ? '1st' : '2nd');

  k.component('racer', 'car state', [
    { name: 'kind', type: 'int', def: 0 }, { name: 'hd', type: 'int', def: 900 }, { name: 'sp', type: 'int', def: 0 },
    { name: 'c', type: 'int', def: 1 }, { name: 'cvx', type: 'int', def: 0 }, { name: 'cvz', type: 'int', def: 0 },
    { name: 'px', type: 'int', def: 0 }, { name: 'pz', type: 'int', def: 0 }, { name: 'ini', type: 'int', def: 0 },
    { name: 'fall', type: 'int', def: 0 }, { name: 'fin', type: 'int', def: 0 }, { name: 'lapd', type: 'int', def: 0 },
    { name: 'l1', type: 'int', def: 0 }, { name: 'l2', type: 'int', def: 0 }, { name: 'l3', type: 'int', def: 0 },
    { name: 'ch', type: 'int', def: 900 }, { name: 'dbg', type: 'int', def: 0 },
  ]);
  k.component('game', 'race state', [{ name: 'done', type: 'int', def: 0 }, { name: 'place', type: 'int', def: 0 }]);

  const dist2 = (x, z, wp) => { const dx = x - F(wp[0]), dz = z - F(wp[1]); return dx * dx + dz * dz; };
  const R2 = (8 * ONE) * (8 * ONE);

  function step(w, id, T) {
    const r = w.get(id, 'racer'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), b = w.get(id, 'box'), bd = w.get(id, 'body');
    const hx = b.w >> 1, hz = b.d >> 1;
    const cx = p.x + hx, cz = p.z + hz;
    const ai = r.kind === 1;
    const racing = T >= GO && r.fin === 0;
    // collision feedback from last tick
    if (r.ini) {
      const ex = Math.trunc(r.cvx / 60), ez = Math.trunc(r.cvz / 60);
      const dx = p.x - r.px, dz = p.z - r.pz;
      const bx = Math.abs(ex) > F(0.05) && Math.abs(dx) * 3 < Math.abs(ex);
      const bz = Math.abs(ez) > F(0.05) && Math.abs(dz) * 3 < Math.abs(ez);
      if (bx || bz) {
        const wx = bx && wallAt(cx + (ex > 0 ? F(1.0) : -F(1.0)), cz);
        const wz = bz && wallAt(cx, cz + (ez > 0 ? F(1.0) : -F(1.0)));
        if (wx || wz) {
          let hr = r.hd;
          if (wx && wz) hr = nrm(r.hd + 1800); else if (wx) hr = nrm(3600 - r.hd); else hr = nrm(1800 - r.hd);
          r.hd = nrm(r.hd + Math.trunc(angd(r.hd, hr) / 2));
          r.sp = Math.trunc((r.sp * 55) / 100);
        } else {
          r.sp = Math.trunc((r.sp * 94) / 100);
        }
      }
    }
    // waypoint progress
    const wi = r.c % N;
    if (dist2(cx, cz, W[wi]) < R2) r.c += 1; else if (dist2(cx, cz, W[(wi + 1) % N]) < R2) r.c += 2;
    const lapIdx = Math.floor((r.c - 1) / N);
    if (lapIdx > r.lapd && r.lapd < 3) {
      r.lapd = lapIdx;
      const rt = T - GO;
      if (!ai) w.emit(lapIdx >= 3 ? 'finished' : 'lap' + lapIdx); else if (lapIdx >= 3) w.emit('rival_done');
      if (lapIdx === 1) r.l1 = rt; else if (lapIdx === 2) r.l2 = rt; else if (lapIdx === 3) { r.l3 = rt; r.fin = T; }
    }
    // inputs
    let up = false, down = false, steer = 0; // steer: + raises heading
    if (racing) {
      if (!ai) {
        up = w.on('up'); down = w.on('down');
        if (w.on('right')) steer -= 100;
        if (w.on('left')) steer += 100;
      } else {
        const wp = W[r.c % N];
        const tx = F(wp[0]) - cx, tz = F(wp[1]) - cz;
        const fx = sin(r.hd), fz = cos(r.hd);
        const cross = fx * tz - fz * tx, dot = fx * tx + fz * tz;
        const ax = Math.abs(tx), az = Math.abs(tz);
        const nd = Math.max(ax, az) + (Math.min(ax, az) >> 1) + 1;
        const se = Math.trunc((cross * 100) / (1000 * nd)); // sin err in percent
        steer = dot < 0 ? (cross > 0 ? -100 : 100) : clamp(Math.trunc(-se * 3), -100, 100);
        const sa = Math.abs(se);
        let vt = TOPAI;
        if (dot < 0 || sa > 55) vt = F(9); else if (sa > 30) vt = F(15); else if (sa > 15) vt = F(19);
        if (nd < F(22) && wp[2] < 99) vt = Math.min(vt, F(wp[2]));
        if (r.sp < vt) up = true; else if (r.sp > vt + F(3)) down = true;
      }
    }
    // speed
    let sp = r.sp;
    if (up) sp += sp < 0 ? BRK : ACC;
    else if (down) sp -= sp > 0 ? BRK : ACC;
    else if (sp > 0) sp = Math.max(0, sp - COAST); else if (sp < 0) sp = Math.min(0, sp + COAST);
    const road = inR(CORES, cx, cz);
    const cap = road ? TOP : ROUGH;
    if (sp > cap) sp = Math.max(cap, sp - DEC);
    if (sp < -REV) sp = -REV;
    if (!racing && !(r.fin > 0)) sp = 0;
    // steering: only while moving
    const asp = Math.abs(sp);
    const mv = Math.min(asp, F(8));
    const dh = Math.trunc((steer * 25 * mv) / (100 * F(8)));
    r.hd = nrm(r.hd + (sp >= 0 ? dh : -dh));
    r.sp = sp;
    // velocity
    v.x = Math.trunc((sp * sin(r.hd)) / 1000);
    v.z = Math.trunc((sp * cos(r.hd)) / 1000);
    // ramp
    if (bd.grounded && sp > 0 && cx >= F(40.5) && cx < F(42) && cz >= F(4) && cz < F(16) && Math.abs(sin(r.hd)) > 800) {
      v.y = -Math.trunc((sp * 380) / 1000);
    }
    // fall into the gap
    if (p.y + b.h > F(0.3)) {
      r.fall += 1;
      if (r.fall >= 50) {
        p.x = F(30) - hx; p.z = (ai ? F(12) : F(8)) - hz; p.y = F(-0.7);
        v.x = 0; v.y = 0; v.z = 0; r.sp = 0; r.hd = 900; r.fall = 0;
        w.emit(ai ? 'rival_fell' : 'player_fell');
      }
    } else r.fall = 0;
    r.cvx = v.x; r.cvz = v.z; r.px = p.x; r.pz = p.z; r.ini = 1;
  }

  function look(w, id, nose) {
    const r = w.get(id, 'racer'), p = w.get(id, 'pos'), b = w.get(id, 'box');
    const rot = w.get(id, 'rot'); rot.angle = Math.trunc(r.hd / 10);
    const n = w.get(nose, 'pos'), nr = w.get(nose, 'rot'); nr.angle = Math.trunc(r.hd / 10);
    const cx = p.x + (b.w >> 1), cz = p.z + (b.d >> 1);
    n.x = cx + Math.trunc((F(0.7) * sin(r.hd)) / 1000) - F(0.25);
    n.z = cz + Math.trunc((F(0.7) * cos(r.hd)) / 1000) - F(0.25);
    n.y = p.y - F(0.25);
  }

  k.system((w) => {
    const gid = w.ids.get('ctl'), pid = w.ids.get('player'), rid = w.ids.get('rival');
    if (gid === undefined || pid === undefined || rid === undefined) return;
    const T = w.tick;
    const g = w.get(gid, 'game');
    step(w, pid, T); step(w, rid, T);
    {
      const a = w.get(pid, 'pos'), c = w.get(rid, 'pos'), RP = w.get(pid, 'racer'), RA = w.get(rid, 'racer');
      const dx = c.x - a.x, dz = c.z - a.z, S = F(1.5);
      const ox = S - Math.abs(dx), oz = S - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (ox < oz) { const s = dx >= 0 ? 1 : -1; a.x -= s * (ox >> 1); c.x += s * (ox - (ox >> 1)); }
        else { const s = dz >= 0 ? 1 : -1; a.z -= s * (oz >> 1); c.z += s * (oz - (oz >> 1)); }
        RP.sp = Math.trunc((RP.sp * 97) / 100); RA.sp = Math.trunc((RA.sp * 97) / 100);
        RP.px = a.x; RP.pz = a.z; RA.px = c.x; RA.pz = c.z;
      }
    }
    look(w, pid, w.ids.get('pnose')); look(w, rid, w.ids.get('rnose'));
    const P = w.get(pid, 'racer'), A = w.get(rid, 'racer');
    // camera
    const cam = w.ids.get('cam');
    const pp = w.get(pid, 'pos'), pb = w.get(pid, 'box');
    P.ch = nrm(P.ch + Math.trunc(angd(P.ch, P.hd) / 6));
    const cp = w.get(cam, 'pos'), ey = w.get(cam, 'eye');
    const pcx = pp.x + (pb.w >> 1), pcz = pp.z + (pb.d >> 1);
    cp.x = pcx + Math.trunc((F(4) * sin(P.ch)) / 1000) - F(0.05);
    cp.z = pcz + Math.trunc((F(4) * cos(P.ch)) / 1000) - F(0.05);
    cp.y = pp.y;
    ey.x = -Math.trunc((F(11) * sin(P.ch)) / 1000);
    ey.z = -Math.trunc((F(11) * cos(P.ch)) / 1000);
    ey.y = F(-5.5);
    // place
    const prog = (r, id) => { const p = w.get(id, 'pos'), b = w.get(id, 'box'); const d = Math.floor(Math.sqrt(dist2(p.x + (b.w >> 1), p.z + (b.d >> 1), W[r.c % N])) / ONE * 10); return r.c * 100000 - Math.min(d, 99999); };
    let place = 1;
    if (P.fin > 0) place = g.done === 1 ? g.place : (A.fin > 0 && A.fin <= P.fin ? 2 : 1); else if (A.fin > 0) place = 2; else if (prog(A, rid) > prog(P, pid)) place = 2;
    // HUD
    const set = (name, text) => { const id = w.ids.get(name); if (id !== undefined) w.get(id, 'label').text = text; };
    const lap = Math.min(3, P.lapd + 1);
    set('hud_lap', 'Lap_' + lap + '/3');
    set('hud_time', P.fin > 0 ? fmt(P.fin - GO) : T >= GO ? fmt(T - GO) : '0.0');
    set('hud_place', ord(place));
    set('hud_speed', Math.floor((Math.abs(P.sp) * 4) / ONE) + '_km/h');
    let msg = '_';
    if (T < 60) msg = '3'; else if (T < 120) msg = '2'; else if (T < GO) msg = '1'; else if (T < GO + 60) msg = 'Go';
    set('hud_msg', msg);
    if (P.fin > 0 && g.done === 0) {
      g.done = 1; g.place = place;
      w.add(w.ids.get('panel'), 'box', { w: F(11), h: F(8), d: ONE });
      w.add(w.ids.get('panel'), 'sprite', { glyph: '', color: '#101820', image: '', mesh: '' });
    }
    if (g.done === 1) {
      set('p_title', 'Finished');
      set('p_place', 'Place:_' + ord(g.place));
      set('p_total', 'Total:_' + fmt(P.fin - GO) + '_s');
      set('p_l1', 'Lap_1:_' + fmt(P.l1));
      set('p_l2', 'Lap_2:_' + fmt(P.l2 - P.l1));
      set('p_l3', 'Lap_3:_' + fmt(P.l3 - P.l2));
      set('p_hint', 'Press_Enter');
      set('hud_msg', '_');
      if (T - P.fin > 60 && w.on('enter')) w.emit('exit');
    }
  });
};
