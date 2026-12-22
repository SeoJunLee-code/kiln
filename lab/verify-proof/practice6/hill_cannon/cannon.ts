// The gun: aim in steps of 5 degrees and 1 power, one ball in the air at a time.
export default (k) => {
  k.component('gun', 'aim, shots and how the round stands', [
    { name: 'angle', type: 'int', def: 45 },
    { name: 'power', type: 'int', def: 12 },
    { name: 'shots', type: 'int', def: 5 },
    { name: 'targets', type: 'int', def: 3 },
    { name: 'flying', type: 'int', def: 0 },
    { name: 'mode', type: 'int', def: 0 },    // 0 playing, 1 won, 2 lost
    { name: 'hold', type: 'int', def: 0 },    // ticks an aim key has been down
    { name: 'was', type: 'int', def: 0 },
  ]);
  const LOW = 10, HIGH = 80, WEAK = 5, STRONG = 20, GRAVITY = k.fx(10);
  // sine of 10, 15, ... 80 degrees; the cosine is the same table read from the other end
  const SIN = [0.17365, 0.25882, 0.34202, 0.42262, 0.5, 0.57358, 0.64279, 0.70711, 0.76604, 0.81915, 0.86603, 0.90631, 0.93969, 0.96593, 0.98481].map(k.fx);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  k.system((w) => {
    const g = w.get(w.ids.get('gun'), 'gun');
    const up = w.on('up') - w.on('down'), more = w.on('right') - w.on('left');
    g.hold = up || more ? g.hold + 1 : 0;
    if (g.mode === 0 && !g.flying && g.hold % 10 === 1) {   // a tap is one step, holding goes on
      g.angle = clamp(g.angle + 5 * up, LOW, HIGH);
      g.power = clamp(g.power + more, WEAK, STRONG);
    }
    w.get(w.ids.get('pivot'), 'rot').angle = -g.angle * k.ONE;

    const ball = w.ids.get('ball'), p = w.get(ball, 'pos'), v = w.get(ball, 'vel');
    const press = w.on('a') && !g.was;
    g.was = w.on('a') ? 1 : 0;
    if (press && g.mode === 0 && !g.flying) {
      const i = (g.angle - LOW) / 5, sin = SIN[i], cos = SIN[SIN.length - 1 - i];
      p.x = k.fx(1.85) + k.mul(k.fx(1.8), cos);     // the mouth of the barrel
      p.y = k.fx(12.35) - k.mul(k.fx(1.8), sin);
      v.x = g.power * cos;
      v.y = -g.power * sin;
      g.flying = 1;
      g.shots -= 1;
      w.emit('fire', 'gun', 'ball');
    }
    if (g.flying) v.y += k.tickShare(GRAVITY, w.tick, w.hz);
  });

  // after the triggers: did the ball land on something this tick?
  k.system((w) => {
    const g = w.get(w.ids.get('gun'), 'gun');
    if (!g.flying) return;
    const ball = w.ids.get('ball'), p = w.get(ball, 'pos'), v = w.get(ball, 'vel');
    let down = p.x > k.fx(40);
    for (let i = w.events.length - 1; i >= 0 && w.events[i].tick === w.tick; i--) {
      const name = w.events[i].name;
      if (name === 'hit') { g.targets -= 1; down = true; }
      if (name === 'land') down = true;
    }
    if (!down) return;
    const puff = w.get(w.ids.get('puff'), 'pos');
    puff.x = p.x; puff.y = p.y;
    w.emit('bang', 'puff', 'ball');
    p.x = p.y = k.fx(-8);
    v.x = v.y = 0;
    g.flying = 0;
    const say = w.get(w.ids.get('result'), 'label');
    if (g.targets <= 0) {
      g.mode = 1;
      say.text = 'All_three_down_-_you_win!';
      say.color = '#1b4332';
      w.emit('won', 'gun', 'ball');
    } else if (g.shots <= 0) {
      g.mode = 2;
      say.text = 'Out_of_shots_-_you_lose';
      w.emit('lost', 'gun', 'ball');
    }
  }, 'post');
};
