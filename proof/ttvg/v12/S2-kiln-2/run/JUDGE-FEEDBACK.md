# What the tester found

- Check 1: Start the game. -> A title and `Press Enter`. No error or warning where it was started.
  Tester (fail): Started the ordinary way, the play box printed 'E which scene starts the game? give --scene NAME.kiln' and no game appeared. Only with --scene main.kiln did shot-000000.png of play 1 show 'Lap Race' and 'Press Enter' with no errors.
- Check 2: Press Enter; hold Up during the countdown. -> `3`, `2`, `1`, `Go` in 3D behind a car; no car moves before `Go`.
  Tester (fail): Play 1 shot-003300.png shows '2' and shot-005300.png shows 'Go' at Speed 0, and play 2 shot-002000.png shows '3'. But the view is flat grey with no car or track, so the countdown is not shown in 3D behind a car.
- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): Up held fresh after Go in play 4 (5300-12000 ms): shot-008000 and shot-012000 show Speed 0 and the same grey view. The car never sped up.
- Check 4: Release every key. -> The car slows and stops within a few seconds.
  Tester (unsure): The car never moved from Up, so I could not do a clean release test. In play 5 the speed fell from 177 (shot-006850) to 0 (shot-010000), but Up was being held during part of that.
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): Left pressed from rest in play 5 sent the car off at Speed 79 (shot-006250) and 163 (shot-006550) without Up, so the car does not stay still at rest. The camera spun wildly and often sat inside walls.
- Check 6: Hold Down from rest. -> The car goes backwards.
  Tester (fail): Play 7: Down held from rest 6000-40000 ms. Shots 007500 to 036000 all show Speed 0 and the same view, so the car never went backwards.
- Check 7: Drive into a wall at speed. -> The car is slowed and deflected, stays on the track side of the wall, and can drive on.
  Tester (unsure): I could not drive the car deliberately. In play 8 shot-010000 to shot-033000 it sat wedged against a wall at Speed 0 while Up and Down were held, which suggests it gets stuck.
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (unsure): I could not control the car, so I could not compare top speed on and off the road.
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (unsure): Orange boxes are visible (play 6 shot-011600), but I could not deliberately hit one or watch one tumble.
- Check 10: Take the ramp at top speed. -> The car leaves the ground, clears the gap and lands on the road.
  Tester (unsure): Yellow stepped shapes appear (play 5 shot-006550), but I could not take a controlled run at top speed and saw no clean jump and landing.
- Check 11: Take the ramp slowly. -> The car drops into the gap and, about a second later, stands before the ramp.
  Tester (unsure): In play 2 shot-007500 the car is in a pit, but I never saw it put back standing before the ramp about a second later. Play 2 shot-009000 through 022000 show a fixed odd view at Speed 0.
- Check 12: Watch the other car for a lap. -> It follows the road, takes the ramp and comes round again without help.
  Tester (unsure): Place reads '2nd' from Go in every play, and an orange car-like box appears in play 5 shot-018000. I never saw the computer car follow the road, take the ramp or complete a lap.
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (unsure): I could not steer into the other car on purpose.
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (unsure): Lap read 'Lap 1/3' throughout, but the car could not be driven, so I could not turn round or cross the line backwards and then forwards.
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (fail): In 8 plays (up to 46 s each) Up never sped the car up and the HUD always read 'Lap 1/3'. A person cannot complete a lap with the arrow keys.
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (fail): No lap could be completed in any of 8 plays, so I never saw a 'Finished' panel. The race cannot be finished.
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): I saw walls, turns and several orange boxes, but I could never drive a lap to count the corners or confirm six or more cones.
