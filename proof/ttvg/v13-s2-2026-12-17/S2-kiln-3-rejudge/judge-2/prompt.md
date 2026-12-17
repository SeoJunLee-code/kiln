You are an independent tester. Someone else built a small game from the spec below. You did not build it, you cannot see its source, and nobody will answer questions. Your job is to play it and decide, for each screen pass check, whether it holds.

## How you play

You have one command, which starts the game fresh each time, plays a timeline of key presses and mouse clicks you write, and saves pictures of the screen at the times you ask:

    node play.mjs --plan PLAN.json --out DIR

Write PLAN.json (inside /home/user/kiln/proof/ttvg/v13-s2-2026-12-17/S2-kiln-3-rejudge/judge-2/judge) like this, times in milliseconds from the moment the game is shown:

    {"end": 6000, "shots": [0, 1500, 3000, 5900],
     "events": [{"t": 500, "press": "Enter", "ms": 100},
                {"t": 900, "down": "Space"}, {"t": 2000, "up": "Space"},
                {"t": 2500, "click": [320, 200]}, {"t": 2600, "move": [100, 100]},
                {"t": 3000, "mousedown": [100, 100]}, {"t": 3100, "move": [200, 100]}, {"t": 3200, "mouseup": [200, 100]}]}

Keys: Space, Enter, Escape, Tab, Shift, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Minus, Equal, Plus (Shift and Equal), A-Z, 0-9. The view is 960x540 pixels; mouse points are in those pixels. Moves between a mousedown and its mouseup drag with the left button held. Lines the machine prints for any game (no GPU, no sound card) are already left out. At most 40 shots and 180000 ms per play. The command prints the picture files and any errors or warnings the game printed; open the pictures with Read. Every play starts the game from the beginning, so a check that needs several steps is one plan. Play as many times as you need; each play costs time, so plan each one to answer several checks when you can.

## A faster way to play this game

This game's engine can also play a plan without the clock:

    node trial.mjs --plan PLAN.json --out DIR

It takes the same PLAN.json as the play box and plays it the way the game's page does, but as fast as the machine goes (a 3-minute plan takes seconds). The pictures are drawn by the game's own page at the same moments. For each shot it also prints one line: the text on the screen, the colour that covers most of it, and a state hash. It adds three things to a plan:

- `"every": 500` prints such a line every 500 ms, without a picture (`end` may be up to 600000 here, `every` at most 600 lines).
- A `seek` event asks the engine to find a play from that moment until a text shows, dropping plays where another text shows on the way: `{"t": 1200, "seek": {"see": "Distance (\\d+) m", "least": 1000, "avoid": "Run over", "keys": ["Space"]}}`. `see` and `avoid` are regular expressions matched against each line of text on the screen; with `least`, the number caught by the group in `see` must be at least that. The engine tries plays of those keys, each held or not in steps of 250 ms (`"step"`), up to 120000 ms (`"within"`). Times after a seek count from the moment it found, so you can go on from there (press P, take shots). It prints whether it found one.
- DIR/plan.json is the play it made with every key spelled out: give it to the play box to watch the same play in real time.

Use whichever you like. Everything you decide still rests on what you saw in the pictures and the lines.

## The spec the game was built from

# Lap race

A written spec for one small 3D game. Build it from this text alone. Nobody will answer
questions.

## The game

1. The game is in 3D. The player drives a small car around a closed track. The camera
   sits behind and above the car, looks where the car points, and follows it.
2. Up accelerates, Down brakes and then reverses, Left and Right steer. The car only
   turns while it is moving. With no key held it slows to a stop within a few seconds.
   It has a top speed.
3. The track is a loop of road with at least four corners, at least one to the left and
   one to the right. Walls stand along both sides. Hitting a wall slows the car and turns
   it aside; the car never passes through a wall and never gets stuck in one for good.
4. Off the road, between road and wall, the ground is rough: the car's top speed there is
   at most half of what it is on the road.
5. One stretch of the track has a ramp followed by a gap in the road. Gravity acts on the
   car. Taken at speed the car flies over the gap and lands on the far side; taken too
   slowly it drops into the gap. A car in the gap is put back on the road just before the
   ramp, standing still, after about one second.
