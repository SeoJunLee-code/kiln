// Tower stacker. A block slides above the tower; what hangs over when it is dropped is cut off.
// State: the component tower on the entity game. The best height outlives a game over.
export default (k) => {
  k.component('tower', 'one tower, and the best so far', [
    ...['over', 'height', 'best', 'was', 'cheer', 'record'].map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'way', type: 'int', def: 1 }, // the slider goes right (1) or left (-1)
    { name: 'x', type: 'fx', def: -2 * k.ONE }, // the top block: its left side and its width
    { name: 'w', type: 'fx', def: 4 * k.ONE },
  ]);

  const EDGE = k.fx(6.5), SLOW = k.fx(4), MORE = k.fx(0.3), FAST = k.fx(11), CLOSE = k.fx(0.12), GRAVITY = k.fx(20);
  const COLORS = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#22d3ee', '#818cf8', '#e879f9'];

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'tower');
    const part = (name) => ({ p: w.get(w.ids.get(name), 'pos'), b: w.get(w.ids.get(name), 'box'), s: w.get(w.ids.get(name), 'sprite') });
    const slider = part('slider'), scrap = part('scrap'), cam = w.get(w.ids.get('cam'), 'pos');

    // The next block waits at the side it did not come from last time, one step up.
    const next = () => {
      g.way = g.height % 2 ? -1 : 1;
      slider.b.w = g.w;
      slider.p.x = g.way > 0 ? -EDGE : EDGE - g.w;
      slider.p.y = -(g.height + 1) * k.ONE;
      slider.s.color = COLORS[g.height % COLORS.length];
      slider.s.alpha = 100;
    };
    const cut = (x, width) => { // what falls off, at the side it hung over
      scrap.p.x = x; scrap.p.y = slider.p.y; scrap.b.w = width; scrap.s.color = slider.s.color;
      w.add(w.ids.get('scrap'), 'vel', { x: 0, y: 0, z: 0 });
    };

    if (w.tick === 0) next();
    const press = w.on('a') && !g.was;
    g.was = w.on('a') ? 1 : 0;

    if (g.over) {
      if (press) { // a new tower
        for (const id of w.match('#block')) w.despawn(id);
        g.over = 0; g.height = 0; g.record = 0; g.cheer = 0;
        g.x = k.fx(-2); g.w = k.fx(4);
        next();
      }
    } else if (press) {
      let left = Math.max(slider.p.x, g.x), right = Math.min(slider.p.x + g.w, g.x + g.w);
      if (right <= left) { // nothing of it stands on the tower
        cut(slider.p.x, g.w);
        slider.s.alpha = 0;
        g.over = 1; g.cheer = 0;
        w.emit('over', 0, 0);
      } else {
        const off = slider.p.x - g.x;
        if (Math.abs(off) <= CLOSE) { left = g.x; right = g.x + g.w; g.cheer = w.hz; w.emit('perfect', 0, 0); }
        else {
          cut(off > 0 ? right : slider.p.x, Math.abs(off));
          g.cheer = 0;
        }
        g.x = left; g.w = right - left;
        g.height += 1;
        const id = w.spawn('block' + g.height);
        w.add(id, 'pos', { x: g.x, y: slider.p.y, z: 0 });
        w.add(id, 'box', { w: g.w, h: k.ONE, d: k.ONE });
        w.add(id, 'sprite', { glyph: '', color: slider.s.color, image: '', mesh: '', alpha: 100, parallax: 100 });
        w.add(id, 'tag', { name: 'block' });
        w.emit('drop', 0, 0);
        if (g.height > g.best) { g.best = g.height; g.record = 1; }
        next();
      }
    } else {
      const speed = Math.min(FAST, SLOW + g.height * MORE);
      slider.p.x += g.way * Math.trunc(speed / w.hz);
      if (slider.p.x >= EDGE - g.w) { slider.p.x = EDGE - g.w; g.way = -1; }
      if (slider.p.x <= -EDGE) { slider.p.x = -EDGE; g.way = 1; }
    }

    // The scrap falls out of the picture; the view climbs with the tower.
    const v = w.get(w.ids.get('scrap'), 'vel');
    if (v && scrap.p.y > cam.y + k.fx(20)) w.drop(w.ids.get('scrap'), 'vel');
    else if (v) v.y += Math.trunc(GRAVITY / w.hz);
    const want = -(g.height + 2) * k.ONE;
    cam.y += Math.trunc((want - cam.y) / 12);

    if (g.cheer > 0) g.cheer -= 1;
    const label = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    label('height', `Height_${g.height}`);
    label('best', `Best_${g.best}`);
    label('say', g.over ? (g.record ? `Game_over_-_new_best:_${g.best}!` : 'Game_over') : g.cheer ? 'Perfect!' : '');
    label('help', g.over ? 'Space:_play_again' : 'Space:_drop_the_block');
  });
};
