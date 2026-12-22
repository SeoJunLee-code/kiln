// Star Guard: three waves of aliens march sideways and down; the ship shoots back.
// The scene has fifteen aliens, three shots and four bombs; what is out of play waits far above.
export default (k) => {
  k.component('fight', 'the fight', [
    ...['wave', 'score', 'lives', 'way', 'wait', 'rest', 'cool', 'safe', 'was'].map((name) => ({ name, type: 'int', def: 0 })),
  ]);
  k.component('alien', 'one alien', [
    { name: 'col', type: 'int' }, { name: 'row', type: 'int' },
    { name: 'alive', type: 'int', def: 0 },
  ]);
  const fx = k.fx;
  const LEFT = fx(0.5), RIGHT = fx(17.5), BOTTOM = fx(13), GONE = fx(-50);
  const POINTS = [30, 20, 10];             // top row, middle row, bottom row
  const WAVES = 3, LIVES = 3;

  const hit = (w, a, b) => {
    const p = w.get(a, 'pos'), pb = w.get(a, 'box'), q = w.get(b, 'pos'), qb = w.get(b, 'box');
    return p.x < q.x + qb.w && q.x < p.x + pb.w && p.y < q.y + qb.h && q.y < p.y + pb.h;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'fight');
    const ship = w.ids.get('ship');
    if (ship === undefined) return;        // title and end screens only show the numbers
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    const aliens = w.match('#alien'), shots = w.match('#shot'), bombs = w.match('#bomb');
    const at = w.get(ship, 'pos');

    // A wave: all fifteen in their places, a moment of quiet.
    const deploy = () => {
      for (const id of aliens) {
        const a = w.get(id, 'alien'), p = w.get(id, 'pos');
        a.alive = 1;
        p.x = fx(2 + a.col * 2);
        p.y = fx(1.5 + a.row * 1.3);
      }
      for (const id of [...shots, ...bombs]) w.get(id, 'pos').y = GONE;
      g.way = 1; g.wait = 0; g.rest = 90; g.cool = 0;
      say('told', 'Wave_' + g.wave);
    };
    if (w.tick === 0) {
      g.wave = 1; g.score = 0; g.lives = LIVES; g.safe = 0; g.was = 1;
      deploy();
    }

    // The ship.
    const go = (w.on('right') ? 1 : 0) - (w.on('left') ? 1 : 0);
    at.x = Math.max(LEFT, Math.min(RIGHT - w.get(ship, 'box').w, at.x + go * fx(0.13)));
    if (g.safe > 0) g.safe -= 1;
    w.get(ship, 'sprite').color = g.safe % 12 > 5 ? '#33405e' : '#5ee0ff';
    if (g.rest > 0) {
      g.rest -= 1;
      if (g.rest === 0) say('told', '_');
    }

    // Shots: Space, at most three in the air, a quarter of a second apart.
    if (g.cool > 0) g.cool -= 1;
    const fire = w.on('space');
    if (fire && !g.was && g.cool === 0) {
      const free = shots.find((id) => w.get(id, 'pos').y < 0);
      if (free !== undefined) {
        const p = w.get(free, 'pos');
        p.x = at.x + fx(0.6); p.y = at.y - fx(0.6);
        g.cool = 15;
        w.emit('shoot', 0, 0);
      }
    }
    g.was = fire ? 1 : 0;
    for (const id of shots) {
      const p = w.get(id, 'pos');
      if (p.y < 0) { p.y = GONE; continue; }
      p.y -= fx(0.25);
      const target = aliens.find((a) => w.get(a, 'alien').alive && hit(w, id, a));
      if (target === undefined) continue;
      const a = w.get(target, 'alien');
      a.alive = 0;
      w.get(target, 'pos').y = GONE;
      p.y = GONE;
      g.score += POINTS[a.row];
      w.emit('boom', target, 0);
    }

    // The march: one step together; at the edge down and back the other way. Fewer aliens and later waves go faster.
    const left = aliens.filter((id) => w.get(id, 'alien').alive);
    if (g.rest === 0 && left.length && --g.wait <= 0) {
      g.wait = 3 + left.length + (WAVES - g.wave) * 3;
      const xs = left.map((id) => w.get(id, 'pos').x);
      const turn = g.way > 0 ? Math.max(...xs) + fx(1.2 + 0.4) > RIGHT : Math.min(...xs) - fx(0.4) < LEFT;
      for (const id of left) {
        const p = w.get(id, 'pos');
        if (turn) p.y += fx(0.5);
        else p.x += g.way * fx(0.4);
      }
      if (turn) g.way = -g.way;
    }

    // Bombs: now and then a living alien drops one; more often in later waves.
    if (g.rest === 0 && left.length && w.rand() % (120 - 25 * g.wave) === 0) {
      const free = bombs.find((id) => w.get(id, 'pos').y < 0), from = left[w.rand() % left.length];
      if (free !== undefined) {
        const p = w.get(free, 'pos'), q = w.get(from, 'pos');
        p.x = q.x + fx(0.5); p.y = q.y + fx(0.9);
      }
    }
    for (const id of bombs) {
      const p = w.get(id, 'pos');
      if (p.y < 0) continue;
      p.y += fx(0.09);
      if (p.y > fx(14)) p.y = GONE;
      else if (g.safe === 0 && hit(w, id, ship)) {
        p.y = GONE;
        g.lives -= 1;
        g.safe = 90;
        w.emit('hurt', ship, id);
      }
    }

    // The ends.
    if (g.lives <= 0 || left.some((id) => w.get(id, 'pos').y + fx(0.9) >= BOTTOM - fx(0.6))) w.emit('lost', 0, 0);
    else if (!left.length) {
      if (g.wave >= WAVES) w.emit('won', 0, 0);
      else { g.wave += 1; w.emit('wave', 0, 0); deploy(); }
    }
    say('score', 'Score_' + g.score);
    say('waves', `Wave_${g.wave}_/_${WAVES}`);
    say('lives', 'Lives_' + g.lives);
  });
};
