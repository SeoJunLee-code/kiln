// Brick breaker rules: paddle, ball, bricks, score, lives, the two panels.
// Everything moves here (no vel), in fixed point, so the ball's angle off the paddle and
// which brick it hit are exact. Events for the sound line: paddle, brick, steel, lost, win.

// sin of 0..90 degrees, times 65536 (k.ONE).
const SIN = [0, 1144, 2287, 3430, 4572, 5712, 6850, 7987, 9121, 10252, 11380, 12505, 13626, 14742, 15855, 16962, 18064, 19161, 20252, 21336, 22415, 23486, 24550, 25607, 26656, 27697, 28729, 29753, 30767, 31772, 32768, 33754, 34729, 35693, 36647, 37590, 38521, 39441, 40348, 41243, 42126, 42995, 43852, 44695, 45525, 46341, 47143, 47930, 48703, 49461, 50203, 50931, 51643, 52339, 53020, 53684, 54332, 54963, 55578, 56175, 56756, 57319, 57865, 58393, 58903, 59396, 59870, 60326, 60764, 61183, 61584, 61966, 62328, 62672, 62997, 63303, 63589, 63856, 64104, 64332, 64540, 64729, 64898, 65048, 65177, 65287, 65376, 65446, 65496, 65526, 65536];

const PLAIN = 0, HARD = 1, STEEL = 2;
const SERVE = 0, PLAY = 1, OVER = 2, WIN = 3;

