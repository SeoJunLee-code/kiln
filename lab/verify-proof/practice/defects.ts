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

/** The kind of each row of the public games, whose tables have no such column. */
export const PUBLIC: Record<string, Record<number, string>> = {
  platformer: { 1: 'control', 2: 'control', 3: 'rule', 4: 'rule', 5: 'rule', 6: 'lose', 7: 'win', 8: 'control', 9: 'thing' },
  runner: { 1: 'control', 2: 'rule', 3: 'control', 4: 'rule', 5: 'lose', 6: 'rule', 7: 'control', 8: 'rule', 9: 'control', 10: 'rule', 11: 'thing' },
  race: { 1: 'control', 2: 'rule', 3: 'control', 4: 'control', 5: 'rule', 6: 'rule', 7: 'rule', 8: 'rule', 9: 'rule', 10: 'win', 11: 'thing' },
};
/** A second set, written after the first was scored and the prover mended by it, and before the prover was run on any of these. (One of the forty was no defect: `reset:all` for `reset:hero` in jump plays the same. It is taken out.) */
export const SECOND: Defect[] = [
  d('platformer', 'edge', 'two lives', 'level.kiln', ['tally fell 3 -1', 'tally fell 2 -1']),
  d('platformer', 'edge', 'a coin counts two', 'level.kiln', ['  tally coin\n', '  tally coin 0 2\n']),
  d('platformer', 'after', 'out of lives opens the winning screen', 'level.kiln', ['when dead load:over.kiln', 'when dead load:win.kiln']),
  d('platformer', 'after', 'a bat takes a life and the hero stays there', 'level.kiln', ['when fell reset:hero', 'when fell emit:none_yet']),
  d('platformer', 'control', 'no jump', 'level.kiln', ['ctrl 5 12', 'ctrl 5']),
  d('platformer', 'text', 'the coins are not written', 'level.kiln', ['Coins:_%/6', 'Coins']),
  d('platformer', 'text', 'the lives are written off the screen', 'level.kiln', ['pin top-right -0.3 0.3', 'pin top-right 6 0.3']),
  d('platformer', 'missing', 'the bat does nothing', 'level.kiln', ['  trigger hero hurt\n', '']),
  d('platformer', 'other', 'a coin stays where it is', 'level.kiln', ['trigger hero coin despawn-self', 'trigger hero coin']),
  d('runner', 'control', 'Space does nothing, Up does', 'runner.ts', ["w.on('space') || w.on('up')", "w.on('up')"]),
  d('runner', 'control', 'the pause is on O, and the text says P', 'run.kiln', ['pause key=p', 'pause key=o']),
  d('runner', 'after', 'a crash starts a run again at once', 'run.kiln', ['when crash load:over.kiln', 'when crash load:run.kiln']),
  d('runner', 'rare', 'bars that hang from the ceiling do nothing', 'runner.ts', ["w.get(id, 'pos'), w.get(id, 'box'))) w.emit('crash'", "w.get(id, 'pos'), w.get(id, 'box')) && w.get(id, 'pos').y > fx(1)) w.emit('crash'"]),
  d('runner', 'missing', 'the world never goes faster', 'runner.ts', ['FASTER = fx(0.2)', 'FASTER = fx(0)']),
  d('runner', 'other', 'every run is a new best', 'runner.ts', ['g.fresh = g.dist > g.best ? 1 : 0', 'g.fresh = 1']),
  d('runner', 'other', 'two runs are not the same', 'runner.ts', ["if (w.tick === 0) { g.speed = START;", "if (w.tick === 0) { g.speed = START + fx(g.best % 7);"]),
  d('runner', 'text', 'the coins are not written', 'run.kiln', ['Coins:_{coins.tally.n}', 'Coins']),
  d('race', 'edge', 'two laps', 'race.kiln', ['laps=3', 'laps=2']),
  d('race', 'missing', 'the cones stand fast', 'race.kiln', ['  solid\n  push\n', '  solid\n']),
  d('race', 'missing', 'the grass is as fast as the road', 'race.kiln', ['car top=12 road=road', 'car top=12']),
  d('race', 'missing', 'the west wall stops nobody', 'race.kiln', ['entity wallW\n  like wall\n', 'entity wallW\n  sprite color=#c8553d\n']),
  d('race', 'other', 'the other car stands still', 'race.kiln', ['car top=10.5', 'car top=0']),
  d('coins', 'after', 'the won screen opens a scene of its own again and again', 'won.kiln', ['load:coins.kiln', 'load:won.kiln']),
  d('coins', 'control', 'only the left key moves the hero', 'coins.kiln', ['ctrl 6 0', 'pace x 1 18 6']),
  d('catch', 'other', 'a missed fish counts as caught too', 'catch.ts', ["w.emit('miss');", "w.emit('miss');\n      g.caught = (g.caught as number) + 1;"]),
  d('catch', 'text', 'the text is one behind', 'catch.ts', ['Caught_${g.caught}__', 'Caught_${Math.max(0, (g.caught as number) - 1)}__']),
  d('dodge', 'control', 'the hero can walk out of the field', 'dodge.kiln', ['  solid\nentity wall_right', 'entity wall_right']),
  d('dodge', 'text', 'the time left is not written', 'dodge.kiln', ['Left_%', 'Left']),
  d('dodge', 'other', 'the ball that hits goes, and the game goes on', 'dodge.kiln', ['  when hit load:lost.kiln\n', '  when hit despawn:ball2\n']),
  d('flow', 'text', 'the home strip has the colour of the road', 'flow.kiln', ['color=limegreen', 'color=#141518']),
  d('flow', 'rare', 'the hero is hit only by the front of the car', 'flow.kiln', ['entity car1\n  pos 1 6\n  box 2 1', 'entity car1\n  pos 1 6\n  box 0.2 1']),
  d('flow', 'edge', 'the hero walks at half the speed', 'flow.kiln', ['ctrl 5 0', 'ctrl 2.5 0']),
  d('jump', 'missing', 'the flag does nothing', 'jump.kiln', ['  trigger hero win load:won.kiln\n', '']),
  d('key', 'other', 'the chest opens without the key', 'key.kiln', ['  pos 14 4\n  box 0.4 4', '  pos 14 1\n  box 0.4 4']),
  d('key', 'text', 'the key cannot be seen', 'key.kiln', ['  sprite color=gold\n  trigger hero key', '  sprite color=transparent\n  trigger hero key']),
  d('clicker', 'other', 'C takes one bite off', 'clicker.kiln', ['  when clear reset:count\n', '  when clear emit:bite\n']),
  d('clicker', 'rare', 'only the left half of the cookie can be clicked', 'clicker.kiln', ['entity cookie\n  pos 8 4\n  box 4 4\n  sprite color=chocolate\n  button bite', 'entity cookie\n  pos 8 4\n  box 2 4\n  sprite color=chocolate\n  button bite\n\nentity half\n  pos 10 4\n  box 2 4\n  sprite color=chocolate']),
  d('roll', 'other', 'the gem ends the game', 'roll.kiln', ['trigger ball gem despawn-self', 'trigger ball win despawn-self']),
  d('roll', 'control', 'up and down are the other way round', 'roll.kiln', ['drive 14 top=7', 'drive -14 top=7']),
];
/**
 * A third set, on four games of its own (new/), written after the prover was mended by the second: games and defects were
 * both committed before the prover was run on any of them. Two of the four games, thought right when written, were not:
 * the ground lay over the gems, and the quiz asked for the key A, which the page takes for left. The prover said so; both
 * are put right here.
 */
