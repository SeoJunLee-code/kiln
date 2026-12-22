// Two tanks, one shell each in the air. A hit scores and sends both tanks back to their corners.
export default (k) => {
  k.component('duel', 'the score', [
    { name: 'blue', type: 'int', def: 0 },
    { name: 'red', type: 'int', def: 0 },
    { name: 'over', type: 'int', def: 0 },
  ]);
  k.component('tank', 'whose keys (0 blue, 1 red), which way it faces, and its corner', [
    { name: 'player', type: 'int', def: 0 },
    { name: 'face', type: 'int', def: 0 },    // 0 up, 1 right, 2 down, 3 left
    { name: 'was', type: 'int', def: 0 },
    { name: 'homex', type: 'fx', def: 0 },
    { name: 'homey', type: 'fx', def: 0 },
  ]);
  k.component('shell', 'whose shell, and whom it can hit', [
    { name: 'of', type: 'str' },
    { name: 'at', type: 'str' },
    { name: 'on', type: 'int', def: 0 },
  ]);
  const KEYS = [
    { ways: ['up', 'right', 'down', 'left'], fire: 'enter' },
    { ways: ['i', 'l', 'k', 'j'], fire: 'f' },
  ];
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  const DRIVE = k.fx(4), FLY = k.fx(12), WIN = 5;

  k.system((w) => {
    const d = w.get(w.ids.get('duel'), 'duel');
    for (const id of w.query('tank', 'pos', 'vel', 'rot')) {
      const t = w.get(id, 'tank'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), keys = KEYS[t.player];
      if (!t.homex) { t.homex = p.x; t.homey = p.y; }
      v.x = v.y = 0;
      if (d.over) continue;
      const way = keys.ways.findIndex((key) => w.on(key));
      if (way >= 0) { t.face = way; v.x = DX[way] * DRIVE; v.y = DY[way] * DRIVE; }
      w.get(id, 'rot').angle = k.fx(90 * t.face);

      const shot = w.ids.get(w.names[id] + 'shell'), s = w.get(shot, 'shell');
      if (w.on(keys.fire) && !t.was && !s.on) {
        const sp = w.get(shot, 'pos'), sv = w.get(shot, 'vel');
        s.on = 1;
        sp.x = p.x + k.fx(0.3) + DX[t.face] * k.fx(0.25); sp.y = p.y + k.fx(0.3) + DY[t.face] * k.fx(0.25);   // from inside the tank, so never from inside a wall
        sv.x = DX[t.face] * FLY; sv.y = DY[t.face] * FLY;
        w.emit('fire', w.names[id], w.names[shot]);
      }
      t.was = w.on(keys.fire) ? 1 : 0;
    }
  });

  // after the shells moved: a wall stops one, a tank takes one
  k.system((w) => {
    const d = w.get(w.ids.get('duel'), 'duel');
    for (const id of w.query('shell', 'pos', 'vel')) {
      const s = w.get(id, 'shell'), p = w.get(id, 'pos'), v = w.get(id, 'vel');
      if (!s.on) continue;
      const foe = w.ids.get(s.at), f = w.get(foe, 'pos'), b = w.get(foe, 'box');
      const hit = p.x < f.x + b.w && f.x < p.x + k.fx(0.3) && p.y < f.y + b.h && f.y < p.y + k.fx(0.3);
      if (!hit && (v.x || v.y)) continue;
      s.on = 0;
      p.x = k.fx(-50); v.x = v.y = 0;
      if (!hit) { w.emit('thud', w.names[id], 'arena'); continue; }
      for (const other of w.query('tank', 'pos')) {
        const t = w.get(other, 'tank'), q = w.get(other, 'pos');
        q.x = t.homex; q.y = t.homey;
      }
      d[s.of] += 1;
      w.emit('hit', s.at, s.of);
      if (d[s.of] >= WIN && !d.over) {
        d.over = 1;
        w.get(w.ids.get('band'), 'sprite').alpha = 85;
        w.get(w.ids.get('result'), 'label').text = s.of === 'blue' ? 'Blue_wins!' : 'Red_wins!';
        w.get(w.ids.get('more'), 'label').text = 'R:_new_duel';
        w.emit('won', s.of, s.at);
      }
    }
  }, 'post');
};
