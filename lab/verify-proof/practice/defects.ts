// Ways the nine practice games are got wrong: what a person or an agent makes of a request read
// badly, not one character changed by lot. Each is a change of the game alone; the table of what was
// asked for stays as it is. Fixed before the prover was run on any of them.
export interface Defect { game: string; kind: string; what: string; file: string; edits: [from: string, to: string][] }
const d = (game: string, kind: string, what: string, file: string, ...edits: [string, string][]): Defect => ({ game, kind, what, file, edits });
export const KINDS = { edge: 'a number is one off, or another one', after: 'what comes after the end, or after a try', control: 'the keys', text: 'what is written or seen', rare: 'only now and then, or only somewhere', missing: 'a rule is not there', other: 'a rule does another thing' };
export const DEFECTS: Defect[] = [
  // edge
  d('coins', 'edge', 'the door opens at the fourth coin', 'coins.kiln', ['hit=5', 'hit=4']),
  d('catch', 'edge', 'lost at the second miss', 'catch.ts', ['g.missed === 3', 'g.missed === 2']),
  d('catch', 'edge', 'lost at the fourth miss', 'catch.ts', ['g.missed === 3', 'g.missed === 4']),
  d('catch', 'edge', 'won at the fifth fish', 'catch.ts', ['g.caught === 4', 'g.caught === 5']),
  d('catch', 'edge', 'lost past the third miss (> for >=)', 'catch.ts', ['g.missed === 3', 'g.missed > 3']),
  d('jump', 'edge', 'four lives', 'jump.kiln', ['tally fell 3 -1', 'tally fell 4 -1']),
  d('jump', 'edge', 'two lives', 'jump.kiln', ['tally fell 3 -1', 'tally fell 2 -1']),
  d('dodge', 'edge', 'won after nine seconds', 'dodge.kiln', ['timer 10', 'timer 9']),
  d('dodge', 'edge', 'won after twenty seconds', 'dodge.kiln', ['timer 10', 'timer 20']),
  d('clicker', 'edge', 'four bites eat it', 'clicker.kiln', ['hit=5', 'hit=4']),
  d('clicker', 'edge', 'six bites eat it', 'clicker.kiln', ['hit=5', 'hit=6']),
  d('roll', 'edge', 'over at the second fall', 'roll.kiln', ['tally fell 3 -1', 'tally fell 2 -1']),
  d('coins', 'edge', 'a coin counts two', 'coins.kiln', ['tally coin hit=5', 'tally coin 0 2 hit=10']),
  // after
  d('jump', 'after', 'the last fall opens nothing: it goes on', 'jump.kiln', ['  when dead load:lost.kiln\n', '']),
  d('jump', 'after', 'a fall does not bring the hero back', 'jump.kiln', ['  when fell reset:hero\n', '']),
  d('catch', 'after', 'the game goes on after the last miss', 'catch.kiln', ['  when lose load:lost.kiln\n', '']),
  d('flow', 'after', 'Enter on the lost screen starts the road, not the title', 'lost.kiln', ['load:title.kiln', 'load:flow.kiln']),
  d('flow', 'after', 'the won screen has no way back', 'won.kiln', ['  button again load:title.kiln key=enter\n', '']),
  d('flow', 'after', 'winning opens the lost screen', 'flow.kiln', ['load:won.kiln', 'load:lost.kiln']),
  d('dodge', 'after', 'being hit opens the won screen', 'dodge.kiln', ['when hit load:lost.kiln', 'when hit load:won.kiln']),
  d('clicker', 'after', 'the count starts again instead of ending', 'clicker.kiln', ['when full load:full.kiln', 'when full reset:count']),
  d('roll', 'after', 'the third fall does not end it', 'roll.kiln', ['  when dead load:over.kiln\n', '']),
  // control
  d('gold', 'control', 'left and right are the other way round', 'gold.kiln', ['ctrl 5 0', 'ctrl -5 0']),
  d('jump', 'control', 'no jump', 'jump.kiln', ['ctrl 5 12', 'ctrl 5']),
  d('catch', 'control', 'the cat does not move', 'catch.kiln', ['  ctrl 9 0\n', '']),
  d('clicker', 'control', 'clear is on X, and the text says C', 'clicker.kiln', ['key=c', 'key=x']),
  d('flow', 'control', 'the title starts with S', 'title.kiln', ['key=enter', 'key=s']),
  d('key', 'control', 'the hero is a tenth as fast', 'key.kiln', ['ctrl 6 0', 'ctrl 0.6 0']),
  // text
  d('coins', 'text', 'the count is not written', 'coins.kiln', ['Coins_%', 'Coins']),
  d('catch', 'text', 'caught and missed are changed over on the screen', 'catch.ts', ['Caught_${g.caught}__Missed_${g.missed}', 'Caught_${g.missed}__Missed_${g.caught}']),
  d('flow', 'text', 'the title says Space', 'title.kiln', ['Enter:_start', 'Space:_start']),
  d('dodge', 'text', 'the won screen says Hit', 'won.kiln', ['You_made_it', 'Hit']),
  d('jump', 'text', 'the hero has the colour of the night', 'jump.kiln', ['color=tomato', 'color=#141518']),
  d('key', 'text', 'the key is behind a wall of its colour', 'key.kiln', ['entity bars', 'entity sign\n  pin left 0 0\n  box 9 9\n  sprite color=gold\n\nentity bars']),
  d('clicker', 'text', 'the count stands outside of the screen', 'clicker.kiln', ['pin top 0 1', 'pin top 0 -3']),
  // rare
  d('catch', 'rare', 'a fish can fall where the cat cannot reach', 'catch.ts', ['w.rand() % 19', 'w.rand() % 40']),
  d('flow', 'rare', 'the second car hits nobody', 'flow.kiln', ['  pace x 0 18 5\n  trigger hero hit load:lost.kiln', '  pace x 0 18 5']),
  d('dodge', 'rare', 'the first ball hits nobody', 'dodge.kiln', ['  pace x 1 18 7\n  trigger hero hit', '  pace x 1 18 7']),
  d('coins', 'rare', 'the third coin is a picture only', 'coins.kiln', ['entity coin3\n  like coin\n  pos 7 5', 'entity coin3\n  pos 7 5\n  box 0.6 0.6\n  sprite color=gold\n\nentity coin6\n  like coin\n  pos 12 5']),
  // missing
  d('key', 'missing', 'the bars stop nobody', 'key.kiln', ['  sprite color=slategray\n  solid', '  sprite color=slategray']),
  d('clicker', 'missing', 'C clears nothing', 'clicker.kiln', ['  when clear reset:count\n', '']),
  d('coins', 'missing', 'there is no door', 'coins.kiln', ['  solid\n  when open', '  when open']),
  d('dodge', 'missing', 'the balls do nothing', 'dodge.kiln', ['  pace x 1 18 7\n  trigger hero hit', '  pace x 1 18 7'], ['  pace y 1 10 2\n  trigger hero hit', '  pace y 1 10 2']),
  d('roll', 'missing', 'the gem is not counted', 'roll.kiln', ['  tally gem\n', '']),
  d('catch', 'missing', 'misses are not counted', 'catch.ts', ['g.missed = (g.missed as number) + 1;', '']),
  // other
  d('key', 'other', 'the bars go by themselves after three seconds', 'key.kiln', ['  when key despawn-self', '  timer 3 key despawn-self']),
  d('coins', 'other', 'touching a coin takes the hero away', 'coins.kiln', ['trigger hero coin despawn-self', 'trigger hero coin despawn-other']),
  d('jump', 'other', 'a fall gives a life', 'jump.kiln', ['tally fell 3 -1', 'tally fell 3 1']),
  d('flow', 'other', 'a car that hits sends the hero back, and nothing ends', 'flow.kiln', ['  pace x 0 18 8\n  trigger hero hit load:lost.kiln', '  pace x 0 18 8\n  trigger hero hit\n  when hit reset:hero']),
  d('gold', 'other', 'the goal is reached from the start', 'gold.kiln', ['pos 12 5', 'pos 4.5 5']),
];
