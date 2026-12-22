// 일주일 농장: 씨를 심고, 물을 주고, 자고 나면 자란다. 다 자라면 거두어 가게에 판다.
// 하루에 쓸 힘이 정해져 있고(심기, 물 주기, 거두기에 1씩), 집에서 자면 다음 날이 된다.
// 일곱째 날 밤까지 200원을 모으면 성공. 농부가 어디에 서 있는지에 따라 Space가 하는 일이 다르다.
export default (k) => {
  k.component('farm', '농장 살림', [
    { name: 'day', type: 'int', def: 1 },
    { name: 'money', type: 'int', def: 20 },
    { name: 'energy', type: 'int', def: 20 },
    { name: 'water', type: 'int', def: 8 },     // 물뿌리개에 남은 물
    { name: 'seed', type: 'int', def: 1 },      // 고른 씨: 1 당근, 2 호박
    { name: 'carrots', type: 'int', def: 0 },   // 바구니
    { name: 'pumpkins', type: 'int', def: 0 },
    { name: 'rain', type: 'int', def: 0 },      // 오늘 비가 오는지
    { name: 'over', type: 'int', def: 0 },
    { name: 'was', type: 'int', def: 0 },
    { name: 'shown', type: 'int', def: 0 },     // 알림 글이 남아 있을 틱
  ]);
  k.component('plot', '밭 한 칸', [
    { name: 'kind', type: 'int', def: 0 },      // 0 빈 밭, 1 당근, 2 호박
    { name: 'age', type: 'int', def: 0 },       // 물을 먹고 보낸 밤의 수
    { name: 'wet', type: 'int', def: 0 },
  ]);
  k.component('spot', 'Space로 일하는 자리: bed, well 또는 shop', [{ name: 'what', type: 'str' }]);

  const GOAL = 200, DAYS = 7, ENERGY = 20, CAN = 8;
  const CROPS = [
    null,
    { name: '당근', cost: 5, price: 15, nights: 2, color: '#ff8c1a' },
    { name: '호박', cost: 15, price: 50, nights: 4, color: '#e0561b' },
  ];
  const ripe = (p) => p.kind > 0 && p.age >= CROPS[p.kind].nights;

  const inside = (w, id, x, y) => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    return x >= p.x && x < p.x + b.w && y >= p.y && y < p.y + b.h;
  };

  k.system((w) => {
    const f = w.get(w.ids.get('game'), 'farm');
    const farmer = w.ids.get('farmer');
    if (farmer === undefined) return; // 제목과 끝 화면은 숫자만 보여 준다
    if (w.tick === 0) { // 끝 화면에서 다시 온 것이면 지난 판의 숫자가 남아 있다
      Object.assign(f, { day: 1, money: 20, energy: ENERGY, water: CAN, seed: 1, carrots: 0, pumpkins: 0, rain: 0, over: 0, was: 0, shown: 0 });
    }
    if (f.over) return;
    const label = (name) => w.get(w.ids.get(name), 'label');
    const tell = (text) => { label('news').text = text; f.shown = 150; };

    // 농부의 발밑에 있는 밭이나 자리
    const at = w.get(farmer, 'pos'), size = w.get(farmer, 'box');
    const x = at.x + Math.trunc(size.w / 2), y = at.y + size.h - k.fx(0.2);
    const plots = w.match('#plot');
    const here = plots.find((id) => inside(w, id, x, y));
    const spot = w.query('spot').find((id) => inside(w, id, x, y));
    const plot = here === undefined ? undefined : w.get(here, 'plot');
    const what = spot === undefined ? '' : w.get(spot, 'spot').what;
    const basket = f.carrots * CROPS[1].price + f.pumpkins * CROPS[2].price;

    // 키: 1과 2는 씨 고르기, Space는 일하기
    const now = (w.on('1') ? 1 : 0) | (w.on('2') ? 2 : 0) | (w.on('space') ? 4 : 0);
    const fresh = now & ~f.was;
    f.was = now;
    if (fresh & 1) f.seed = 1;
    if (fresh & 2) f.seed = 2;

    // 힘이 드는 일: 힘이 없으면 하지 못한다
    const work = () => {
      if (f.energy <= 0) { tell('힘이_없어요._집에_가서_자요'); return false; }
      f.energy -= 1;
      return true;
    };

    if (fresh & 4) {
      if (plot && ripe(plot)) {
        if (work()) {
          const crop = CROPS[plot.kind];
          if (plot.kind === 1) f.carrots += 1; else f.pumpkins += 1;
          plot.kind = 0; plot.age = 0;
          tell(crop.name + '을_거두었어요');
          w.emit('harvest', here, 0);
        }
      } else if (plot && plot.kind === 0) {
        const crop = CROPS[f.seed];
        if (f.money < crop.cost) tell('돈이_모자라요');
        else if (work()) {
          f.money -= crop.cost;
          plot.kind = f.seed; plot.age = 0;
          tell(crop.name + '_씨를_심었어요._' + (plot.wet ? '밭이_젖어_있어요' : '물을_주세요'));
          w.emit('plant', here, 0);
        }
      } else if (plot && plot.wet) tell('오늘은_물을_먹었어요');
      else if (plot) {
        if (f.water <= 0) tell('물이_없어요._우물에서_채워요');
        else if (work()) {
          f.water -= 1; plot.wet = 1;
          tell('물을_주었어요');
          w.emit('watered', here, 0);
        }
      } else if (what === 'well') {
        f.water = CAN;
        tell('물뿌리개를_가득_채웠어요');
        w.emit('refill', 0, 0);
      } else if (what === 'shop') {
        if (basket === 0) tell('팔_것이_없어요');
        else {
          f.money += basket;
          f.carrots = 0; f.pumpkins = 0;
          tell(basket + '원에_팔았어요');
          w.emit('sold', 0, 0);
          if (f.money >= GOAL) { f.over = 1; w.emit('won', 0, 0); }
        }
      } else if (what === 'bed') {
        w.emit('sleep', 0, 0);
        for (const id of plots) {
          const p = w.get(id, 'plot');
          if (p.kind > 0 && p.wet) p.age += 1;
          p.wet = 0;
        }
        if (f.day >= DAYS) { f.over = 2; w.emit('lost', 0, 0); }
        else {
          f.day += 1;
          f.energy = ENERGY;
          f.rain = (w.rand() + w.tick) % 5 === 0 ? 1 : 0;
          if (f.rain) for (const id of plots) w.get(id, 'plot').wet = 1;
          tell(f.rain ? f.day + '일째_아침._비가_와서_밭이_다_젖었어요' : f.day + '일째_아침이에요');
        }
      }
    }
    if (f.shown > 0 && --f.shown === 0) label('news').text = '_';

    // 여기서 Space가 할 일
    let hint = '밭,_우물,_가게,_집으로_가요';
    if (plot) {
      const crop = CROPS[plot.kind || f.seed];
      if (ripe(plot)) hint = `Space:_${crop.name}_거두기`;
      else if (plot.kind === 0) hint = `Space:_${crop.name}_심기_(${crop.cost}원)`;
      else {
        const nights = crop.nights - plot.age;
        hint = plot.wet ? `${crop.name}:_${nights}밤_더_자면_다_자라요` : `Space:_물_주기_(${crop.name},_${nights}밤_남음)`;
      }
    } else if (what === 'well') hint = 'Space:_물_채우기';
    else if (what === 'shop') hint = `Space:_바구니_팔기_(${basket}원)`;
    else if (what === 'bed') hint = 'Space:_자고_다음_날로';
    label('hint').text = hint;

    // 밭과 작물 그리기
    for (const id of plots) {
      const p = w.get(id, 'plot'), pos = w.get(id, 'pos'), name = w.names[id];
      w.get(id, 'sprite').color = p.wet ? '#4a2f1c' : id === here ? '#a9764a' : '#8a5a34';
      const crop = w.ids.get(name.replace('plot', 'crop')), cp = w.get(crop, 'pos'), cb = w.get(crop, 'box');
      if (p.kind === 0) { cp.y = k.fx(-60); continue; }
      const share = ripe(p) ? 1 : 0.35 + (0.4 * p.age) / CROPS[p.kind].nights; // 자란 만큼 커진다
      cb.w = k.fx((p.kind === 1 ? 0.5 : 1.2) * share);
      cb.h = k.fx((p.kind === 1 ? 1.2 : 1) * share);
      cp.x = pos.x + k.fx(0.9) - Math.trunc(cb.w / 2);
      cp.y = pos.y + k.fx(1.6) - cb.h;
      w.get(crop, 'sprite').color = ripe(p) ? CROPS[p.kind].color : '#5fbf4a';
    }

    label('day').text = `${f.day}일째_/_${DAYS}일` + (f.rain ? '_비' : '');
    label('money').text = `돈_${f.money}_/_${GOAL}원`;
    label('energy').text = `힘_${f.energy}`;
    label('can').text = `물_${f.water}`;
    label('bag').text = `바구니:_당근_${f.carrots}_호박_${f.pumpkins}`;
    label('seed').text = f.seed === 1 ? '씨:_[1_당근_5원]__2_호박_15원' : '씨:_1_당근_5원__[2_호박_15원]';
  });
};