export default (k) => {
  const ONE = k.ONE;
  // mode: 0 ball on the paddle, 1 in play, 2 game over panel, 3 win panel.
  // vx, vy: ball velocity in fixed point per tick. run: bricks broken since the paddle.
  k.component('game', 'run state', [{ name: 'mode', type: 'int', def: 0 }, { name: 'wasA', type: 'int', def: 0 }, { name: 'score', type: 'int', def: 0 }, { name: 'lives', type: 'int', def: 0 }, { name: 'vx', type: 'fx', def: 0 }, { name: 'vy', type: 'fx', def: 0 }, { name: 'run', type: 'int', def: 0 }, { name: 'left', type: 'int', def: 0 }]);
  // kind: 0 plain, 1 hard, 2 steel. hp: hits left (0: broken). col, row: its cell.
  k.component('brick', 'a brick', [{ name: 'kind', type: 'int', def: 0 }, { name: 'hp', type: 'int', def: 0 }, { name: 'col', type: 'int', def: 0 }, { name: 'row', type: 'int', def: 0 }]);

  const W = 20 * ONE, TOP = k.fx(1.5), BOTTOM = 17 * ONE;
  const SPEED = Math.trunc((13 * ONE) / 60); // 13 units a second
  const PADDLE_SPEED = Math.trunc((16 * ONE) / 60);
  const STEPS = 4;
  const HIDE = -100 * ONE;
  const homeX = (col) => col * 2 * ONE + k.fx(0.05);
  const homeY = (row) => k.fx(2.5) + row * k.fx(0.8) + k.fx(0.05);
  const HARD_IMG = 'hard.svg', CRACKED_IMG = 'cracked.svg';

  const overlap = (p, b, q, c) => p.x < q.x + c.w && q.x < p.x + b.w && p.y < q.y + c.h && q.y < p.y + b.h;
  const alive = (br) => br.kind === STEEL || br.hp > 0;

  const restart = (w, g) => {
    g.mode = SERVE; g.score = 0; g.lives = 3; g.run = 0; g.vx = 0; g.vy = 0; g.left = 0;
    for (const id of w.match('#brick')) {
      const br = w.get(id, 'brick'), p = w.get(id, 'pos');
      br.hp = br.kind === HARD ? 2 : 1;
      if (br.kind !== STEEL) g.left += 1;
      p.x = homeX(br.col); p.y = homeY(br.row);
      if (br.kind === HARD) w.get(id, 'sprite').image = HARD_IMG;
    }
    const pp = w.get(w.ids.get('paddle'), 'pos');
    pp.x = Math.trunc((W - w.get(w.ids.get('paddle'), 'box').w) / 2);
  };

  // The ball leaves the paddle at up to 60 degrees from straight up, by where it met it.
  const bounceOff = (w, g, ball, bb, pp, pb) => {
    const half = Math.trunc((pb.w + bb.w) / 2);
    let off = ball.x + Math.trunc(bb.w / 2) - (pp.x + Math.trunc(pb.w / 2));
    if (off > half) off = half;
    if (off < -half) off = -half;
    const deg = Math.trunc((Math.abs(off) * 60) / half);
    const sx = Math.trunc((SPEED * SIN[deg]) / ONE), sy = Math.trunc((SPEED * SIN[90 - deg]) / ONE);
    g.vx = off < 0 ? -sx : sx;
    g.vy = -sy;
    ball.y = pp.y - bb.h;
    g.run = 0;
    w.emit('paddle', w.ids.get('ball'), w.ids.get('paddle'));
  };

  // Hit every live brick the ball now overlaps; true if it met any.
  const hitBricks = (w, g, ball, bb) => {
    let met = false;
    for (const id of w.match('#brick')) {
      const br = w.get(id, 'brick');
      if (!alive(br)) continue;
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      if (!overlap(ball, bb, p, b)) continue;
      met = true;
      if (br.kind === STEEL) { w.emit('steel', id, w.ids.get('ball')); continue; }
      br.hp -= 1;
      w.emit('brick', id, w.ids.get('ball'));
      if (br.hp > 0) { w.get(id, 'sprite').image = CRACKED_IMG; continue; }
      p.x = HIDE;
      g.score += 10;
      g.run += 1;
      g.left -= 1;
      w.emit('broke', id, g.run);
    }
    return met;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const ballId = w.ids.get('ball'), padId = w.ids.get('paddle');
    const ball = w.get(ballId, 'pos'), bb = w.get(ballId, 'box');
    const pp = w.get(padId, 'pos'), pb = w.get(padId, 'box');
    if (w.tick === 0 || g.lives === 0 && g.mode < OVER) restart(w, g);
    const pressA = w.on('a') && !g.wasA;
    g.wasA = w.on('a') ? 1 : 0;
    // The panel's button (Enter, or a click on it) emits 'again'.
    let pressEnter = false;
    for (let i = w.events.length - 1; i >= 0 && w.events[i].tick === w.tick; i--) if (w.events[i].name === 'again') pressEnter = true;

    if (g.mode === OVER || g.mode === WIN) {
      if (pressEnter) restart(w, g);
    } else {
      // The paddle, held inside the screen.
      if (w.on('left')) pp.x -= PADDLE_SPEED;
      if (w.on('right')) pp.x += PADDLE_SPEED;
      if (pp.x < 0) pp.x = 0;
      if (pp.x > W - pb.w) pp.x = W - pb.w;
    }

    if (g.mode === SERVE) {
      ball.x = pp.x + Math.trunc((pb.w - bb.w) / 2);
      ball.y = pp.y - bb.h;
      if (pressA) {
        g.mode = PLAY;
        bounceOff(w, g, ball, bb, pp, pb);
        w.emit('launch', ballId, padId);
      }
    } else if (g.mode === PLAY) {
      for (let s = 0; s < STEPS; s++) {
        // Across, then down: a hit on either axis turns only that axis back.
        const dx = Math.trunc(g.vx / STEPS), dy = Math.trunc(g.vy / STEPS);
        ball.x += dx;
        if (ball.x < 0) { ball.x = -ball.x; g.vx = Math.abs(g.vx); }
        if (ball.x > W - bb.w) { ball.x = 2 * (W - bb.w) - ball.x; g.vx = -Math.abs(g.vx); }
        if (hitBricks(w, g, ball, bb)) { ball.x -= dx; g.vx = -g.vx; }
        ball.y += dy;
        if (ball.y < TOP) { ball.y = 2 * TOP - ball.y; g.vy = Math.abs(g.vy); }
        if (hitBricks(w, g, ball, bb)) { ball.y -= dy; g.vy = -g.vy; }
        if (g.vy > 0 && overlap(ball, bb, pp, pb) && ball.y + bb.h - dy <= pp.y + Math.trunc(pb.h / 2)) bounceOff(w, g, ball, bb, pp, pb);
        if (g.left === 0) {
          g.mode = WIN;
          w.emit('win', 0, 0);
          break;
        }
        if (ball.y > BOTTOM) {
          g.lives -= 1;
          g.run = 0;
          w.emit('lost', 0, 0);
          g.mode = g.lives > 0 ? SERVE : OVER;
          if (g.mode === SERVE) { ball.x = pp.x + Math.trunc((pb.w - bb.w) / 2); ball.y = pp.y - bb.h; }
          else w.emit('over', 0, 0);
          break;
        }
      }
    }

    // What the screen shows.
    const text = (name, t) => { w.get(w.ids.get(name), 'label').text = t; };
    text('hud_score', 'Score_' + g.score);
    text('hud_lives', 'Lives_' + g.lives);
    text('hint', g.mode === SERVE ? 'Space:_launch' : '');
    const panel = g.mode === OVER || g.mode === WIN;
    w.get(w.ids.get('panel'), 'pos').x = panel ? 4 * ONE : HIDE;
    text('p_title', panel ? (g.mode === WIN ? 'You_win' : 'Game_over') : '');
    text('p_score', panel ? 'Score_' + g.score : '');
    w.get(w.ids.get('p_again'), 'pos').x = panel ? 7 * ONE : HIDE;
  });
};
