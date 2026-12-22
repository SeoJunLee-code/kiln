// Snake on a 16x12 field. The field is the `tiles` of the entity `field`; this script redraws it:
// '#' wall, '.' grass, 'H' head, 'o' body, 'A' apple, 'X' the head after a crash.
export default (k) => {
  k.component('snake', 'the run', [
    { name: 'body', type: 'str', def: '' },   // cells as numbers y*16+x, head first
    { name: 'dir', type: 'str', def: '' },    // the way of the last step
    { name: 'next', type: 'str', def: '' },   // the way of the coming step
    { name: 'apple', type: 'int', def: -1 },
    { name: 'eaten', type: 'int', def: 0 },
    { name: 'wait', type: 'int', def: 0 },
    { name: 'mode', type: 'int', def: 0 },    // 0 ready, 1 running, 2 won, 3 crashed
  ]);
  const W = 16, H = 12, GOAL = 10;
  const WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  const BACK = { left: 'right', right: 'left', up: 'down', down: 'up' };
  const pace = (eaten) => 12 - Math.trunc(eaten / 2); // ticks to a step: 12 at first, 8 for the last apples

  const newApple = (w, body) => {
    const free = [];
    for (let c = 0; c < W * H; c++) if (!body.includes(c)) free.push(c);
    return free[(w.rand() % 100000 + w.tick) % free.length];
  };
  const begin = (w, s) => {
    const body = [6 * W + 5, 6 * W + 4, 6 * W + 3];
    s.body = body.join(',');
    s.dir = 'right'; s.next = ''; s.eaten = 0; s.mode = 0; s.wait = 0;
    s.apple = 6 * W + 11;
  };

  k.system((w) => {
    const s = w.get(w.ids.get('snake'), 'snake');
    if (!s.body) begin(w, s);
    if (s.mode > 1 && w.on('enter')) { begin(w, s); w.emit('again', 0, 0); }

    // The last arrow pressed is the way to go; straight back into itself is not one.
    for (const way of Object.keys(WAYS)) if (s.mode < 2 && w.on(way) && way !== BACK[s.dir]) s.next = way;
    if (s.mode === 0 && s.next) { s.mode = 1; s.wait = 0; }

    if (s.mode === 1 && --s.wait < 0) {
      s.wait = pace(s.eaten) - 1;
      const body = s.body.split(',').map(Number);
      s.dir = s.next;
      const x = body[0] % W + WAYS[s.dir][0], y = Math.trunc(body[0] / W) + WAYS[s.dir][1], head = y * W + x;
      const eats = head === s.apple;
      if (!eats) body.pop(); // the tail moves on before the head arrives
      if (x < 0 || x >= W || y < 0 || y >= H || body.includes(head)) {
        s.mode = 3;
        w.emit('crash', 0, 0);
      } else {
        body.unshift(head);
        s.body = body.join(',');
        if (eats) {
          s.eaten += 1;
          w.emit('eat', 0, 0);
          if (s.eaten >= GOAL) { s.mode = 2; s.apple = -1; w.emit('win', 0, 0); }
          else s.apple = newApple(w, body);
        }
      }
    }

    const cells = Array(W * H).fill('.');
    if (s.apple >= 0) cells[s.apple] = 'A';
    s.body.split(',').forEach((c, i) => { cells[Number(c)] = i ? 'o' : s.mode === 3 ? 'X' : 'H'; });
    const rows = ['#'.repeat(W + 2)];
    for (let y = 0; y < H; y++) rows.push('#' + cells.slice(y * W, y * W + W).join('') + '#');
    rows.push(rows[0]);
    w.get(w.ids.get('field'), 'tiles').rows = rows.join('\n');
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    say('score', `Apples_${s.eaten}_/_${GOAL}`);
    say('told', ['Press_an_arrow_key_to_start', 'Eat_the_red_apples', 'You_win!_10_apples__-__Enter:_again', 'Crash!_You_lose__-__Enter:_again'][s.mode]);
  });
};
