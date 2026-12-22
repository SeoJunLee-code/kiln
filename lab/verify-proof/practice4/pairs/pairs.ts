// 같은 그림 찾기의 규칙. 카드는 #card, 판의 상태는 entity game에 있다.
export default (k) => {
  k.component('card', '카드 한 장', [
    { name: 'face', type: 'int', def: 0 }, // 그림 번호 0..5
    { name: 'up', type: 'int', def: 0 }, // 0 덮임, 1 방금 뒤집음, 2 짝을 찾음
  ]);
  k.component('pairs', '한 판의 상태', ['dealt', 'mode', 'found', 'missed', 'wait'].map((name) => ({ name, type: 'int', def: 0 })));

  const PAIRS = 6, MISSES = 8;
  const FACES = [['★', '#ca8a04'], ['♥', '#dc2626'], ['♣', '#15803d'], ['♦', '#c026d3'], ['▲', '#ea580c'], ['●', '#0891b2']];

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'pairs'), cards = w.match('#card');
    const card = (id) => w.get(id, 'card');

    // 새 판: 여섯 그림을 두 장씩 섞어서 놓는다.
    if (!g.dealt) {
      g.dealt = 1;
      const faces = cards.map((_, i) => i >> 1);
      for (let i = faces.length - 1; i > 0; i--) {
        const j = w.rand() % (i + 1);
        [faces[i], faces[j]] = [faces[j], faces[i]];
      }
      cards.forEach((id, i) => { card(id).face = faces[i]; });
    }

    // 틀린 두 장은 잠깐 보여 준 뒤 다시 덮는다.
    if (g.wait > 0) {
      g.wait -= 1;
      if (g.wait === 0) for (const id of cards) if (card(id).up === 1) card(id).up = 0;
    }

    if (g.mode === 0 && g.wait === 0) {
      for (const e of w.events) {
        if (e.tick !== w.tick - 1 || e.name !== 'pick') continue;
        const c = card(w.ids.get(e.a));
        if (c.up !== 0) continue; // 이미 뒤집힌 카드
        c.up = 1;
        const open = cards.filter((id) => card(id).up === 1);
        if (open.length < 2) continue;
        if (card(open[0]).face === card(open[1]).face) {
          for (const id of open) card(id).up = 2;
          g.found += 1;
          w.emit('match', 0, 0);
          if (g.found === PAIRS) { g.mode = 1; w.emit('won', 0, 0); }
        } else {
          g.missed += 1;
          w.emit('miss', 0, 0);
          if (g.missed === MISSES) { g.mode = 2; w.emit('lost', 0, 0); } else g.wait = w.hz;
        }
        break;
      }
    }

    for (const id of cards) {
      const c = card(id), shown = c.up > 0 || g.mode === 2; // 지면 모두 펼쳐 보인다
      w.get(id, 'label').text = shown ? FACES[c.face][0] : '?';
      w.get(id, 'sprite').color = shown ? FACES[c.face][1] : '#1e40af';
    }
    w.get(w.ids.get('found'), 'label').text = `맞춘_짝_${g.found}/${PAIRS}`;
    w.get(w.ids.get('missed'), 'label').text = `틀린_횟수_${g.missed}/${MISSES}`;
    w.get(w.ids.get('say'), 'label').text = ['카드를_두_장_눌러_보세요', '모두_맞췄어요!_이겼습니다', '8번_틀렸어요._졌습니다'][g.mode];
  });
};
