// 탁구의 규칙. 판의 상태는 모두 entity game의 pong 컴포넌트에 있다.
export default (k) => {
  k.component('pong', '한 판의 상태', [
    'mode', // 0 시작 전, 1 하는 중, 2 이김, 3 짐
    'me', 'cpu', // 점수
    'wait', // 공이 나가기까지 남은 틱
    'to', // 공이 나갈 쪽: -1 나, 1 컴퓨터
    'speed', // 공의 가로 빠르기
    'was',
  ].map((name) => ({ name, type: 'int', def: 0 })));

  const WIN = 5, START = k.fx(7), FASTEST = k.fx(14), MINE = k.fx(7), THEIRS = k.fx(3.4);
  const H = k.fx(9), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'pong');
    const part = (name) => ({ p: w.get(w.ids.get(name), 'pos'), b: w.get(w.ids.get(name), 'box'), v: w.get(w.ids.get(name), 'vel') });
    const me = part('me'), cpu = part('cpu'), ball = part('ball');
    const serve = (to) => {
      ball.p.x = k.fx(7.75); ball.p.y = k.fx(4.25);
      ball.v.x = 0; ball.v.y = 0;
      g.wait = w.hz; g.to = to; g.speed = START;
    };

    // 스페이스는 시작 전과 끝난 뒤에, R은 언제나 새 판을 연다.
    const press = w.on('a') || w.on('r');
    if (press && !g.was && (w.on('r') || g.mode !== 1)) {
      g.mode = 1; g.me = 0; g.cpu = 0;
      me.p.y = cpu.p.y = k.fx(3.5);
      serve(-1);
    }
    g.was = press ? 1 : 0;

    me.v.y = cpu.v.y = 0;
    if (g.mode === 1) {
      // 내 채: 판 밖으로는 나가지 않는다.
      const step = Math.trunc(MINE / w.hz);
      const way = (w.on('down') ? 1 : 0) - (w.on('up') ? 1 : 0);
      me.p.y = clamp(me.p.y + way * step, 0, H - me.b.h);
      // 컴퓨터의 채: 공이 올 때만 따라간다.
      if (ball.v.x > 0) {
        const off = ball.p.y + (ball.b.h >> 1) - cpu.p.y - (cpu.b.h >> 1), most = Math.trunc(THEIRS / w.hz);
        cpu.p.y = clamp(cpu.p.y + clamp(off, -most, most), 0, H - cpu.b.h);
      }

      if (g.wait > 0) {
        g.wait -= 1;
        if (g.wait === 0) {
          ball.v.x = g.to * g.speed;
          ball.v.y = k.fx((w.rand() % 2 ? 1 : -1) * (2 + (w.rand() % 3)));
        }
      } else {
        if (ball.p.y <= 0 && ball.v.y < 0) { ball.v.y = -ball.v.y; w.emit('wall', 0, 0); }
        if (ball.p.y >= H - ball.b.h && ball.v.y > 0) { ball.v.y = -ball.v.y; w.emit('wall', 0, 0); }
        const meets = (o) => ball.p.x < o.p.x + o.b.w && o.p.x < ball.p.x + ball.b.w && ball.p.y < o.p.y + o.b.h && o.p.y < ball.p.y + ball.b.h;
        const hit = (o, way, name) => {
          g.speed = Math.min(FASTEST, k.mul(g.speed, k.fx(1.08))); // 받아칠수록 빨라진다
          ball.v.x = way * g.speed;
          // 채의 가운데에서 멀리 맞을수록 비스듬히 나간다.
          ball.v.y = k.mul(ball.p.y + (ball.b.h >> 1) - o.p.y - (o.b.h >> 1), k.fx(5.5));
          w.emit(name, 0, 0);
        };
        if (ball.v.x < 0 && meets(me)) hit(me, 1, 'myhit');
        else if (ball.v.x > 0 && meets(cpu)) hit(cpu, -1, 'cpuhit');
        if (ball.p.x < k.fx(-0.5)) { g.cpu += 1; w.emit('cpupoint', 0, 0); serve(-1); }
        else if (ball.p.x > k.fx(16)) { g.me += 1; w.emit('mypoint', 0, 0); serve(1); }
        if (g.me >= WIN) { g.mode = 2; w.emit('won', 0, 0); }
        if (g.cpu >= WIN) { g.mode = 3; w.emit('lost', 0, 0); }
      }
    }

    w.get(w.ids.get('score'), 'label').text = `나_${g.me}_:_${g.cpu}_컴퓨터`;
    w.get(w.ids.get('say'), 'label').text = ['스페이스를_누르면_시작', '', '이겼어요!_스페이스:_한_판_더', '졌어요..._스페이스:_한_판_더'][g.mode];
  });
};
