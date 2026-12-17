# What the tester found

- Check 2: Press Enter; hold Up during the countdown. -> `3`, `2`, `1`, `Go` in 3D behind a car; no car moves before `Go`.
  Tester (fail): play 2 (real time) shot-003600/004600/005100: 3, 2, 1, Go are shown, but a flat grey slab covers the lower view and no car is visible behind the countdown
- Check 7: Drive into a wall at speed. -> The car is slowed and deflected, stays on the track side of the wall, and can drive on.
  Tester (fail): trial 11: the car hit a wall at 11 km/h, was not turned aside, and sat at 0 km/h against it with Up held for 10 s (shot-021900); trial 1 was the same
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (unsure): trial 6: speed holds at 6 km/h off the line against 12 km/h on the road, but shot-007400 shows the camera inside a wall, so I could not see the car was on the rough ground
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (unsure): trial 1 shot-009000: cones tumble after being pushed; no lap was completed to check that they stay in place
- Check 10: Take the ramp at top speed. -> The car leaves the ground, clears the gap and lands on the road.
  Tester (unsure): trial 12: the car crosses the brown ramp at 12 km/h (shot-009700), but the next shots are blocked by the red car or walls; I never saw a jump or a landing
- Check 11: Take the ramp slowly. -> The car drops into the gap and, about a second later, stands before the ramp.
  Tester (unsure): I never saw a gap or the car being put back before the ramp; the view near the ramp is mostly covered by walls
- Check 12: Watch the other car for a lap. -> It follows the road, takes the ramp and comes round again without help.
  Tester (unsure): trial 7 idle for 300 s and trial 8: the red car was seen stuck beside the player near the start and never seen completing a lap
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (unsure): trial 8 shot-009500: the cars touch without overlapping and the player stops on contact, but I saw no pushing
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (unsure): Lap 1/3 throughout every play, but I could not see where the line is or confirm a backwards crossing
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (fail): No play reached Lap 2/3 in two engine searches (about 10,000 plays) and 10 hand-made plans; the camera clips into walls and the car gets stuck
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (fail): No lap was ever completed (see 15), so the race could not be finished in more than ten tries
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): Several cones seen near the start, but with no lap completed I could not count the corners or all the cones
