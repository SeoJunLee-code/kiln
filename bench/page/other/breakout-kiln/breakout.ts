export default (k) => {
  k.component('game', 'run state', ['mode', 'balls', 'score', 'made', 'space', 'enter'].map((name) => ({ name, type: 'int', def: 0 })));
  k.component('ball', 'flight in units a tick', [{ name: 'x', type: 'fx', def: 0 }, { name: 'y', type: 'fx', def: 0 }, { name: 'fly', type: 'int', def: 0 }]);
  const SPEED = k.fx(7);
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game'), b = w.ids.get('ball'), p = w.get(b, 'pos'), v = w.get(b, 'ball'), pad = w.get(w.ids.get('paddle'), 'pos');
    if (!g.made) {
      g.made = 1; g.balls = 3; g.mode = 1;
      for (let i = 0; i < 40; i++) { const q = w.get(w.spawn('brick' + Math.trunc(i / 10)), 'pos'); q.x = k.fx(35 + (i % 10) * 90); q.y = k.fx(70 + Math.trunc(i / 10) * 34); }
    }
    const space = w.on('space') ? 1 : 0, press = space && !g.space; g.space = space;
    const enter = w.on('enter') ? 1 : 0, go = enter && !g.enter; g.enter = enter;
    if (g.mode !== 1) { if (go) { for (const id of w.match('#brick')) w.despawn(id); g.made = 0; g.score = 0; v.fly = 0; w.get(w.ids.get('end'), 'label').text = '.'; } return; }
    pad.x += ((w.on('right') ? 1 : 0) - (w.on('left') ? 1 : 0)) * k.fx(8);
    if (pad.x < 0) pad.x = 0;
    if (pad.x > k.fx(840)) pad.x = k.fx(840);
    if (!v.fly) {
      p.x = pad.x + k.fx(51); p.y = k.fx(482);
      if (press) { const [s, c] = k.sinCos(12); v.fly = 1; v.x = k.mul(s, SPEED); v.y = -k.mul(c, SPEED); }
      return;
    }
    const meets = (q, bw, bh) => {
      const cx = p.x + k.fx(9), cy = p.y + k.fx(9), nx = Math.max(q.x, Math.min(cx, q.x + bw)), ny = Math.max(q.y, Math.min(cy, q.y + bh)), dx = cx - nx, dy = cy - ny;
      if (Math.abs(dx) > k.fx(9) || Math.abs(dy) > k.fx(9)) return false;   // a square of more than 181 is too large for fx
      return k.mul(dx, dx) + k.mul(dy, dy) < k.fx(81);
    };
    for (const a of ['x', 'y']) {
      p[a] += v[a];
      const hit = w.match('#brick').find((id) => meets(w.get(id, 'pos'), k.fx(80), k.fx(24)));
      if (hit !== undefined) { p[a] -= v[a]; v[a] = -v[a]; w.despawn(hit); g.score += 10; w.emit('brick', b, hit); }
    }
    if (p.x < 0) { p.x = 0; v.x = -v.x; }
    if (p.x > k.fx(942)) { p.x = k.fx(942); v.x = -v.x; }
    if (p.y < 0) { p.y = 0; v.y = -v.y; }
    if (v.y > 0 && meets(pad, k.fx(120), k.fx(16))) {
      const off = Math.max(-60, Math.min(60, Math.trunc((p.x + k.fx(9) - pad.x) / k.ONE) - 60)), [s, c] = k.sinCos(off);
      v.x = k.mul(s, SPEED); v.y = -k.mul(c, SPEED); p.y = k.fx(481); w.emit('paddle', b, b);
    }
    if (p.y > k.fx(550)) { g.balls -= 1; v.fly = 0; w.emit('lost', b, b); }
    const end = w.get(w.ids.get('end'), 'label');
    if (!w.match('#brick').length) { g.mode = 2; end.text = 'YOU_WON_' + g.score; w.emit('won', b, b); } else if (g.balls < 1) { g.mode = 2; end.text = 'YOU_LOST_' + g.score; w.emit('dead', b, b); }
    w.get(w.ids.get('lives'), 'label').text = 'balls_' + g.balls;
    w.get(w.ids.get('points'), 'label').text = String(g.score);
  });
};
