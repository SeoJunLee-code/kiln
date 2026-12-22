# Practice set 6: notes of its writer

Written without opening the checker, its earlier material, HANDOFF.md, docs/, PRs or other branches.
Twelve right games, four single mistakes for each in `defects.json` (48).

## The games

| Folder | What it is | Built as | Language |
|---|---|---|---|
| hill_cannon | aim and power, five shots, three targets behind a hill | one scene + script | English |
| water_pipes | turn pipe pieces with the mouse, 60 seconds | one scene + script, mouse | Korean |
| push_ball | push three red balls off a floating board, 3D | four scenes + small script, physics=rapier | Korean |
| slime_castle | sword, slimes, doors, hearts, a king in room 3 | six scenes + script, the big one (546 lines) | English |
| juice_stand | hand out the drink the guest asks for, 8 seconds each | one scene + script | Korean |
| matchsticks | 21 matches, 1 to 3 in turn with the computer, the last one loses | one scene + script | Korean |
| ice_fishing | hook up and down, ten fish in 90 seconds, jellyfish cut the line | one scene + script | Korean |
| ghost_maze | eat 59 dots with two ghosts behind you, three lives | three scenes, no script | English |
| pocket_golf | three holes in 12 strokes | five scenes + script | English |
| flip_robot | one button flips gravity, spikes, exit | three scenes + small script | English |
| tank_duel | two players on one keyboard, first to five | one scene + script | English |
| ski_gates | twelve gates, trees, three misses end it | five scenes, no script | Korean |

`flip_robot` and `tank_duel` have a `> no lose:` line.

## How each was confirmed

For every game: `check` has no error (only K300, the scene files hold no expects of their own because the
inputs do); `test DIR` ends with `failed=0`, `open=0`, `FAIL=0`; six short `fuzz` runs of each playable scene
threw nothing; and I opened pictures (`look`, 620x540) of every scene, at the start, in play and at each end,
and one picture of each game in play in a wide window (1060x640).

- Winning and losing plays were recorded by small driver programs outside the repository (they read the state
  and press keys) or typed by hand, then checked by `test`.
- The games with several scenes were also played through with `test --follow`, end screen and new start
  included: pocket_golf (strokes 2, 5, then 0 in the new round), flip_robot (tries 2, then 1), ski_gates (10 gates on the
  end screen, then 0), slime_castle (title, rooms 1 to 3, win, title, room 1 with four hearts). push_ball and ghost_maze load
  their play scene afresh and keep nothing; there each scene was tested by itself, not followed.
- Things found wrong and mended on the way: balls drawn as cubes in 3D (a ball mesh was added), a floor box that hid
  the walls (pocket_golf, flip_robot), texts too long for a narrow window, a robot that could not flip off the
  ceiling, a shell fired from right against a wall that flew into the wall and never came back (tank_duel).
- Not done: nothing was tried in a real browser by hand. That the named keys work rests on the key table in
  `src/prove.ts` and `web/player.ts`: arrows and W A S D are the directions, Space and Z are `a`, Enter is `enter`, and
  I J K L, F, R and digits reach the game by name.

Small things I know of and left:
- ice_fishing: a golden fish as the last one can show 11/10.
- ski_gates: a skier who crosses a flag pole in the very tick the gate passes could count both as passed and as missed.
- slime_castle: a slime goes straight for the knight and can stay stuck behind a pillar until the knight moves.
- pocket_golf: that the strokes go on from hole to hole, and in slime_castle that the hearts do, is in the table but no input in
  the folder shows it, because each scene is tested from its own file. I saw it only in the follow plays.

## The defects

Each was put into a copy; every first text occurs exactly once in its file, `check` has no error, and the
copy was run beside the right game with the same keys until the state a player sees differed. The ones that only change what is
drawn were looked at: hill_cannon text, water_pipes text, juice_stand text, ice_fishing text, pocket_golf text,
ski_gates text, matchsticks after. Those that need a whole play were followed over the scenes: slime_castle after, pocket_golf
after, flip_robot after.

By kind: edge 7, after 7, control 6, text 7, rare 7, missing 7, other 7.

Unsure of, or worth knowing:
- flip_robot control (a flip in mid air) and water_pipes other (the piece turns the other way) go against the table, not
  against the words of the request.
- flip_robot after shows nothing when the first game was won at the first try: the next one then starts at 1 either way.
- pocket_golf rare needs a second stroke into the pond of hole 3 from another place than the tee.
- water_pipes rare does not stop the puzzle from being solved; the side arm of a T just stays grey, and so does what hangs on it.
- ice_fishing rare needs a jellyfish to meet the hook while a fish hangs on it, which only happens with fish from the deep.
- hill_cannon rare shows at 70 degrees, and by the same table at 20 degrees too, where the ball leaves slower to the
  side than it should.
- ghost_maze rare can be seen in the picture (a gap in the right wall) and by walking out through it; I walked out with a
  driver; in the right game the same keys stay inside the maze and end in being caught.
- ghost_maze edge also shows 58 instead of 59 at the start.
- tank_duel other also leaves the shell lying at the wall, where it still hits a tank that drives into it. I saw it lie
  there and block the next shot; the hit follows from the code and was not played.
- ski_gates missing makes `check` give a warning (K335, an event nothing emits), not an error.
