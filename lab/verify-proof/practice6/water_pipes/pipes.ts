// 파이프 판: 누른 조각을 90도 돌리고, 돌릴 때마다 물이 어디까지 가는지 다시 센다.
export default (k) => {
  k.component('board', 'the round', [
    { name: 'mode', type: 'int', def: 0 },    // 0: 하는 중, 1: 성공, 2: 시간 끝
    { name: 'turns', type: 'int', def: 0 },
    { name: 'wet', type: 'int', def: 0 },     // 물이 닿은 조각 수
    { name: 'was', type: 'int', def: 0 },
  ]);
  k.component('cell', 'one piece: its shape (i l t) and its quarter turns', [
    { name: 'shape', type: 'str', def: 'i' },
    { name: 'turn', type: 'int', def: 0 },
  ]);
  const COLS = 6, ROWS = 4, LEFT = k.fx(2), TOP = k.fx(2), SIZE = k.fx(2);
  // 열린 쪽: 위 1, 오른쪽 2, 아래 4, 왼쪽 8. 시계 방향으로 한 번 돌리면 한 칸씩 밀린다.
  const OPEN = { i: 5, l: 3, t: 7 };
  const STEP = [[1, 0, -1, 4], [2, 1, 0, 8], [4, 0, 1, 1], [8, -1, 0, 2]];
  const open = (c) => { const m = OPEN[c.shape] << (c.turn % 4); return (m | (m >> 4)) & 15; };
  const cell = (w, x, y) => w.get(w.ids.get('p' + x + y), 'cell');

  // 수도꼭지(0,0의 왼쪽)에서 물이 닿는 조각들
  const flood = (w) => {
    const wet = {};
    if (!(open(cell(w, 0, 0)) & 8)) return wet;
    const todo = [[0, 0]];
    wet['p00'] = 1;
    while (todo.length) {
      const [x, y] = todo.pop(), m = open(cell(w, x, y));
      for (const [bit, dx, dy, back] of STEP) {
        const nx = x + dx, ny = y + dy;
        if (!(m & bit) || nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || wet['p' + nx + ny]) continue;
        if (open(cell(w, nx, ny)) & back) { wet['p' + nx + ny] = 1; todo.push([nx, ny]); }
      }
    }
    return wet;
  };

  k.system((w) => {
    const b = w.get(w.ids.get('board'), 'board'), say = w.get(w.ids.get('result'), 'label');
    const press = w.on('mouse') && !b.was;
    b.was = w.on('mouse') ? 1 : 0;
    if (b.mode === 0 && w.events.some((e) => e.tick === w.tick && e.name === 'timeup')) {
      b.mode = 2;
      say.text = '시간_끝!_물이_탱크에_닿지_못했다';
      say.color = '#ff6b6b';
      w.emit('lost', 'board', 'board');
    }
    if (b.mode === 0 && press && w.pointer) {
      const x = Math.floor((w.pointer.x - LEFT) / SIZE), y = Math.floor((w.pointer.y - TOP) / SIZE);
      if (x >= 0 && y >= 0 && x < COLS && y < ROWS) {
        const c = cell(w, x, y);
        c.turn = (c.turn + 1) % 4;
        b.turns += 1;
        w.emit('turned', 'p' + x + y, 'board');
      }
    }
    const wet = flood(w);
    b.wet = Object.keys(wet).length;
    for (const id of w.query('cell', 'rot', 'sprite')) {
      const c = w.get(id, 'cell');
      w.get(id, 'rot').angle = k.fx(90 * c.turn);
      w.get(id, 'sprite').image = c.shape + (wet[w.names[id]] ? '_wet.svg' : '_dry.svg');
    }
    if (b.mode === 0 && wet['p' + (COLS - 1) + (ROWS - 1)] && open(cell(w, COLS - 1, ROWS - 1)) & 2) {
      b.mode = 1;
      w.get(w.ids.get('clock'), 'timer').on = 0;
      w.get(w.ids.get('tank'), 'sprite').color = '#219ebc';
      say.text = '성공!_물이_탱크까지_닿았다';
      say.color = '#ffd166';
      w.emit('won', 'board', 'board');
    }
  });
};
