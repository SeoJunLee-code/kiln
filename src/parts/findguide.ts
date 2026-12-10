// The `guide find` section: how to write a sketch for `kiln find`. Registered in src/guide.ts.
export const FIND_GUIDE = `Write a SKETCH (NAME.sketch): what must be true (checks) and a short game with holes. Then
  node src/cli.ts find NAME.sketch        (--out DIR, --seed S, --evals N)
fills the holes by searching until every check passes, and writes an ordinary game beside it:
NAME.kiln, NAME.ts (the rules), NAME.CHECK.input per check, NAME.found (hole values, and for each
check its tick and hash: node src/cli.ts test NAME.kiln --input NAME.CHECK.input replays it).
It says which check failed and why. Fix the sketch, not the written game, and run find again.

A SKETCH is a scene plus these lines. Units: 1 = a cell, y grows down. An entity is one line:
  entity hero: pos 5 14; box 1 1; vel; body; sprite color=#5bc0de glyph=@
  prefab coin: tag coin; box 0.6 0.6; sprite color=gold        (levels place prefabs; #coin: all)
  world hz=60 gravity=0,30     entity cam: pos 16 9; camera 32 18 (a view following the entity)
  pos X Y, box W H, vel (moves by its speed), body (falls, stands; hero.body.grounded),
  solid (blocks), ctrl SPEED jump=J (arrows walk, up jumps), pace AXIS MIN MAX SPEED, tag NAME
HOLES  ?20..45  a number the search picks (?0.1..0.3/0.05: in steps)   ?red|blue  one of these
  anywhere a number goes: world gravity=0,?20..40, ctrl ?4..9 jump=?8..16, in a rule, a level
GAME   rules, each line indented two spaces under \`game\`:
  var score lives=3           numbers of a run (start value 0 unless =N); keep NAME: no start resets it
  best best of score          when a run ends: the larger; newbest is 1 if it grew
  start enter                 a title screen until this key, and again after over (a new run)
  pause p                     stops and goes on (shows the paused lines)
  each: dist += speed * dt    every tick of a run; actions joined by , (each if COND: only while it holds)
  hold space: hero.vel.y -= 90 * dt     press z: ...   (the tick it goes down)
  click ENT: ...   drag ENT: ...        the mouse on ENT's box (a board's cells); drag: while held
  touch hero #coin: coins += 1, hide other, emit coin      (other: the second; #tag: any of them)
  when dist >= 1000: emit far           the tick it becomes true
  every 1 / speed while running: ...    a period in seconds; time counts only while it holds (if: the same)
  RULE if CONDITION: ...                any rule may say when it holds (press n if not running: ...)
  recycle #bar #coin behind hero by 360 what passed 30 behind moves on by 360 (endless runners)
  color bg floor(dist / 500) #123 #345  the sprite colour of entity bg, picked by a number
  hud top-left "{dist} m"               top top-right left center right bottom-left bottom bottom-right
  title "Name" "Press Enter"   over "Run over" "New best" if newbest   paused "Paused"
  button play "Play" "Pause" if running; key space; lit if CONDITION: running = 1 - running
  text "Alive {cells.board.alive}" if CONDITION     buttons and texts stack in a panel; texts are
                              text1, text2, ... in the order written; a button's look: NAME.sprite.color
                              (#2f3a4f, #56688c under the pointer, #b9832c lit, #e0a845 lit and under it)
ACTIONS  VAR = EXPR, VAR += EXPR, ENT.comp.field = EXPR, over, emit NAME, hide ENT, show ENT,
  next VAR of 1 2 5 10, prev VAR of 1 2 5 10, ACTION if CONDITION
EXPR  numbers, vars, dt, t (seconds of the run), ENT.comp.field, + - * / %, ( ), min max abs floor,
  < <= > >= == !=, and or not. Text: {expr} or {expr:1} (one decimal).
KEYS  left right up down enter a b, and every key by its name: space z x p r n c escape minus plus 1
LEVELS  level course len=360 top=1 bottom=16 every=?9..18 gap=?4..7 sweeps=0.25 coins=0.6 seed=?1..40
          obstacles for a runner (prefabs bar, sweep, coin; it places no hero: write one); level maze w=15 h=11 coins=3 seed=?1..99
          (tiles: hero, exit, coin); level platforms len=60 pit=3 rise=2 coins=6 seed=?1..60 (hero, goal, coin)
BOARD   board cells: 40 30; alive #f2c94c; dead #1d2433; lines #3a4252; wrap; rule B3/S23; undo 20
        (cells is the entity: click cells, point cells C R, cells.board.alive; seed N: fill's numbers)
        pattern glider: .#. ..# ###
  actions: step flip paint clear undo cells, fill cells 0.33, stamp cells glider (or stamp cells N)
  fill: the same board first after every start of the program, then others; undo takes back
  flip (with the paint it began), clear, fill, stamp; not step
  read: cells.board.alive, cells.board.same (1: the last step changed nothing), cells.board.cx, .cy
CHECKS  check NAME: items joined by ;   (or the items indented under check NAME)
  input  TICK KEY (pressed one tick), TICK KEY down|up, TICK BUTTON tap, TICK click BOARD C R,
         TICK point BOARD C R, TICK pointer X Y, TICK mouse down|up
  expect at T ENT.comp.field OP V (V may be @T2: that field at tick T2; @T2+1.5), reach A B by T,
         never A B, gone A by T, event NAME by T, count NAME OP N at T
  labels: hud1 title1 over1 paused1 text1 ... their .label.text, spaces as _ (Coins_0)
  rules state: game.vars.NAME   events: start over paused resumed and every emit
  check NAME solve: ...     the engine finds an input that meets the reach/gone/event goals and
                            keeps every other line (count, at, never) true to its tick
The engine adds checks of its own: the title shows, the start key starts, the pause key pauses.
REPAIR  node src/cli.ts find --fix GAME.kiln [--keep L,L] [--write]: after a change broke a check,
  a new input or one or two numbers changed (never an expect line, never a kept line).
EXAMPLE (a platformer: 5 checks pass in 3 s, 3 of them the engine's own)
world hz=60 gravity=0,?20..40
game
  var coins won
  start enter
  pause p
  touch hero #coin: coins += 1, hide other, emit coin
  touch hero goal: won = 1, emit goal, over
  when hero.pos.y > 16: emit fell, over
  hud top-left "Coins {coins}"
  title "Coin hills" "Press Enter"
  over "You made it" if won "You fell" if not won
prefab hero: box 0.8 0.9; vel; body; ctrl ?4..9 jump=?8..16; camera 24 15; sprite color=#d9534f
prefab goal: box 1 2; sprite color=#5cb85c
prefab coin: tag coin; box 0.6 0.6; sprite color=gold
level platforms len=60 seed=?1..60 pit=3 rise=2 coins=6
check jump: 10 enter; 30 up down; 34 up up; at 40 hero.pos.y < @30-1.5
check goal solve: 10 enter; event goal by 1800; count fell == 0 at 1800`;
