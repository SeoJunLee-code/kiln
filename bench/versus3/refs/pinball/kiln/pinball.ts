export default (k: any) => {
  const int = (name: string, def = 0) => ({ name, type: 'int', def }), H = k.fx(0.225), LONG = k.fx(1.15), THICK = k.fx(0.4);
  const root = (v: number): number => { let r = 0; for (let b = 1 << 12; b; b >>= 1) if ((r + b) * (r + b) <= v) r += b; return r; };
  const long = (x: number, y: number): number => k.fx(root(Math.trunc((k.mul(x, x) + k.mul(y, y)) * 4096 / k.ONE)) / 64);
  k.component('pinball', 'mode 0 title, 1 play, 2 over', [int('mode'), int('enter'), int('space'), int('balls'), int('score'), int('wait'), int('gate'), int('hit')]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'pinball'), enter = w.on('enter') ? 1 : 0, space = w.on('space') ? 1 : 0, hit = enter && !g.enter, go = space && !g.space;
    g.enter = enter; g.space = space; if (g.hit) g.hit--;
    const fresh = (): void => { const id = w.ids.get('ball'); if (id !== undefined) w.despawn(id); w.spawn('ball'); g.wait = 1; g.gate = 0; };
    if (hit && g.mode !== 1) { g.mode = 1; g.balls = 3; g.score = 0; fresh(); }
    const angle: number[] = [];
    for (const [name, key, side] of [['left', 'left', 1], ['right', 'right', -1]] as const) {
      const r = w.get(w.ids.get(name), 'rot'), to = k.fx(26 * side) * (g.mode === 1 && w.on(key) ? -1 : 1), by = Math.max(k.fx(-13), Math.min(k.fx(13), to - r.angle));
      r.angle += by; angle.push(Math.trunc(r.angle / k.ONE), by * side < 0 ? 1 : 0);
    }
    const id = w.ids.get('ball');
    if (g.mode === 1 && id !== undefined) {
      const p = w.get(id, 'pos'), v = w.get(id, 'vel');
      if (g.wait) { if (go) { g.wait = 0; v.y = k.fx(-23) - (w.rand() % k.fx(1.4)); } }
      else {
        const x = p.x + H, y = p.y + H;
        if (x < k.fx(14.9)) g.gate = 1;
        for (const b of w.match('#bumper')) {
          const q = w.get(b, 'pos'), s = w.get(b, 'box'), dx = x - q.x - s.w / 2, dy = y - q.y - s.h / 2, d = long(dx, dy);
          if (d < s.w / 2 + H + k.fx(0.06) && !g.hit) { g.score++; g.hit = 6; v.x = k.mul(v.x, k.fx(0.4)) + k.mul(k.div(dx, d), k.fx(6)); v.y = k.mul(v.y, k.fx(0.4)) + k.mul(k.div(dy, d), k.fx(6)); }
        }
        [[10.25, 1], [13.25, -1]].forEach(([px, side], i) => {
          const along = (x - k.fx(px)) * side, deg = angle[2 * i] * side, line = k.fx(11.4) + k.mul(along, k.fx(deg * 0.0188));
          if (along < k.fx(-0.1) || along > LONG + H || y < line - THICK || y > line) return;
          p.y = line - THICK - H;
          if (angle[2 * i + 1]) { v.y = -(k.fx(9) + k.mul(along, k.fx(9))); v.x = k.mul(v.x, k.fx(0.5)) + side * k.fx(2); }
          else if (v.y > 0) { v.y = -k.mul(v.y, k.fx(0.2)); v.x += side * k.fx(deg * 0.012); }
        });
        if (p.y > k.fx(14)) { if (--g.balls) fresh(); else { g.mode = 2; w.despawn(id); } }
      }
    }
    w.get(w.ids.get('gate'), 'pos').x = k.fx(g.gate ? 15.4 : -50);
    const bar = w.get(w.ids.get('score'), 'box'), lives = w.match('#life').slice();
    bar.w = Math.max(1, Math.min(k.fx(20), g.score * k.fx(0.2))); w.get(w.ids.get('score'), 'sprite').alpha = g.score && g.mode ? 100 : 0;
    while (lives.length > g.balls) w.despawn(lives.pop());
    while (lives.length < g.balls) { const l = w.spawn('life'); w.get(l, 'pos').x = k.fx(22.5) - lives.length * k.fx(0.65); lives.push(l); }
    w.get(w.ids.get('bar'), 'pos').x = k.fx(g.mode === 1 ? -50 : 7);
    w.get(w.ids.get('bar'), 'sprite').color = g.mode === 2 ? '#FF30D0' : '#20D0FF';
    for (const [n, c] of [['#bumper', '#FF9020'], ['#flip', '#20D0FF']]) for (const b of w.match(n)) w.get(b, 'sprite').color = g.mode === 1 ? c : '#2a2e36';
    w.get(w.ids.get('said'), 'label').text = g.mode === 1 ? '_' : g.mode ? `Score_${g.score}` : 'Pinball';
    w.get(w.ids.get('hint'), 'label').text = g.mode === 1 ? '_' : 'Enter_to_play';
  });
};
