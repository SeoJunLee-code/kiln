// Bomber's rules. State is in components, so a page that guessed wrong goes back and runs them again.
const REACH = 2, FUSE = 90, BURN = 20, REST = 30, STUN = 60;

export default (k) => {
  k.component('player', 'who, points, ticks until the next bomb and until it can walk again', [{ name: 'who', type: 'int', def: 0 }, { name: 'points', type: 'int', def: 0 }, { name: 'rest', type: 'int', def: 0 }, { name: 'stun', type: 'int', def: 0 }]);
  k.component('bomb', 'whose, and ticks since it was laid', [{ name: 'who', type: 'int', def: 0 }, { name: 'age', type: 'int', def: 0 }]);
  k.component('flame', 'ticks since it began', [{ name: 'age', type: 'int', def: 0 }]);
  k.component('state', 'mode 0 lobby, 1 play, 2 over', [{ name: 'mode', type: 'int', def: 0 }]);
  const cell = (v) => Math.trunc(v / k.ONE), mid = (c) => k.fx(c + 0.5);

  k.system((w) => {
    const st = w.get(w.ids.get('result'), 'state');
    for (const id of w.query('player', 'pos', 'vel')) {
      const p = w.get(id, 'player'), v = w.get(id, 'vel');
      if (p.rest) p.rest--;
      if (p.stun) p.stun--;
      const go = st.mode === 1 && !p.stun, way = (a, b) => (go ? k.fx(3.5 * (w.on(b, p.who) - w.on(a, p.who))) : 0);
      v.x = way('left', 'right');
      v.y = way('up', 'down');
      if (go && !p.rest && w.on('a', p.who)) {
        const at = w.get(id, 'pos'), b = w.spawn('bomb'), q = w.get(b, 'pos');
        q.x = mid(cell(at.x + k.fx(0.4))) - k.fx(0.35);
        q.y = mid(cell(at.y + k.fx(0.4))) - k.fx(0.35);
        w.get(b, 'bomb').who = p.who;
        p.rest = REST;
      }
    }
  });

  const flame = (w, x, y) => {
    const q = w.get(w.spawn('flame'), 'pos');
    q.x = mid(x) - k.fx(0.4);
    q.y = mid(y) - k.fx(0.4);
  };
  const burst = (w, id) => {
    const { who } = w.get(id, 'bomb'), at = w.get(id, 'pos'), x = cell(at.x + k.fx(0.35)), y = cell(at.y + k.fx(0.35));
    const rows = String(w.get(w.ids.get('map'), 'tiles').rows).split('\n');
    const on = (tag, cx, cy) => w.match(tag).filter((r) => cell(w.get(r, 'pos').x + k.fx(0.4)) === cx && cell(w.get(r, 'pos').y + k.fx(0.4)) === cy);
    const burn = (cx, cy) => { flame(w, cx, cy); for (const p of ['p1', 'p2']) if (on(p, cx, cy).length) w.get(w.ids.get(p), 'player').stun = STUN; };
    burn(x, y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let n = 1; n <= REACH; n++) {
      const cx = x + dx * n, cy = y + dy * n;
      if (rows[cy]?.[cx] === '#') break;
      burn(cx, cy);
      const rock = on('#rock', cx, cy)[0];
      if (rock === undefined) continue;
      w.despawn(rock);
      w.get(w.ids.get('p' + who), 'player').points++;
      break;
    }
    w.emit('boom', w.names[id], '');
    w.despawn(id);
  };

  k.system((w) => {
    const st = w.get(w.ids.get('result'), 'state'), text = (name, s) => { w.get(w.ids.get(name), 'label').text = s; };
    for (const e of w.events) if (e.tick === w.tick && e.name === 'start' && !st.mode) {
      st.mode = 1;
      for (const n of [1, 2]) text('p' + n, w.get(w.ids.get('name' + n), 'field').text || ['One', 'Two'][n - 1]);
      for (const n of ['name1', 'name2', 'start', 'wait']) w.despawn(w.ids.get(n));
    }
    for (const id of w.match('#flame')) if (++w.get(id, 'flame').age > BURN) w.despawn(id);
    for (const id of w.match('#bomb')) if (++w.get(id, 'bomb').age > FUSE) burst(w, id);
    const [a, b] = ['p1', 'p2'].map((p) => ({ name: w.get(w.ids.get(p), 'label').text, points: w.get(w.ids.get(p), 'player').points }));
    text('score1', `${a.name}:_${a.points}`);
    text('score2', `${b.name}:_${b.points}`);
    if (st.mode === 1 && !w.match('#rock').length) {
      st.mode = 2;
      text('result', a.points === b.points ? 'A_draw' : `The_winner_is_${(a.points > b.points ? a : b).name}`);
    }
  }, 'post');
};
