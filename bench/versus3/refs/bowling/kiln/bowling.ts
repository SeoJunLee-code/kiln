export default (k: any) => {
  const int = (name: string, def = 0) => ({ name, type: 'int', def }), EDGE = 1.6;
  k.component('bowling', 'mode 0 title, 1 play, 2 over; roll: ticks since the throw', [int('mode'), int('enter'), int('space'), int('roll'), int('frame'), int('second'), int('score'), { name: 'x', type: 'fx', def: 0 }]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'bowling'), enter = w.on('enter') ? 1 : 0, space = w.on('space') ? 1 : 0, hit = enter && !g.enter, go = space && !g.space, ball = w.ids.get('ball');
    g.enter = enter; g.space = space;
    const rack = (): void => {
      for (const id of w.match('#skittle').slice()) w.despawn(id);
      for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) { const p = w.get(w.spawn('skittle'), 'pos'); p.x = k.fx((i - row / 2) * 0.61 - 0.12); p.y = k.fx(-0.76); p.z = k.fx(-18 - row * 0.528 - 0.12); }
    };
    const home = (): void => { const p = w.get(ball, 'pos'), v = w.get(ball, 'vel') ?? undefined; p.x = g.x - k.fx(0.22); p.y = k.fx(-0.44); p.z = 0; if (v) v.x = v.y = v.z = 0; const q = w.get(ball, 'quat'); if (q) { q.sx = q.sy = q.sz = 0; } };
    if (hit && g.mode !== 1) {
      for (const id of w.match('#pip').slice()) w.despawn(id);
      g.mode = 1; g.frame = 1; g.second = 0; g.score = 0; g.roll = 0; g.x = 0; rack();
    }
    if (g.mode === 1 && !g.roll) {
      const d = (w.on('right') ? 1 : 0) - (w.on('left') ? 1 : 0);
      g.x = Math.max(k.fx(-EDGE), Math.min(k.fx(EDGE), g.x + d * k.fx(0.024)));
      home();
      if (go) { g.roll = 1; const v = w.get(ball, 'vel'); v.z = k.fx(-13); }
    } else if (g.mode === 1 && ++g.roll > 240) {
      // A pin that stands has its middle where it was: 0.38 above the lane.
      const fell = w.match('#skittle').filter((id: number) => { const q = w.get(id, 'quat'), p = w.get(id, 'pos'); return p.y > k.fx(-0.7) || (q && Math.abs(q.x) + Math.abs(q.z) > k.fx(0.25)); });
      for (const id of fell) { w.despawn(id); const p = w.get(w.spawn('pip'), 'pin'); p.dx = k.fx(2) + g.score * k.fx(0.56); g.score++; }
      if (g.second || !w.match('#skittle').length) { g.frame++; g.second = 0; if (g.frame > 3) { g.mode = 2; } else rack(); } else g.second = 1;
      g.roll = 0; g.x = 0; home();
    } else if (g.mode !== 1) home();
    w.get(w.ids.get('bar'), 'pin').dy = k.fx(g.mode === 1 ? -50 : -2.5);
    w.get(w.ids.get('bar'), 'sprite').color = g.mode === 2 ? '#FF30D0' : '#20D0FF';
    w.get(ball, 'sprite').color = g.mode === 0 ? '#444a55' : '#3050FF';
    w.get(w.ids.get('said'), 'label').text = ['Bowling', '_', 'Game_over'][g.mode];
    w.get(w.ids.get('hint'), 'label').text = g.mode === 1 ? '_' : 'Enter_to_play';
  });
};
