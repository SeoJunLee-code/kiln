# What the tester found

- Check 1: Start the game. -> A title and `Press Enter`. No error or warning where it was started.
  Tester (fail): Play 20 command without --scene: the play box printed 'E which scene starts the game? give --scene NAME.kiln' and stopped. With --scene main.kiln, o20 shot-000000.png shows 'Lap Race' and 'Press Enter' with no errors, but the game does not start the ordinary way.
- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): Plays 20, 21, 22, 25, 26: ArrowUp held after Go for 2-10 s, Speed stays 0 and the car never moves (e.g. o26 shot-016000.png after 10 s of Up). The HUD (Lap 1/3, Time, place, Speed) is shown.
- Check 4: Release every key. -> The car slows and stops within a few seconds.
  Tester (fail): The car could not be brought up to speed with Up, and its motion under other keys was erratic (play 23 shots 6600-7500 go from Speed 61 to 4 to 0 with keys still held), so a normal slow-down with no key held could not be seen.
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): Play 23 shot-005400.png and play 21 shot-011000.png: pressing ArrowLeft at rest gave Speed 15 / Speed 41 and the car turned and moved, so the car turns and moves from rest.
- Check 6: Hold Down from rest. -> The car goes backwards.
  Tester (fail): Play 24 shot-007000.png: ArrowDown held from rest for 2 s, Speed 0, car did not move. Reversing only came later, under other keys.
- Check 7: Drive into a wall at speed. -> The car is slowed and deflected, stays on the track side of the wall, and can drive on.
  Tester (fail): Up does not drive the car, so it cannot be driven into a wall at speed with the arrow keys (plays 20-26).
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (fail): Up does not drive the car, so top speed on the road and on the grass cannot be compared with the arrow keys.
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (fail): Up does not work, so a cone cannot be hit on purpose. In play 21 shot-012000/015900 the car stopped against a cone that hardly moved.
- Check 10: Take the ramp at top speed. -> The car leaves the ground, clears the gap and lands on the road.
  Tester (fail): The car cannot be driven to the ramp at top speed with the arrow keys (Up does nothing, plays 20-26).
- Check 11: Take the ramp slowly. -> The car drops into the gap and, about a second later, stands before the ramp.
  Tester (fail): The car cannot be driven onto the ramp in a controlled way with the arrow keys.
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (fail): The player car cannot be steered into the other car with the arrow keys because Up does not move it.
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (unsure): In play 22 the car ended up behind the line and the lap still read Lap 1/3 (shot-011000/014000), but the full turn-round, back-and-forward move could not be done with the broken controls.
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (fail): No lap could be completed: Up never moved the car in 5 plays (20, 21, 22, 25, 26), and the lap stayed Lap 1/3 throughout.
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (fail): The race cannot be finished with the arrow keys because Up does not accelerate the car. Finished panel never seen.
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): From the start view (o20 shot-000000.png) about 5-6 cones and a turn ahead are visible, but the full loop could never be driven to count four corners in both directions.
