// 지뢰찾기: 9x9 칸에 지뢰 10개. 클릭하면 열리고, 마우스를 올린 칸에서 F를 누르면 깃발이 선다.
// 판은 `board`의 tiles 글자로 그린다: h H 닫힌 칸, o O 열린 칸, f 깃발, m 지뢰, x 밟은 지뢰.
// 숫자는 칸마다 하나씩 있는 글자(num0..num80)로 쓴다.
export default (k) => {
  k.component('mine', '지뢰찾기 한 판', [
    { name: 'mines', type: 'str', def: '' },  // 81글자, 1이 지뢰. 첫 칸을 연 뒤에 놓는다
    { name: 'open', type: 'str', def: '' },   // 81글자, 1이 열린 칸
    { name: 'flag', type: 'str', def: '' },   // 81글자, 1이 깃발
    ...['mode', 'since', 'secs', 'mouse', 'fkey'].map((name) => ({ name, type: 'int', def: 0 })), // mode: 0 놀이, 1 이김, 2 짐
  ]);
  const N = 9, CELLS = N * N, MINES = 10;
  const COLORS = ['#222222', '#1d4ed8', '#15803d', '#dc2626', '#6d28d9', '#9a3412', '#0e7490', '#111111', '#4b5563'];
  const none = '0'.repeat(CELLS);
  const put = (s, i, c) => s.slice(0, i) + c + s.slice(i + 1);

  const around = (i) => {
    const x = i % N, y = Math.floor(i / N), out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const a = x + dx, b = y + dy;
      if (a >= 0 && a < N && b >= 0 && b < N) out.push(b * N + a);
    }
    return out;
  };
  const count = (g, i) => around(i).filter((j) => g.mines[j] === '1').length;

  // 첫 칸과 그 둘레에는 지뢰를 두지 않는다.
  const lay = (w, g, first) => {
    const free = [], near = around(first);
    for (let i = 0; i < CELLS; i++) if (i !== first && !near.includes(i)) free.push(i);
    let s = none;
    for (let n = 0; n < MINES; n++) s = put(s, free.splice((w.rand() % 10000 + w.tick) % free.length, 1)[0], '1');
    g.mines = s;
  };

  // 한 칸을 연다. 둘레에 지뢰가 없으면 둘레도 이어서 연다.
  const open = (g, start) => {
    const todo = [start];
    while (todo.length) {
      const i = todo.pop();
      if (g.open[i] === '1' || g.flag[i] === '1') continue;
      g.open = put(g.open, i, '1');
      if (count(g, i) === 0) todo.push(...around(i));
    }
  };

  const fresh = (g) => { g.mines = ''; g.open = none; g.flag = none; g.mode = 0; g.since = 0; g.secs = 0; };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'mine');
    if (!g.open) fresh(g);
    if (w.events.some((e) => e.tick === w.tick - 1 && e.name === 'new')) fresh(g);

    // 마우스 아래 칸
    let cell = -1;
    if (w.pointer) {
      const at = w.get(w.ids.get('board'), 'pos');
      const x = Math.floor((w.pointer.x - at.x) / k.ONE), y = Math.floor((w.pointer.y - at.y) / k.ONE);
      if (x >= 0 && x < N && y >= 0 && y < N) cell = y * N + x;
    }
    const click = w.on('mouse') && !g.mouse, mark = w.on('f') && !g.fkey;
    g.mouse = w.on('mouse') ? 1 : 0;
    g.fkey = w.on('f') ? 1 : 0;

    let hit = -1;
    if (g.mode === 0 && cell >= 0) {
      if (mark && g.open[cell] === '0') {
        g.flag = put(g.flag, cell, g.flag[cell] === '1' ? '0' : '1');
        w.emit('flag', 0, 0);
      }
      if (click && g.flag[cell] === '0' && g.open[cell] === '0') {
        if (!g.mines) { lay(w, g, cell); g.since = w.tick; }
        if (g.mines[cell] === '1') {
          g.mode = 2;
          hit = cell;
          g.open = put(g.open, cell, '1');
          w.emit('boom', 0, 0);
        } else {
          open(g, cell);
          w.emit('open', 0, 0);
          if (g.open.split('1').length - 1 === CELLS - MINES) { g.mode = 1; w.emit('win', 0, 0); }
        }
      }
    }
    if (g.mode === 0 && g.mines) g.secs = Math.floor((w.tick - g.since) / w.hz);

    // 그리기
    const rows = [];
    for (let y = 0; y < N; y++) {
      let row = '';
      for (let x = 0; x < N; x++) {
        const i = y * N + x, dark = (x + y) % 2, mined = g.mines[i] === '1', label = w.get(w.ids.get('num' + i), 'label');
        let c = dark ? 'H' : 'h', text = '_';
        if (g.open[i] === '1' && mined) { c = 'x'; text = '*'; }
        else if (g.open[i] === '1') {
          const n = count(g, i);
          c = dark ? 'O' : 'o';
          if (n) { text = String(n); label.color = COLORS[n]; }
        } else if (g.flag[i] === '1') { c = 'f'; text = '!'; label.color = '#ffffff'; }
        else if (g.mode === 2 && mined) { c = 'm'; text = '*'; label.color = '#ffffff'; }
        if (c === 'x') label.color = '#ffffff';
        label.text = text;
        row += c;
      }
      rows.push(row);
    }
    w.get(w.ids.get('board'), 'tiles').rows = rows.join('\n');
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    say('left', '남은_지뢰_' + (MINES - (g.flag.split('1').length - 1)));
    say('clock', '시간_' + g.secs + '초');
    say('told', ['지뢰가_없는_칸을_모두_열어요', '다_찾았어요!_이겼습니다', '펑!_지뢰를_밟았어요'][g.mode]);
  });
};
