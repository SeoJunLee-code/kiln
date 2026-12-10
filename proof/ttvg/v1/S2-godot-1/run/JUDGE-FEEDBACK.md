# What the tester found

- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): Lap 1/3, running time, place and speed are shown, but in j1, j2, j3 and j4 the car stays at 0 km/h in the same spot while Up is held after Go (e.g. j4 shot-045000 at Time 41.1).
- Check 4: Release every key. -> The car slows and stops within a few seconds.
  Tester (fail): The car never moved in any play (j1–j4), so I never saw it slow down or stop.
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): j1: Left at rest and later Up+Left/Right left the view unchanged and the car at 0 km/h (shot-021500); it never turned while moving because it never moved.
- Check 6: Hold Down from rest. -> The car goes backwards.
  Tester (fail): j1: Down held 26–31.5 s; shot-031500 shows the car still at 0 km/h in the same spot.
- Check 7: Drive into a wall at speed. -> The car is slowed and deflected, stays on the track side of the wall, and can drive on.
  Tester (fail): The car never moved in 4 plays, so it could not reach a wall.
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (fail): The car never moved in 4 plays, so it could not drive onto the rough ground.
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (fail): The car never moved; the cones stay where they started in every shot.
- Check 10: Take the ramp at top speed. -> The car leaves the ground, clears the gap and lands on the road.
  Tester (fail): The car never moved, so it could not reach the ramp.
- Check 11: Take the ramp slowly. -> The car drops into the gap and, about a second later, stands before the ramp.
  Tester (fail): The car never moved, so it could not reach the ramp.
- Check 12: Watch the other car for a lap. -> It follows the road, takes the ramp and comes round again without help.
  Tester (unsure): The blue car drives off at Go (j1 shot-005200) and a blue car is seen far ahead again in j4 shot-099500, but the camera stays on the parked player car, so I could not watch it follow the road or take the ramp.
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (fail): The player car never moved, so it could not drive into the other car.
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (fail): The car could not be turned or driven, so the test could not be done; the lap stays Lap 1/3 only because the car is parked.
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (fail): The car never moved in 4 plays with different inputs, so no lap can be completed (j4: still Lap 1/3 at Time 95.6).
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (fail): The race cannot be finished because the player car never moves.
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): Only the start straight with 2–3 cones is ever visible (j1 shot-001800), so I could not count corners or all the cones on a lap.
