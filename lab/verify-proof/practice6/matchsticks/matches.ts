// 성냥개비 21개: 번갈아 1~3개씩, 마지막 하나를 가져가는 쪽이 진다.
export default (k) => {
  k.component('nim', 'one game', [
    { name: 'left', type: 'int', def: 21 },
    { name: 'turn', type: 'int', def: 0 },   // 0: 사람, 1: 컴퓨터, 2: 끝
    { name: 'wait', type: 'int', def: 0 },
    { name: 'was', type: 'int', def: 0 },    // 숫자 키가 눌려 있었나 (누르고 있어도 한 번만)
  ]);
  const text = (w, name, t) => { w.get(w.ids.get(name), 'label').text = t; };

  // 뒤에서부터 n개를 치운다. 다 치웠으면 가져간 쪽이 진다.
  const take = (w, g, n, who) => {
    for (let i = 0; i < n; i++) {
      w.despawn(w.ids.get('m' + g.left));
      g.left -= 1;
    }
    w.emit(who === 0 ? 'mytake' : 'cputake', 'table', 'table');
    if (g.left > 0) return false;
    g.turn = 2;
    text(w, 'result', who === 0 ? '졌다!_마지막_성냥을_내가_가져갔다' : '이겼다!_컴퓨터가_마지막_성냥을_가져갔다');
    w.get(w.ids.get('result'), 'label').color = who === 0 ? '#ff6b6b' : '#ffd166';
    w.emit(who === 0 ? 'lost' : 'won', 'table', 'table');
    return true;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('table'), 'nim');
    const key = w.on('1') ? 1 : w.on('2') ? 2 : w.on('3') ? 3 : 0, n = g.was ? 0 : key;
    g.was = key ? 1 : 0;
    if (g.turn === 0) {
      if (n > 0 && n <= g.left && !take(w, g, n, 0)) { g.turn = 1; g.wait = w.hz; }
    } else if (g.turn === 1) {
      g.wait -= 1;
      if (g.wait > 0) return;
      // 9개 이하로 남으면 제대로 둔다: 상대에게 4로 나눠 1이 남는 수를 넘긴다.
      const best = (g.left + 3) % 4;
      const n = g.left <= 9 && best > 0 ? best : Math.min(g.left, 1 + (w.rand() % 3));
      text(w, 'did', '컴퓨터가_' + n + '개_가져갔다');
      if (!take(w, g, n, 1)) g.turn = 0;
    }
    if (g.turn === 2) { text(w, 'say', 'R_키를_누르면_다시'); return; }
    text(w, 'say', g.turn === 1 ? '컴퓨터가_생각하는_중...' : '네_차례:_1,_2,_3_키로_가져가기');
  });
};