export const THIRD: Defect[] = [
  d('gems', 'edge', 'two gems are enough', 'gems.kiln', ['hit=3', 'hit=2']),
  d('gems', 'edge', 'twelve seconds', 'gems.kiln', ['timer 15', 'timer 12']),
  d('gems', 'after', 'time up opens the winning screen', 'gems.kiln', ['when late load:lost.kiln', 'when late load:won.kiln']),
  d('gems', 'text', 'the bag says 3 of 4', 'gems.kiln', ['Gems_%/3', 'Gems_%/4']),
  d('gems', 'missing', 'the second gem cannot be taken', 'gems.kiln', ['entity gem2\n  like gem\n', 'entity gem2\n  box 0.6 0.6\n  sprite color=magenta\n'], ['hit=3', 'hit=2']),
  d('gems', 'control', 'the player goes up when down is pressed', 'gems.kiln', ['ctrl 7 0', 'ctrl -7 0']),
  d('gems', 'other', 'the clock stops at the first gem', 'gems.kiln', ['entity toolate\n', 'entity stop\n  when gem despawn:clock\nentity toolate\n']),
  d('guard', 'edge', 'jail at the second time', 'guard.kiln', ['tally caught 3 -1', 'tally caught 2 -1']),
  d('guard', 'edge', 'jail at the fifth time', 'guard.kiln', ['tally caught 3 -1', 'tally caught 5 -1']),
  d('guard', 'after', 'caught, and the thief stays there', 'guard.kiln', ['when caught reset:thief', 'when caught reset:guard']),
  d('guard', 'missing', 'the guard stands still', 'guard.kiln', ['  pace y 1 10 6\n', '']),
  d('guard', 'after', 'the door leads to jail', 'guard.kiln', ['escape load:out.kiln', 'escape load:jail.kiln']),
  d('guard', 'text', 'the guard is as dark as the floor', 'guard.kiln', ['sprite color=crimson', 'sprite color=#20242c']),
  d('guard', 'text', 'the jail screen says escaped', 'jail.kiln', ['label 감옥', 'label 탈출!']),
  d('quiz', 'other', 'Brick is right and Apple is wrong', 'quiz.kiln', ['apple load:right.kiln', 'apple load:wrong.kiln'], ['brick load:wrong.kiln', 'brick load:right.kiln']),
  d('quiz', 'other', 'both answers are right', 'quiz.kiln', ['brick load:wrong.kiln', 'brick load:right.kiln']),
  d('quiz', 'control', '2 takes Apple too', 'quiz.kiln', ['button brick load:wrong.kiln key=2', 'button apple load:right.kiln key=2']),
  d('quiz', 'text', 'the second answer is not written', 'quiz.kiln', ['  label 2:_Brick\n', '']),
  d('quiz', 'after', 'after a wrong answer there is no way back', 'wrong.kiln', ['  button next load:quiz.kiln key=enter\n', '']),
  d('order', 'edge', 'shut at the fourth wrong key', 'order.ts', ['>= 5', '>= 4']),
  d('order', 'edge', 'shut at the sixth wrong key', 'order.ts', ['>= 5', '> 5']),
  d('order', 'missing', 'a wrong key leaves the lamps lit', 'order.ts', ['else { o.lit = 0; ', 'else { ']),
  d('order', 'text', 'the text counts the wrong keys', 'order.ts', ['Lit_${o.lit}_of_3', 'Lit_${o.wrong}_of_3']),
  d('order', 'other', 'any right key lights a lamp, in any order', 'order.ts', ['key === RIGHT[o.lit as number]', "key !== '-'"]),
  d('order', 'rare', 'after one mistake the right order does not open it', 'order.ts', ['if (o.lit === 3) w', 'if (o.lit === 3 && o.wrong === 0) w']),
  d('order', 'control', 'the key 3 does nothing', 'order.ts', ["['1', '2', '3'].find", "['1', '2'].find"]),
];
