// 바늘 하나에 물고기 한 마리. 물 밖으로 올리면 잡은 것, 해파리에 닿으면 줄이 끊긴다.
export default (k) => {
  k.component('fishing', 'the round', [
    { name: 'mode', type: 'int', def: 0 },    // 0: 낚는 중, 1: 성공, 2: 끝
    { name: 'caught', type: 'int', def: 0 },
    { name: 'lines', type: 'int', def: 3 },
    { name: 'told', type: 'int', def: 0 },    // 글자가 떠 있을 틱
  ]);
  k.component('fish', 'worth when landed; on: hangs on the hook; away: ticks until it swims back in', [
    { name: 'worth', type: 'int', def: 1 },
    { name: 'on', type: 'int', def: 0 },
    { name: 'away', type: 'int', def: 0 },
    { name: 'depth', type: 'fx', def: 0 },
  ]);
  const GOAL = 10, TOP = k.fx(3.6), BOTTOM = k.fx(14.2), SPEED = k.fx(5), FAR = k.fx(-40);
  const over = (a, ab, b, bb) => a.x < b.x + bb.w && b.x < a.x + ab.w && a.y < b.y + bb.h && b.y < a.y + ab.h;

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'fishing'), hook = w.ids.get('hook');
    const hp = w.get(hook, 'pos'), hb = w.get(hook, 'box'), hv = w.get(hook, 'vel');
    const say = w.get(w.ids.get('say'), 'label');
    const end = (mode, text, event) => {
      g.mode = mode; say.text = text; hv.y = 0;
      w.get(w.ids.get('clock'), 'timer').on = 0;
      w.emit(event, 'game', 'hook');
    };
    w.get(w.ids.get('band'), 'sprite').alpha = say.text === '_' ? 0 : 90;   // 글자 뒤의 짙은 띠
    w.get(w.ids.get('line'), 'box').h = hp.y - k.fx(1.2);
    if (g.mode !== 0) return;
    if (g.told > 0 && --g.told === 0) say.text = '_';

    hv.y = (w.on('down') - w.on('up')) * SPEED;
    if (hp.y <= TOP && hv.y < 0) { hp.y = TOP; hv.y = 0; }
    if (hp.y >= BOTTOM && hv.y > 0) { hp.y = BOTTOM; hv.y = 0; }

    let hung = w.query('fish').find((id) => w.get(id, 'fish').on);
    for (const id of w.query('fish', 'pos', 'box', 'vel')) {
      const f = w.get(id, 'fish'), p = w.get(id, 'pos');
      if (!f.depth) f.depth = p.y;
      if (f.away > 0) {                        // 잡힌 물고기는 8초 뒤 왼쪽에서 다시 헤엄쳐 온다
        f.away -= 1;
        p.x = f.away ? FAR : 0;
        p.y = f.depth;
        continue;
      }
      if (hung === undefined && over(hp, hb, p, w.get(id, 'box'))) { f.on = 1; hung = id; w.emit('bite', w.names[id], 'hook'); }
      if (f.on) { p.x = hp.x - k.fx(0.55); p.y = hp.y + k.fx(0.3); }
    }

    if (hung !== undefined && hp.y <= TOP) {
      const f = w.get(hung, 'fish');
      f.on = 0; f.away = 8 * w.hz;
      g.caught += f.worth;
      say.text = f.worth > 1 ? '금빛_물고기!_+' + f.worth : '잡았다!_+1';
      g.told = w.hz;
      w.emit('landed', w.names[hung], 'hook');
      if (g.caught >= GOAL) return end(1, '성공!_물고기_10마리를_낚았다', 'won');
    }
    for (const id of w.match('#jelly')) {
      if (!over(hp, hb, w.get(id, 'pos'), w.get(id, 'box'))) continue;
      g.lines -= 1;
      hp.y = TOP;
      if (hung !== undefined) { const f = w.get(hung, 'fish'); f.on = 0; w.get(hung, 'pos').y = f.depth; }
      say.text = '해파리!_줄이_끊겼다';
      g.told = w.hz;
      w.emit('snap', w.names[id], 'hook');
      if (g.lines <= 0) return end(2, '끝!_줄이_세_번_끊겼다', 'lost');
      break;
    }
    if (w.events.some((e) => e.tick === w.tick && e.name === 'timeup')) end(2, '시간_끝!_10마리를_못_채웠다', 'lost');
  });
};
