// 손님 한 명씩: 주문하고, 8초 기다리고, 받거나 화내며 간다.
export default (k) => {
  k.component('shop', 'the day so far', [
    { name: 'mode', type: 'int', def: 0 },    // 0: 장사 중, 1: 성공, 2: 실패
    { name: 'served', type: 'int', def: 0 },
    { name: 'missed', type: 'int', def: 0 },
    { name: 'order', type: 'int', def: 0 },   // 0: 다음 손님이 오는 중
    { name: 'left', type: 'int', def: 60 },   // 주문이 있으면 기다려 줄 틱, 없으면 다음 손님까지 틱
    { name: 'was', type: 'int', def: 0 },
  ]);
  const NAMES = ['', '커피', '주스', '우유'];
  const PATIENCE = 8, GOAL = 10, LIMIT = 3;
  const label = (w, name) => w.get(w.ids.get(name), 'label');

  k.system((w) => {
    const s = w.get(w.ids.get('shop'), 'shop'), say = label(w, 'say');
    const key = w.on('1') ? 1 : w.on('2') ? 2 : w.on('3') ? 3 : 0, press = s.was ? 0 : key;
    s.was = key;
    if (s.mode === 0) {
      s.left -= 1;
      if (s.order === 0) {
        if (s.left <= 0) {
          s.order = 1 + (w.rand() % 3);
          s.left = PATIENCE * w.hz;
          say.text = '_';
          w.emit('guest', 'shop', 'shop');
        }
      } else {
        let gone = '';
        if (press === s.order) { s.served += 1; gone = '고마워요!'; w.emit('serve', 'shop', 'shop'); }
        else if (press) { s.missed += 1; gone = '이거_말고요!_(손님이_갔다)'; w.emit('wrong', 'shop', 'shop'); }
        else if (s.left <= 0) { s.missed += 1; gone = '너무_늦어요!_(손님이_갔다)'; w.emit('late', 'shop', 'shop'); }
        if (gone) { say.text = gone; s.order = 0; s.left = w.hz; }
      }
      if (s.served >= GOAL) { s.mode = 1; say.text = '성공!_손님_10명에게_음료를_내줬다'; w.emit('won', 'shop', 'shop'); }
      else if (s.missed >= LIMIT) { s.mode = 2; say.text = '가게_문_닫음..._손님_3명을_놓쳤다'; w.emit('lost', 'shop', 'shop'); }
    }
    // 보이는 것: 말풍선과 기다림 막대, 다가오는 손님
    const talking = s.order > 0 && s.mode === 0;
    label(w, 'order').text = talking ? NAMES[s.order] + '_주세요' : '_';
    w.get(w.ids.get('bubble'), 'pos').y = talking ? k.fx(3.6) : k.fx(-20);
    w.get(w.ids.get('patienceback'), 'pos').y = w.get(w.ids.get('patience'), 'pos').y = talking ? k.fx(4.1) : k.fx(-20);
    w.get(w.ids.get('patience'), 'box').w = talking ? Math.trunc(k.fx(3.2) * s.left / (PATIENCE * w.hz)) : 0;
    const back = s.mode === 0 && s.order === 0 ? Math.trunc(k.fx(4.4) * Math.max(0, s.left) / w.hz) : 0;
    w.get(w.ids.get('guest1'), 'pos').x = s.mode === 0 ? k.fx(6) + back : k.fx(-20);
    w.get(w.ids.get('guest2'), 'pos').x = k.fx(10.4) + Math.trunc(back * 0.64);
    w.get(w.ids.get('guest3'), 'pos').x = k.fx(13.2) + Math.trunc(back * 0.64);
  });
};
