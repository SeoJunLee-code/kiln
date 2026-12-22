// 줄다리기: 왼쪽은 F, 오른쪽은 J. 한 번 누를 때마다 줄이 한 칸(0.25)씩 자기 쪽으로 온다.
// 16칸을 끌어오면 그 판을 이기고, 두 판을 먼저 이기면 끝난다.
export default (k) => {
  k.component('match', '줄다리기 한 경기', ['mode', 'wait', 'pull', 'left', 'right', 'round', 'wasf', 'wasj'].map((name) => ({ name, type: 'int', def: 0 })));
  const COUNT = 0, PULL = 1, WON = 2, OVER = 3; // mode
  const NEED = 16, ROUNDS = 2;

  k.system((w) => {
    const m = w.get(w.ids.get('game'), 'match');
    const f = w.on('f') ? 1 : 0, j = w.on('j') ? 1 : 0;
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };

    if (m.round === 0) { m.round = 1; m.mode = COUNT; m.wait = 3 * w.hz; }

    if (m.mode === COUNT) {
      say('call', String(Math.ceil(m.wait / w.hz)));
      m.wait -= 1;
      if (m.wait <= 0) { m.mode = PULL; say('call', '당겨!'); w.emit('go', 0, 0); }
    } else if (m.mode === PULL) {
      if (f && !m.wasf) m.pull -= 1;
      if (j && !m.wasj) m.pull += 1;
      const winner = m.pull <= -NEED ? 'left' : m.pull >= NEED ? 'right' : '';
      if (winner) {
        m[winner] += 1;
        w.emit('round', 0, 0);
        const who = winner === 'left' ? '왼쪽' : '오른쪽';
        if (m[winner] >= ROUNDS) {
          m.mode = OVER;
          say('call', who + '_최종_승리!');
          say('hint', 'Enter:_다시_하기');
          w.emit('over', 0, 0);
        } else {
          m.mode = WON;
          m.wait = 2 * w.hz;
          say('call', m.round + '판은_' + who + '_승!');
        }
      }
    } else if (m.mode === WON) {
      m.wait -= 1;
      if (m.wait <= 0) { m.mode = COUNT; m.wait = 3 * w.hz; m.pull = 0; m.round += 1; }
    } else if (w.on('enter')) {
      m.left = 0; m.right = 0; m.pull = 0; m.round = 1;
      m.mode = COUNT; m.wait = 3 * w.hz;
      say('hint', '두_판을_먼저_이기면_끝');
      w.emit('again', 0, 0);
    }
    m.wasf = f; m.wasj = j;

    // 줄과 두 사람, 깃발은 끌린 만큼 옆으로 간다.
    for (const id of w.match('#rope')) {
      const o = w.get(id, 'home');
      w.get(id, 'pos').x = o.x + m.pull * k.fx(0.25);
    }
  });
  k.component('home', '끌리지 않았을 때의 자리', [{ name: 'x', type: 'fx' }]);
};
