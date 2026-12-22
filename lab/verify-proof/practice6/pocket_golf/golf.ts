// Three-hole golf. The scenes draw a hole; this turns the club, hits the ball and says when a hole is done.
export default (k) => {
  k.component('golf', 'kept from hole to hole', [{ name: 'strokes', type: 'int', def: 0 }]);
  k.component('hole', 'which hole this is, and the club', [
    { name: 'n', type: 'int', def: 1 },
    { name: 'aim', type: 'int', def: 0 },       // steps of 5 degrees, 0 to the right, clockwise
    { name: 'power', type: 'int', def: 0 },     // 0 to 100
    { name: 'rolling', type: 'int', def: 0 },
    { name: 'done', type: 'int', def: 0 },
    { name: 'turning', type: 'int', def: 0 },
    { name: 'was', type: 'int', def: 0 },
    { name: 'fromx', type: 'fx', def: 0 },
    { name: 'fromy', type: 'fx', def: 0 },
  ]);
  const MOST = 12;
  const SIN = [0, 0.08716, 0.17365, 0.25882, 0.34202, 0.42262, 0.5, 0.57358, 0.64279, 0.70711, 0.76604, 0.81915, 0.86603, 0.90631, 0.93969, 0.96593, 0.98481, 0.99619, 1].map(k.fx);
  const sin = (a) => { const i = ((a % 72) + 72) % 72, q = i % 36, v = SIN[q > 18 ? 36 - q : q]; return i >= 36 ? -v : v; };
  const cos = (a) => sin(a + 18);
  const HALF = k.fx(0.25);      // half the ball

  k.system((w) => {
    if (!w.ids.has('course')) return;                   // the end screens have no hole
    const h = w.get(w.ids.get('course'), 'hole'), g = w.get(w.ids.get('card'), 'golf');
    const ball = w.ids.get('ball'), p = w.get(ball, 'pos'), v = w.get(ball, 'vel');
    if (w.tick === 0 && h.n === 1) g.strokes = 0;       // a new round, not the last one's card
    if (h.done) return;

    if (h.rolling) {
      if (Math.abs(v.x) + Math.abs(v.y) < k.fx(0.25)) { v.x = v.y = 0; h.rolling = 0; }
    } else if (g.strokes >= MOST) {
      h.done = 1;
      w.emit('out', 'ball', 'course');
      return;
    } else {
      const turn = w.on('right') - w.on('left');
      if (turn && h.turning % 5 === 0) h.aim = (h.aim + turn + 72) % 72;
      h.turning = turn ? h.turning + 1 : 0;
      if (w.on('a')) h.power = Math.min(100, h.power + 2);
      else if (h.was && h.power > 0) {                  // let go: hit it
        const speed = k.fx(2) + Math.trunc(k.fx(14) * h.power / 100);
        h.fromx = p.x; h.fromy = p.y;
        v.x = k.mul(speed, cos(h.aim)); v.y = k.mul(speed, sin(h.aim));
        h.rolling = 1; h.power = 0;
        g.strokes += 1;
        w.emit('stroke', 'ball', 'course');
      }
    }
    h.was = w.on('a') ? 1 : 0;

    for (let i = 1; i <= 4; i++) {                      // the dotted line the club points along
      const d = w.get(w.ids.get('aim' + i), 'pos'), far = i * k.fx(0.6);
      d.x = h.rolling ? k.fx(-50) : p.x + k.fx(0.17) + k.mul(far, cos(h.aim));
      d.y = p.y + k.fx(0.17) + k.mul(far, sin(h.aim));
    }
    w.get(w.ids.get('bar'), 'box').w = Math.trunc(k.fx(6) * h.power / 100);
  });

  // where the ball is after it moved: in the cup, or in the water
  k.system((w) => {
    if (!w.ids.has('course')) return;                   // the end screens have no hole
    const h = w.get(w.ids.get('course'), 'hole');
    if (h.done || !h.rolling) return;
    const ball = w.ids.get('ball'), p = w.get(ball, 'pos'), v = w.get(ball, 'vel');
    const x = p.x + HALF, y = p.y + HALF;
    const cup = w.get(w.ids.get('cup'), 'pos');
    const near = Math.max(Math.abs(cup.x + k.fx(0.4) - x), Math.abs(cup.y + k.fx(0.4) - y)) < k.fx(0.4);
    if (near && Math.abs(v.x) + Math.abs(v.y) < k.fx(9)) {
      h.done = 1;
      v.x = v.y = 0;
      p.x = cup.x + k.fx(0.15); p.y = cup.y + k.fx(0.15);
      w.emit('holed', 'ball', 'cup');
      return;
    }
    for (const id of w.match('#water')) {
      const a = w.get(id, 'pos'), b = w.get(id, 'box');
      if (x < a.x || y < a.y || x > a.x + b.w || y > a.y + b.h) continue;
      p.x = h.fromx; p.y = h.fromy;
      v.x = v.y = 0;
      h.rolling = 0;
      w.emit('splash', 'ball', w.names[id]);
      return;
    }
  }, 'post');
};
