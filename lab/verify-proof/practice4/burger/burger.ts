// 햄버거 가게의 규칙. 단추(1~4, C, Enter)가 내는 이벤트에 답한다. 상태는 entity game의 stand에 있다.
export default (k) => {
  k.component('stand', '가게의 상태', [
    ...['mode', // 0 열기 전, 1 장사 중, 2 이김, 3 짐
      'happy', 'angry',
      'left', // 손님이 더 기다려 줄 틱
      'gap', // 다음 손님이 오기까지 남은 틱
    ].map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'order', type: 'str', def: '' }, // 주문, 아래부터: '132'
    { name: 'plate', type: 'str', def: '' }, // 내 접시, 아래부터
    { name: 'say', type: 'str', def: 'Enter:_가게_열기' },
  ]);

  const HAPPY = 8, ANGRY = 3, PATIENCE = 12, MOST = 4;
  const FOOD = { 1: ['고기', '#7c3f1d'], 2: ['치즈', '#a87f00'], 3: ['양상추', '#16a34a'], 4: ['토마토', '#dc2626'] };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'stand');
    const now = w.events.filter((e) => e.tick === w.tick - 1).map((e) => e.name);

    // 새 손님: 손님이 늘수록 주문이 길어진다 (두 가지에서 네 가지까지).
    const come = () => {
      const seen = g.happy + g.angry, size = Math.min(MOST, 2 + Math.trunc(seen / 3));
      g.order = '';
      for (let i = 0; i < size; i++) {
        const f = 1 + (w.rand() % 4);
        g.order += `${f}` === g.order[i - 1] ? (f % 4) + 1 : f; // 같은 재료가 잇달아 놓이지는 않는다
      }
      g.plate = '';
      g.left = PATIENCE * w.hz;
      g.say = '어서_오세요!_주문대로_쌓아_주세요';
    };
    const leave = (glad, words) => {
      if (glad) g.happy += 1; else g.angry += 1;
      w.emit(glad ? 'glad' : 'cross', 0, 0);
      g.say = words; g.gap = w.hz; g.order = ''; g.plate = '';
      if (g.happy === HAPPY) { g.mode = 2; g.say = `오늘_장사_성공!_손님_${HAPPY}명이_만족했어요`; w.emit('won', 0, 0); }
      if (g.angry === ANGRY) { g.mode = 3; g.say = `손님_${ANGRY}명이_화났어요._가게_문을_닫습니다`; w.emit('lost', 0, 0); }
    };

    if (g.mode === 0 && now.includes('serve')) { g.mode = 1; come(); }
    else if (g.mode === 1 && g.gap > 0) {
      g.gap -= 1;
      if (g.gap === 0) come();
    } else if (g.mode === 1) {
      for (const e of now) {
        if (/^put[1-4]$/.test(e) && g.plate.length < MOST) g.plate += e[3];
        if (e === 'empty') g.plate = '';
      }
      g.left -= 1;
      if (now.includes('serve')) {
        if (g.plate === g.order) leave(true, '맛있어요!_고마워요');
        else leave(false, '주문한_게_아니에요!');
      } else if (g.left <= 0) leave(false, '너무_늦어요!');
    }

    // 그리기: 주문과 접시의 층, 손님, 기다리는 막대.
    const label = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    for (const [name, pile] of [['order', g.order], ['plate', g.plate]]) for (let i = 0; i < MOST; i++) {
      const s = w.get(w.ids.get(name + (i + 1)), 'sprite'), f = FOOD[pile[i]];
      s.alpha = f ? 100 : 0;
      s.color = f ? f[1] : 'black';
      label(`${name}name${i + 1}`, f ? f[0] : '');
    }
    const here = g.mode === 1 && g.gap === 0;
    w.get(w.ids.get('guest'), 'sprite').alpha = here ? 100 : 0;
    label('guestname', here ? `손님_${g.happy + g.angry + 1}` : '');
    const share = here ? Math.trunc((g.left * k.fx(2.6)) / (PATIENCE * w.hz)) : 0;
    w.get(w.ids.get('wait'), 'box').w = Math.max(share, 1);
    w.get(w.ids.get('wait'), 'sprite').color = g.left > 4 * w.hz ? '#22c55e' : '#ef4444';
    label('happy', `만족한_손님_${g.happy}/${HAPPY}`);
    label('angry', `화난_손님_${g.angry}/${ANGRY}`);
    label('say', g.say);
  });
};
