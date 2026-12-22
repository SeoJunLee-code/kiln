// Bowling: slide the ball along the line, roll it, count the pins that fell. Three throws.
// The physics engine moves ball and pins; this script holds the ball while you aim, counts, and clears.
export default (k) => {
  k.component('bowl', 'the game', [
    ...['mode', 'throw', 'down', 'wait', 'was'].map((name) => ({ name, type: 'int', def: 0 })), // mode: 0 aim, 1 rolling, 2 won, 3 lost
  ]);
  const THROWS = 3, PINS = 10;
  const SPEED = k.fx(11), SLIDE = k.fx(1.6), EDGE = k.fx(1.5); // roll and slide in units a second; how far from the middle
  const START = { y: k.fx(-0.7), z: k.fx(2.2) };

  const hold = (w, x) => {
    const id = w.ids.get('ball'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), q = w.get(id, 'quat');
    p.x = x; p.y = START.y; p.z = START.z;
    v.x = 0; v.y = 0; v.z = 0;
    q.sx = 0; q.sy = 0; q.sz = 0;
  };
  // A pin counts as down once it leans by more than about 25 degrees or has left the lane.
  const fallen = (w, id) => {
    const q = w.get(id, 'quat');
    return k.mul(q.x, q.x) + k.mul(q.z, q.z) > k.fx(0.05) || w.get(id, 'pos').y > 0;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'bowl');
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    if (g.throw === 0) g.throw = 1;
    const press = w.on('space') && !g.was;
    g.was = w.on('space') ? 1 : 0;
    const ball = w.get(w.ids.get('ball'), 'pos');

    if (g.mode === 0) {
      const way = (w.on('right') ? 1 : 0) - (w.on('left') ? 1 : 0);
      const mid = k.fx(-0.35); // the corner of a ball that lies in the middle
      const x = Math.max(mid - EDGE, Math.min(mid + EDGE, ball.x + way * Math.trunc(SLIDE / w.hz)));
      hold(w, x);
      if (press) {
        g.mode = 1;
        g.wait = 5 * w.hz;
        w.get(w.ids.get('ball'), 'vel').z = -SPEED;
        w.emit('roll', 0, 0);
      }
    } else if (g.mode === 1) {
      g.wait -= 1;
      const pins = w.match('#pin');
      g.down = PINS - pins.length + pins.filter((id) => fallen(w, id)).length;
      if (g.wait <= 0) {
        for (const id of pins) if (fallen(w, id)) w.despawn(id);
        if (g.down === PINS) { g.mode = 2; w.emit('win', 0, 0); }
        else if (g.throw === THROWS) { g.mode = 3; w.emit('lose', 0, 0); }
        else { g.mode = 0; g.throw += 1; }
        hold(w, k.fx(-0.35));
      }
    }

    say('score', `Pins_down_${g.down}_/_${PINS}`);
    say('throws', `Throw_${g.throw}_of_${THROWS}`);
    say('told', ['Left_/_Right:_aim____Space:_roll', '_', 'All_ten_pins_down!_You_win', `Only_${g.down}_down._You_lose`][g.mode]);
  });
};
