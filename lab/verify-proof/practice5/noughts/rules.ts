// Tic-tac-toe: you are X and start, the computer is O and answers after half a second.
export default (k) => {
  k.component('round', 'a round of tic-tac-toe', [
    { name: 'cells', type: 'str', def: '.........' }, // X, O or . for the squares 1 to 9
    { name: 'mode', type: 'int', def: 0 },            // 0 you move, 1 the computer thinks, 2 over
    { name: 'wait', type: 'int', def: 0 },
    { name: 'won', type: 'int', def: 0 },
    { name: 'lost', type: 'int', def: 0 },
    { name: 'drawn', type: 'int', def: 0 },
    { name: 'was', type: 'str', def: '' },
  ]);
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const full = (cells, who) => LINES.find((l) => l.every((i) => cells[i] === who));
  const put = (cells, i, who) => cells.slice(0, i) + who + cells.slice(i + 1);

  // The computer wins if it can, else stops you, else takes the middle, a corner, a side.
  const answer = (cells) => {
    for (const who of ['O', 'X'])
      for (let i = 0; i < 9; i++) if (cells[i] === '.' && full(put(cells, i, who), who)) return i;
    return [4, 0, 2, 6, 8, 1, 3, 5, 7].find((i) => cells[i] === '.');
  };

  k.system((w) => {
    const r = w.get(w.ids.get('game'), 'round');
    const say = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'enter'];
    const held = keys.filter((key) => w.on(key));
    const fresh = held.filter((key) => !r.was.split(',').includes(key));
    r.was = held.join(',');

    let moved = false;
    if (r.mode === 0) {
      const i = Number(fresh.find((key) => key !== 'enter') ?? 0) - 1;
      if (i >= 0 && r.cells[i] === '.') {
        r.cells = put(r.cells, i, 'X');
        r.mode = 1;
        r.wait = Math.trunc(w.hz / 2);
        moved = true;
        w.emit('mark', 0, 0);
      }
    } else if (r.mode === 1) {
      r.wait -= 1;
      if (r.wait <= 0) {
        r.cells = put(r.cells, answer(r.cells), 'O');
        r.mode = 0;
        moved = true;
        w.emit('mark', 0, 0);
      }
    } else if (fresh.includes('enter')) {
      r.cells = '.........';
      r.mode = 0;
      w.emit('again', 0, 0);
    }

    const line = full(r.cells, 'X') ?? full(r.cells, 'O');
    if (moved && (line || !r.cells.includes('.'))) {
      r.mode = 2;
      const who = line ? r.cells[line[0]] : '';
      if (who === 'X') { r.won += 1; w.emit('win', 0, 0); }
      else if (who === 'O') { r.lost += 1; w.emit('lose', 0, 0); }
      else { r.drawn += 1; w.emit('draw', 0, 0); }
    }

    for (let i = 0; i < 9; i++) {
      const c = r.cells[i], mark = w.get(w.ids.get('mark' + (i + 1)), 'label');
      mark.text = c === '.' ? '_' : c;
      mark.color = c === 'X' ? '#e4572e' : '#2e6fe4';
      w.get(w.ids.get('cell' + (i + 1)), 'sprite').color = line?.includes(i) ? '#ffe28a' : '#f6f1e7';
    }
    const who = line ? r.cells[line[0]] : '';
    say('told', r.mode === 0 ? 'Your_turn:_press_1_to_9' : r.mode === 1 ? 'The_computer_thinks...'
      : (who === 'X' ? 'You_win!' : who === 'O' ? 'The_computer_wins' : 'A_draw') + '__Enter:_next_round');
    say('score', `You_${r.won}___Computer_${r.lost}___Draws_${r.drawn}`);
  });
};
