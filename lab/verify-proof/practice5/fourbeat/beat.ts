// Four Beat: notes run down four lanes; press the key of the lane as the note crosses the line.
// The song is text in the scene (component `song`): one letter a beat, f g h j for a note, . for a rest.
export default (k) => {
  k.component('song', 'the notes, a letter a beat', [{ name: 'notes', type: 'str', def: '' }]);
  k.component('play', 'one play of the song', [
    ...['score', 'combo', 'best', 'perfect', 'good', 'miss', 'shown'].map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'done', type: 'str', def: '' }, // per beat: . still to come, x hit or missed
    { name: 'was', type: 'str', def: '' },
  ]);
  const KEYS = ['f', 'g', 'h', 'j'];
  const LEAD = 150, BEAT = 24;             // ticks before the first note reaches the line, ticks between beats
  const PERFECT = 4, GOOD = 10;            // how far off the beat, in ticks, still counts
  const LINE = 11, FALL = 0.08;            // where the line is; units a note falls each tick
  const LIFE = 10;

  k.system((w) => {
    const p = w.get(w.ids.get('game'), 'play');
    const songId = w.ids.get('chart');
    if (songId === undefined) return;      // the title and the end screens only show the numbers
    const { notes: tune } = w.get(songId, 'song');
    const life = w.get(w.ids.get('life'), 'tally');
    if (w.tick === 0) {
      for (const name of ['score', 'combo', 'best', 'perfect', 'good', 'miss']) p[name] = 0;
      p.done = '.'.repeat(tune.length);
      p.was = '';
    }
    const say = (text, color) => {
      const label = w.get(w.ids.get('told'), 'label');
      label.text = text; label.color = color; p.shown = 40;
    };
    const mark = (i) => { p.done = p.done.slice(0, i) + 'x' + p.done.slice(i + 1); };
    const late = (i) => w.tick - (LEAD + i * BEAT); // below 0: still above the line
    const missed = () => {
      p.combo = 0; p.miss += 1;
      life.n = Math.max(0, life.n - 2);
      say('Miss', '#ff6b6b');
      w.emit('miss', 0, 0);
    };

    // A key that goes down takes the nearest note of its lane, if one is near the line.
    KEYS.forEach((key, lane) => {
      const down = w.on(key), fresh = down && !p.was.includes(key);
      w.get(w.ids.get('cap' + (lane + 1)), 'sprite').color = down ? '#ffd166' : '#4a5578';
      if (!fresh) return;
      let near = -1;
      for (let i = 0; i < tune.length; i++)
        if (tune[i] === key && p.done[i] === '.' && Math.abs(late(i)) <= GOOD && (near < 0 || Math.abs(late(i)) < Math.abs(late(near)))) near = i;
      if (near < 0) { p.combo = 0; return; }
      mark(near);
      p.combo += 1;
      p.best = Math.max(p.best, p.combo);
      if (Math.abs(late(near)) <= PERFECT) {
        p.perfect += 1; p.score += 100;
        life.n = Math.min(LIFE, life.n + 1);
        say('Perfect!', '#7bed9f');
        w.emit('perfect', 0, 0);
      } else {
        p.good += 1; p.score += 50;
        say('Good', '#70a1ff');
        w.emit('good', 0, 0);
      }
    });
    p.was = KEYS.filter((key) => w.on(key)).join('');

    // Notes that ran past the line are missed.
    for (let i = 0; i < tune.length; i++)
      if (tune[i] !== '.' && p.done[i] === '.' && late(i) > GOOD) { mark(i); missed(); }

    // Draw: twelve note blocks are enough for all that is in sight.
    const pool = w.match('#note');
    let n = 0;
    for (let i = 0; i < tune.length && n < pool.length; i++) {
      const y = LINE + late(i) * FALL;
      if (tune[i] === '.' || p.done[i] === 'x' || y < 0) continue;
      const at = w.get(pool[n++], 'pos');
      at.x = k.fx(0.1 + 2 * KEYS.indexOf(tune[i]));
      at.y = k.fx(y - 0.3);
    }
    for (; n < pool.length; n++) w.get(pool[n], 'pos').y = k.fx(-50);

    if (p.shown > 0 && --p.shown === 0) w.get(w.ids.get('told'), 'label').text = '_';
    if (life.n === 0) w.emit('failed', 0, 0);
    else if (late(tune.length - 1) > 60) w.emit('finished', 0, 0);
  });
};
