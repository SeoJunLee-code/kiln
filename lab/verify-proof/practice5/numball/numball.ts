// 숫자야구: 1부터 9까지 서로 다른 숫자 세 개를 아홉 번 안에 맞힌다.
// 자리까지 맞으면 스트라이크, 숫자만 맞으면 볼, 하나도 없으면 아웃.
export default (k) => {
  k.component('game', '숫자야구 한 판', [
    { name: 'secret', type: 'str', def: '' }, // 첫 숫자를 누를 때 정한다
    { name: 'guess', type: 'str', def: '' },
    { name: 'tries', type: 'int', def: 0 },
    { name: 'mode', type: 'int', def: 0 },    // 0 놀이 중, 1 이김, 2 짐
    { name: 'was', type: 'int', def: 0 },     // 지난 틱에 눌려 있던 키
  ]);
  const MAX = 9;
  const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'enter', 'backspace'];

  const pick = (w) => {
    const pool = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    let s = '';
    for (let i = 0; i < 3; i++) s += pool.splice((w.rand() % 1000 + w.tick) % pool.length, 1)[0];
    return s;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    const fresh = [];
    let now = 0;
    KEYS.forEach((key, i) => {
      if (!w.on(key)) return;
      now |= 1 << i;
      if (!(g.was & (1 << i))) fresh.push(key);
    });
    g.was = now;

    for (const key of fresh) {
      if (g.mode !== 0) {
        if (key !== 'enter') continue;
        g.secret = ''; g.guess = ''; g.tries = 0; g.mode = 0;
        for (let i = 1; i <= MAX; i++) say('row' + i, '_');
        say('say', '숫자_세_개를_누르고_Enter');
        w.emit('again', 0, 0);
      } else if (key === 'backspace') {
        g.guess = g.guess.slice(0, -1);
      } else if (key === 'enter') {
        if (g.guess.length < 3) { say('say', '아직_세_개가_아니에요'); continue; }
        let s = 0, b = 0;
        for (let i = 0; i < 3; i++) {
          if (g.guess[i] === g.secret[i]) s++;
          else if (g.secret.includes(g.guess[i])) b++;
        }
        g.tries += 1;
        const told = s + b === 0 ? '아웃' : s + '스트라이크_' + b + '볼';
        say('row' + g.tries, g.tries + '회__' + [...g.guess].join('_') + '__' + told);
        g.guess = '';
        w.emit('guess', 0, 0);
        if (s === 3) {
          g.mode = 1;
          say('say', '정답!_' + g.tries + '번_만에_맞혔어요._Enter:_새_판');
          w.emit('win', 0, 0);
        } else if (g.tries >= MAX) {
          g.mode = 2;
          say('say', '졌어요._답은_' + [...g.secret].join('_') + '._Enter:_새_판');
          w.emit('lose', 0, 0);
        } else say('say', '숫자_세_개를_누르고_Enter');
      } else if (g.guess.length < 3) {
        if (!g.secret) g.secret = pick(w);
        if (g.guess.includes(key)) say('say', '같은_숫자는_두_번_못_써요');
        else { g.guess += key; say('say', '숫자_세_개를_누르고_Enter'); }
      }
    }

    for (let i = 0; i < 3; i++) say('slot' + (i + 1), g.guess[i] ?? '_');
    say('left', '남은_기회_' + (MAX - g.tries));
  });
};