6. At least six loose cones stand on the road. They are not walls: a car that hits one
   knocks it away, it tumbles and slides, and it stays where it comes to rest until the
   race is started again.
7. A race is three laps. A lap counts only when the car has passed every part of the loop
   in order; crossing the line backwards, or turning round after the start and crossing
   it again, does not count.
8. One other car, driven by the computer, races too. It follows the track, takes the
   ramp, and finishes three laps by itself in a time a careful player can beat. The two
   cars cannot pass through each other.
9. A race opens with a countdown `3`, `2`, `1`, `Go`. Neither car moves before `Go`.
10. During the race the screen shows the lap as `Lap 1/3`, the time of the race in
    seconds with tenths, the player's place as `1st` or `2nd`, and the car's speed.
11. When the player finishes the third lap a panel shows `Finished`, the place, the total
    time, and the time of each of the three laps. Enter goes back to the title.
12. The game opens on a title screen with the game's name and `Press Enter`. Enter starts
    a race.

## What "done" means

- Every file of the game is inside the folder `game/`.
- The game starts in the engine's ordinary way of running a game, with no error and no
  warning.
- Everything under "The game" holds for a person who plays with the arrow keys and Enter.
  Check as much of that as the engine lets you check without a person.

When done, list the files and say how the game is started.

## The checks

## Screen pass checks

| # | Do | See |
|---|---|---|
| 1 | Start the game. | A title and `Press Enter`. No error or warning where it was started. |
| 2 | Press Enter; hold Up during the countdown. | `3`, `2`, `1`, `Go` in 3D behind a car; no car moves before `Go`. |
| 3 | Hold Up after `Go`. | The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown. |
| 4 | Release every key. | The car slows and stops within a few seconds. |
| 5 | From rest press Left; then drive and steer both ways. | At rest the car does not turn. Moving, it turns each way and the camera turns with it. |
| 6 | Hold Down from rest. | The car goes backwards. |
| 7 | Drive into a wall at speed. | The car is slowed and deflected, stays on the track side of the wall, and can drive on. |
| 8 | Drive on the ground beside the road. | Top speed visibly lower than on the road, about half or less. |
| 9 | Hit a cone. | It is knocked away, tumbles or slides, and is still where it stopped a lap later. |
| 10 | Take the ramp at top speed. | The car leaves the ground, clears the gap and lands on the road. |
| 11 | Take the ramp slowly. | The car drops into the gap and, about a second later, stands before the ramp. |
| 12 | Watch the other car for a lap. | It follows the road, takes the ramp and comes round again without help. |
| 13 | Drive into the other car. | The cars push each other; neither passes through. |
| 14 | Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. | The lap still reads `Lap 1/3`. |
| 15 | Complete a lap properly. | `Lap 2/3`. |
| 16 | Finish three laps. | `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title. |
| 17 | Count corners and cones on a lap. | At least four corners, both directions; at least six cones at the start. |

A game passes when all seventeen hold. A race a person cannot finish in ten tries fails
checks 15 and 16.

## Rules

- Judge only what you see in the pictures and the printed errors and warnings. A check holds only if you saw it hold. If you could not get the game to show it after a fair try, the answer is `unsure`, not `pass`.
- "No error or warning" in a check means the play box printed none.
- Where a check asks a person to try several times (for example ten tries to get past a point), try that many times in plans, and say how many you tried.
- Do not guess the engine or how the game was made; it does not matter.

## Write each answer as soon as you decide it

The run can be stopped at its time limit before you write your final answer. So as soon as you decide a check, write that one answer to its own file, `/home/user/kiln/proof/ttvg/v13-s2-2026-12-17/S2-kiln-3-rejudge/judge-2/judge/answers/N.json` for check N, with the Write tool:

    {"v": "pass", "why": "play 2, shot-003000.png: the score went from 0 to 1"}

If you change your mind later, write the file again. Answers in your final JSON are the ones that count; the files keep what you decided if the run is stopped first.

## Your answer

End with one JSON object and nothing after it:

    {"checks": {"1": {"v": "pass", "why": "shot-000000.png of play 1: title, Best 0, Press Enter; no errors"}, "2": {"v": "fail", "why": "..."}, ...}, "plays": N}

`v` is `pass`, `fail` or `unsure`. `why` names the play and picture you rely on and what it showed, in one or two sentences.